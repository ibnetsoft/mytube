-- One logical server, multiple owner-fenced workers. Legacy queues stay intact.
create table public.std_execution_servers (
 worker_id text primary key references public.std_ai_chat_workers(id) on delete cascade,
 version text not null, enabled boolean not null default true,
 accepting_users boolean not null default false,
 capabilities jsonb not null default '{}'::jsonb,
 limits jsonb not null default '{}'::jsonb,
 max_parallel integer not null default 4 check(max_parallel between 1 and 16),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
alter table public.std_execution_servers enable row level security;
revoke all on public.std_execution_servers from public,anon,authenticated;
grant select,insert,update,delete on public.std_execution_servers to service_role;
create index std_ai_chat_server_active on public.std_ai_chat_requests(worker_id)
 where state in ('checking','working','reviewing','awaiting_result','cancelling');
create index std_ai_chat_project_active on public.std_ai_chat_requests((context->>'project_id'))
 where state in ('checking','working','reviewing','awaiting_result','cancelling','cancel_pending');

create function public.std_execution_server_heartbeat(p_worker text,p_version text,p_pid integer,p_capabilities jsonb,
 p_limits jsonb,p_max_parallel integer,p_accepting_users boolean,p_stopped boolean default false)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_worker is null or p_worker !~ '^server-[a-f0-9]{32}$' or p_max_parallel is null or p_max_parallel not between 1 and 16
  or p_capabilities->>'protocol' is distinct from 'air_execution_server/v1' or (p_limits->>'ae')::integer is distinct from 1
  then raise exception 'Invalid execution server'; end if;
 insert into public.std_ai_chat_workers(id,label,pid,status,heartbeat_at)
 values(p_worker,'AIR Studio 통합 작업 서버',p_pid,case when p_stopped then 'stopped' else 'online' end,clock_timestamp())
 on conflict(id) do update set label=excluded.label,pid=excluded.pid,status=excluded.status,heartbeat_at=excluded.heartbeat_at;
 insert into public.std_execution_servers(worker_id,version,capabilities,limits,max_parallel,accepting_users)
 values(p_worker,p_version,p_capabilities,p_limits,p_max_parallel,p_accepting_users and not p_stopped)
 on conflict(worker_id) do update set version=excluded.version,capabilities=excluded.capabilities,limits=excluded.limits,
  max_parallel=excluded.max_parallel,accepting_users=excluded.accepting_users,updated_at=clock_timestamp();
 -- Administrative enabled=false is deliberately NOT reset by heartbeat.
 return true;
end $$;

create function public.std_execution_server_pair(p_owner text)
returns text language plpgsql security invoker set search_path='' as $$
declare chosen text;
begin
 if p_owner is null or length(p_owner)<3 then raise exception 'Authenticated owner required'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('air-server-owner:'||p_owner,0));
 select s.worker_id into chosen from public.std_execution_servers s join public.std_ai_chat_workers w on w.id=s.worker_id
 where s.enabled and s.accepting_users and w.heartbeat_at>clock_timestamp()-interval '90 seconds' and w.status<>'stopped'
 order by exists(select 1 from public.std_ai_chat_worker_owners a where a.owner_email=p_owner and a.worker_id=s.worker_id and a.enabled) desc,
  (select count(*) from public.std_ai_chat_requests r where r.worker_id=s.worker_id and r.state in ('checking','working','reviewing','awaiting_result','cancelling')),
  s.created_at,s.worker_id limit 1;
 if chosen is null then return null; end if;
 -- Never move an owner's live execution onto a different server.
 if exists(select 1 from public.std_ai_chat_requests where owner_email=p_owner and state in ('checking','working','reviewing','awaiting_result','cancelling','cancel_pending') and worker_id is distinct from chosen)
 then return null; end if;
 insert into public.std_ai_chat_worker_owners(worker_id,owner_email,enabled) values(chosen,p_owner,true)
 on conflict(worker_id,owner_email) do update set enabled=true where not public.std_ai_chat_worker_owners.enabled;
 update public.std_ai_chat_worker_owners set enabled=false where owner_email=p_owner and worker_id<>chosen and enabled;
 return chosen;
end $$;

create function public.std_ai_chat_claim_server(p_worker text,p_resources text[])
returns jsonb language plpgsql security invoker set search_path='' as $$
declare server public.std_execution_servers%rowtype;r public.std_ai_chat_requests%rowtype;
 resource text;used integer;capacity integer;
