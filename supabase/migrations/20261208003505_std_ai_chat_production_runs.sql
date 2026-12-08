begin;
set local lock_timeout='5s';
set local statement_timeout='15s';
create table public.std_ai_chat_production_runs (
 id uuid primary key default gen_random_uuid(), plan_id uuid not null unique references public.std_ai_chat_production_plans(id),
 owner_email text not null, plan_sha256 text not null,
 state text not null default 'queued' check(state in ('queued','running','waiting_input','failed','cancelling','cancelled','completed')),
 stage text not null default 'script' check(stage in ('script','registration','images','voice','postproduction','render','youtube','done')),
 revision integer not null default 1, project_id uuid references public.std_projects(id),
 script_request_id uuid references public.std_ai_chat_requests(id), current_request_id uuid references public.std_ai_chat_requests(id),
 scene_cursor integer not null default 1 check(scene_cursor>0), scene_count integer not null default 0 check(scene_count between 0 and 1000),
 detail text not null default '대본 생성 대기', cancel_requested boolean not null default false,
 lease_token uuid, lease_until timestamptz, next_tick_at timestamptz not null default now(),
 started_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index std_ai_chat_production_one_active on public.std_ai_chat_production_runs(owner_email) where state in ('queued','running','waiting_input','failed','cancelling');
create index std_ai_chat_production_due on public.std_ai_chat_production_runs(next_tick_at) where state in ('queued','running','cancelling');
create index std_ai_chat_production_owner on public.std_ai_chat_production_runs(owner_email,started_at desc);
create table public.std_ai_chat_production_steps (
 run_id uuid not null references public.std_ai_chat_production_runs(id), stage text not null check(stage in ('script','images')),
 scene_number integer not null check(scene_number between 0 and 1000), request_id uuid not null unique references public.std_ai_chat_requests(id),
 input jsonb not null, created_at timestamptz not null default now(), primary key(run_id,stage,scene_number)
);
alter table public.std_ai_chat_production_runs enable row level security;
alter table public.std_ai_chat_production_steps enable row level security;
revoke all on public.std_ai_chat_production_runs,public.std_ai_chat_production_steps from public,anon,authenticated;
grant all on public.std_ai_chat_production_runs,public.std_ai_chat_production_steps to service_role;

create function public.std_ai_chat_production_start(p_owner text,p_plan uuid,p_hash text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare plan public.std_ai_chat_production_plans%rowtype; run public.std_ai_chat_production_runs%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended('chat-production:'||p_owner,0));
 select * into plan from public.std_ai_chat_production_plans where id=p_plan and owner_email=p_owner;
 if not found then return jsonb_build_object('error','missing'); end if;
 if plan.settings_sha256 is distinct from p_hash then return jsonb_build_object('error','stale'); end if;
 select * into run from public.std_ai_chat_production_runs where plan_id=p_plan;
 if found then return jsonb_build_object('id',run.id); end if;
 if exists(select 1 from public.std_ai_chat_production_runs where owner_email=p_owner and state in ('queued','running','waiting_input','failed','cancelling')) then return jsonb_build_object('error','busy'); end if;
 if not exists(select 1 from public.std_ai_chat_worker_owners where owner_email=p_owner and enabled and worker_id like 'script-%') then return jsonb_build_object('error','worker'); end if;
 insert into public.std_ai_chat_production_runs(plan_id,owner_email,plan_sha256) values(p_plan,p_owner,p_hash) returning * into run;
 return jsonb_build_object('id',run.id);
end $$;

create function public.std_ai_chat_production_claim(p_id uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare run public.std_ai_chat_production_runs%rowtype; plan public.std_ai_chat_production_plans%rowtype;
begin
 select * into run from public.std_ai_chat_production_runs
 where (p_id is null or id=p_id) and state in ('queued','running','cancelling') and next_tick_at<=now() and (lease_until is null or lease_until<now())
 order by next_tick_at,id for update skip locked limit 1;
 if not found then return null; end if;
 update public.std_ai_chat_production_runs set lease_token=gen_random_uuid(),lease_until=now()+interval '120 seconds',
 state=case when cancel_requested then 'cancelling' else 'running' end,updated_at=now() where id=run.id returning * into run;
 select * into plan from public.std_ai_chat_production_plans where id=run.plan_id and owner_email=run.owner_email;
 if plan.settings_sha256 is distinct from run.plan_sha256 then raise exception 'Production plan changed'; end if;
 return to_jsonb(run)||jsonb_build_object('plan',to_jsonb(plan));
end $$;

-- Dispatch is atomic with cancellation, owner-thread queue checks and step identity.
create function public.std_ai_chat_production_dispatch(p_id uuid,p_lease uuid,p_message text,p_context jsonb,p_receipt jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare run public.std_ai_chat_production_runs%rowtype; plan public.std_ai_chat_production_plans%rowtype;
 child uuid; result jsonb; number integer; mode text;
begin
 select * into run from public.std_ai_chat_production_runs where id=p_id for update;
 if not found or p_lease is null or run.lease_token is distinct from p_lease or run.lease_until is null or run.lease_until<=now() or run.cancel_requested or run.state<>'running' or run.stage not in ('script','images') then return jsonb_build_object('error','stale'); end if;
 select * into plan from public.std_ai_chat_production_plans where id=run.plan_id;
 number:=case when run.stage='script' then 0 else run.scene_cursor end;
 select request_id into child from public.std_ai_chat_production_steps where run_id=p_id and stage=run.stage and scene_number=number;
 if child is not null then return jsonb_build_object('id',child); end if;
 if run.stage='script' then
  if p_context is not null or p_receipt->>'contract' is distinct from 'ai_chat_script_settings/v1' or p_receipt->'settings' is distinct from plan.settings->'script' or p_receipt->'confirmed' is distinct from 'true'::jsonb or p_message<>plan.message then return jsonb_build_object('error','invalid'); end if;
  mode:='script_generate';
 else
  if run.project_id is null or run.script_request_id is null or run.scene_cursor>run.scene_count
   or p_context->>'project_id' is distinct from run.project_id::text or p_context->>'scene_number' is distinct from number::text
   or p_receipt->>'source_script_request_id' is distinct from run.script_request_id::text or p_receipt->>'source_scene_number' is distinct from number::text then return jsonb_build_object('error','invalid'); end if;
  mode:='image_generate';
 end if;
 child:=gen_random_uuid();
 result:=public.std_ai_chat_enqueue_localized(run.owner_email,child,p_message,mode,p_context,p_receipt,plan.locale);
 if result ? 'error' then return result; end if;
 insert into public.std_ai_chat_production_steps(run_id,stage,scene_number,request_id,input) values(p_id,run.stage,number,child,jsonb_build_object('context',p_context,'receipt',p_receipt));
 update public.std_ai_chat_production_runs set current_request_id=child,script_request_id=case when run.stage='script' then child else script_request_id end,revision=revision+1,updated_at=now() where id=p_id;
 return result;
end $$;

create function public.std_ai_chat_production_checkpoint(p_id uuid,p_lease uuid,p_patch jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare run public.std_ai_chat_production_runs%rowtype; next_stage text;
begin
 select * into run from public.std_ai_chat_production_runs where id=p_id for update;
 if not found or p_lease is null or run.lease_token is distinct from p_lease or run.lease_until is null or run.lease_until<=now() then return false; end if;
 if run.cancel_requested and p_patch->>'state' is distinct from 'cancelled' then
  update public.std_ai_chat_production_runs set lease_token=null,lease_until=null,next_tick_at=now()+interval '10 seconds',updated_at=now() where id=p_id; return false;
 end if;
 next_stage:=coalesce(p_patch->>'stage',run.stage);
 if next_stage<>run.stage and not ((run.stage='script' and next_stage='registration') or (run.stage='registration' and next_stage='images') or (run.stage='images' and next_stage='voice')) then raise exception 'Unsupported production stage transition'; end if;
 if p_patch->>'state'='completed' then raise exception 'Final delivery is not connected'; end if;
 update public.std_ai_chat_production_runs set
  state=coalesce(p_patch->>'state',state),stage=next_stage,
  detail=left(coalesce(p_patch->>'detail',detail),1000),
  project_id=coalesce((p_patch->>'project_id')::uuid,project_id),
  current_request_id=case when p_patch ? 'current_request_id' then (p_patch->>'current_request_id')::uuid else current_request_id end,
  scene_cursor=coalesce((p_patch->>'scene_cursor')::integer,scene_cursor),scene_count=coalesce((p_patch->>'scene_count')::integer,scene_count),
  revision=revision+1,lease_token=null,lease_until=null,next_tick_at=case when next_stage<>run.stage or p_patch ? 'scene_cursor' or p_patch ? 'current_request_id' then now() else now()+interval '10 seconds' end,updated_at=now()
 where id=p_id;
 return true;
end $$;

create function public.std_ai_chat_production_control(p_owner text,p_id uuid,p_revision integer,p_action text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare run public.std_ai_chat_production_runs%rowtype; child public.std_ai_chat_requests%rowtype; result jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('chat-production:'||p_owner,0));
 select * into run from public.std_ai_chat_production_runs where id=p_id and owner_email=p_owner for update;
 if not found then return jsonb_build_object('error','missing'); end if;
 if run.revision<>p_revision then return jsonb_build_object('error','stale'); end if;
 select * into child from public.std_ai_chat_requests where id=run.current_request_id;
 if p_action='cancel' then
  if run.state in ('completed','cancelled') then return jsonb_build_object('id',run.id); end if;
  if child.id is not null and child.state in ('queued','checking','working','reviewing','awaiting_result','cancelling','cancel_pending') then
   result:=public.std_ai_chat_control(p_owner,child.id,child.attempt,'cancel');
   if result ? 'error' then return result; end if;
  end if;
  -- A leased coordinator may already be registering a completed result. Finish
  -- cancellation only after that lease and the actual child execution have ended.
  update public.std_ai_chat_production_runs set cancel_requested=true,state='cancelling',detail='전체 제작 취소 확인 중',revision=revision+1,next_tick_at=now(),updated_at=now() where id=p_id;
 elsif p_action='retry' then
  if run.state not in ('failed','cancelled','waiting_input') then return jsonb_build_object('error','state'); end if;
  if run.lease_until>now() then return jsonb_build_object('error','stale'); end if;
  if exists(select 1 from public.std_ai_chat_production_runs where owner_email=p_owner and id<>p_id and state in ('queued','running','waiting_input','failed','cancelling')) then return jsonb_build_object('error','busy'); end if;
  if child.id is not null and child.state='cancelled' then
   perform 1 from public.std_ai_chat_threads where owner_email=p_owner for update;
   select * into child from public.std_ai_chat_requests where id=run.current_request_id for update;
   if child.state<>'cancelled' or child.worker_id is not null and (child.runtime->'tasks'->child.id::text->>'_execution_stopped') is distinct from 'true' then return jsonb_build_object('error','state'); end if;
   if exists(select 1 from public.std_ai_chat_requests where owner_email=p_owner and state in ('queued','checking','working','reviewing','awaiting_result','cancelling','cancel_pending')) then return jsonb_build_object('error','busy'); end if;
   update public.std_ai_chat_requests set retry_from='cancelled',state='queued',attempt=attempt+1,attempt_id=gen_random_uuid(),cancel_requested=false,worker_id=null,lease_token=null,lease_expires_at=null,updated_at=clock_timestamp() where id=child.id;
  elsif child.id is not null and child.state<>'completed' then
   result:=public.std_ai_chat_control(p_owner,child.id,child.attempt,'retry');
   if result ? 'error' then return result; end if;
  end if;
  update public.std_ai_chat_production_runs set state='queued',cancel_requested=false,detail='저장된 단계부터 다시 확인 중',revision=revision+1,next_tick_at=now(),updated_at=now() where id=p_id;
 else return jsonb_build_object('error','invalid'); end if;
 return jsonb_build_object('id',run.id);
end $$;
revoke all on function public.std_ai_chat_production_start(text,uuid,text),public.std_ai_chat_production_claim(uuid),public.std_ai_chat_production_dispatch(uuid,uuid,text,jsonb,jsonb),public.std_ai_chat_production_checkpoint(uuid,uuid,jsonb),public.std_ai_chat_production_control(text,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.std_ai_chat_production_start(text,uuid,text),public.std_ai_chat_production_claim(uuid),public.std_ai_chat_production_dispatch(uuid,uuid,text,jsonb,jsonb),public.std_ai_chat_production_checkpoint(uuid,uuid,jsonb),public.std_ai_chat_production_control(text,uuid,integer,text) to service_role;
commit;