begin
 select * into server from public.std_execution_servers where worker_id=p_worker and enabled for update;
 if not found or not exists(select 1 from public.std_ai_chat_workers where id=p_worker and status<>'stopped' and heartbeat_at>clock_timestamp()-interval '90 seconds') then return null;end if;
 if p_resources is null or cardinality(p_resources)>6 or not p_resources<@array['chat','script','generation','ae','air_motion','io']::text[] then raise exception 'Invalid resource admission';end if;
 -- Expiry marks an interruption, NEVER permission to silently duplicate work.
 update public.std_ai_chat_requests set state=case when cancel_requested then 'cancel_pending' else 'interrupted' end,
  lease_token=case when cancel_requested then null else lease_token end,updated_at=clock_timestamp()
 where worker_id=p_worker and lease_expires_at<clock_timestamp() and state in ('checking','working','reviewing','awaiting_result','cancelling');
 select count(*) into used from public.std_ai_chat_requests where worker_id=p_worker and state in ('checking','working','reviewing','awaiting_result','cancelling');
 if used>=server.max_parallel then return null;end if;
 for r in select q.* from public.std_ai_chat_requests q where
  (q.state='queued' and not q.cancel_requested and q.lease_token is null
   and exists(select 1 from public.std_ai_chat_worker_owners a where a.worker_id=p_worker and a.owner_email=q.owner_email and a.enabled))
  or (q.state='cancel_pending' and q.worker_id=p_worker and q.lease_token is null)
  order by q.created_at,q.id for update of q skip locked limit 64
 loop
  resource=case r.mode when 'script_generate' then 'script' when 'image_generate' then 'generation' when 'scene_edit' then 'generation' when 'version' then 'io' else 'chat' end;
  if not resource=any(p_resources) then continue;end if;
  capacity=least(16,greatest(1,coalesce((server.limits->>resource)::integer,1)));
  if resource='ae' then capacity=1;end if;
  select count(*) into used from public.std_ai_chat_requests q where q.worker_id=p_worker and q.state in ('checking','working','reviewing','awaiting_result','cancelling')
   and case q.mode when 'script_generate' then 'script' when 'image_generate' then 'generation' when 'scene_edit' then 'generation' when 'version' then 'io' else 'chat' end=resource;
  if used>=capacity then continue;end if;
  if exists(select 1 from public.std_ai_chat_requests q where q.id<>r.id and q.state in ('checking','working','reviewing','awaiting_result','cancelling','cancel_pending')
   and (q.owner_email=r.owner_email or (r.context->>'project_id' is not null and q.context->>'project_id'=r.context->>'project_id'))) then continue;end if;
  update public.std_ai_chat_requests set state=case when r.cancel_requested then 'cancelling' else 'checking' end,
   worker_id=p_worker,lease_token=gen_random_uuid(),lease_expires_at=clock_timestamp()+interval '90 seconds',updated_at=clock_timestamp()
   where id=r.id returning * into r;
  -- No shared chat-thread resume: concurrent requests cannot share tool state.
  return to_jsonb(r)||jsonb_build_object('cli_thread_id',null,'server_resource',resource);
 end loop;
 return null;
end $$;

create function public.std_execution_server_release(p_worker text,p_id uuid,p_attempt integer,p_lease uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 update public.std_ai_chat_requests set state='queued',worker_id=null,lease_token=null,lease_expires_at=null,updated_at=clock_timestamp()
 where id=p_id and worker_id=p_worker and attempt=p_attempt and lease_token=p_lease and state='checking' and not cancel_requested;
 return found;
end $$;

create function public.std_execution_server_control(p_worker text,p_id uuid,p_attempt integer,p_action text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_requests%rowtype;
begin
 select * into r from public.std_ai_chat_requests where id=p_id and worker_id=p_worker and attempt=p_attempt for update;
 if not found then raise exception 'Unknown server request/attempt';end if;
 if p_action not in ('cancel','retry') then raise exception 'Invalid server action';end if;
 return public.std_ai_chat_control(r.owner_email,p_id,p_attempt,p_action);
end $$;

create function public.std_execution_server_interrupt(p_worker text,p_id uuid,p_attempt integer,p_lease uuid,p_stopped boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_requests%rowtype;next_state text;detail text;
begin
 select * into r from public.std_ai_chat_requests where id=p_id and worker_id=p_worker and attempt=p_attempt and lease_token=p_lease
  and state in ('checking','working','reviewing','awaiting_result','cancelling','cancel_pending','interrupted') for update;
 if not found then return false;end if;
 next_state=case when p_stopped and r.cancel_requested then 'cancelled' when p_stopped then 'interrupted' else 'cancel_pending' end;
 detail=case when p_stopped then '실행 시간 한도 초과 · 해당 요청의 프로세스 종료 확인' else '열린 앱 보존 · 실행 종료 확인 필요' end;
 update public.std_ai_chat_requests set state=next_state,updated_at=clock_timestamp(),
 progress=progress||jsonb_build_object('state',next_state,'detail',detail),
 runtime=runtime||jsonb_build_object('tasks',coalesce(runtime->'tasks','{}'::jsonb)||jsonb_build_object(p_id::text,
  coalesce(runtime#>array['tasks',p_id::text],'{}'::jsonb)||jsonb_build_object('state',next_state,'detail',detail,'_execution_stopped',p_stopped)))
 where id=p_id;
 return true;
end $$;

revoke all on function public.std_execution_server_heartbeat(text,text,integer,jsonb,jsonb,integer,boolean,boolean),
 public.std_execution_server_pair(text),public.std_ai_chat_claim_server(text,text[]),
 public.std_execution_server_release(text,uuid,integer,uuid),public.std_execution_server_control(text,uuid,integer,text),
 public.std_execution_server_interrupt(text,uuid,integer,uuid,boolean) from public,anon,authenticated;
grant execute on function public.std_execution_server_heartbeat(text,text,integer,jsonb,jsonb,integer,boolean,boolean),
 public.std_execution_server_pair(text),public.std_ai_chat_claim_server(text,text[]),
 public.std_execution_server_release(text,uuid,integer,uuid),public.std_execution_server_control(text,uuid,integer,text),
 public.std_execution_server_interrupt(text,uuid,integer,uuid,boolean) to service_role;

create function public.std_execution_server_queue(p_worker text)
returns jsonb language sql security invoker set search_path='' as $$
 select coalesce(jsonb_agg(row_to_json(bounded) order by bounded.created_at,bounded.id),'[]'::jsonb)
 from (select q.id,q.owner_email,q.mode,left(q.message,2000) as message,q.context->>'project_id' as project_id,q.created_at
 from public.std_ai_chat_requests q where q.state='queued' and not q.cancel_requested
 and exists(select 1 from public.std_ai_chat_worker_owners a where a.worker_id=p_worker and a.owner_email=q.owner_email and a.enabled)
 order by q.created_at,q.id limit 50) bounded;
$$;
revoke all on function public.std_execution_server_queue(text) from public,anon,authenticated;
grant execute on function public.std_execution_server_queue(text) to service_role;
