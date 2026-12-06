-- Browser access goes through requireStdUser. No browser role can execute jobs.
create table if not exists public.std_ai_chat_threads (
 id uuid primary key default gen_random_uuid(), owner_email text not null unique,
 cli_thread_id text, cli_worker_id text, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.std_ai_chat_requests (
 id uuid primary key, thread_id uuid not null references public.std_ai_chat_threads(id), owner_email text not null,
 mode text not null check(mode in ('chat','scene_edit','version')), message text not null default '',
 context jsonb, receipt jsonb, parent_request_id uuid references public.std_ai_chat_requests(id), action jsonb,
 state text not null default 'queued' check(state in ('queued','checking','working','reviewing','awaiting_result','completed','failed','interrupted','result_failed','cancelling','cancelled','cancel_pending')),
 attempt integer not null default 1 check(attempt>0), attempt_id uuid not null default gen_random_uuid(), retry_from text,
 cancel_requested boolean not null default false, worker_id text, lease_token uuid, lease_expires_at timestamptz,
 runtime jsonb not null default '{}'::jsonb, progress jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists std_ai_chat_one_active on public.std_ai_chat_requests(thread_id)
 where state in ('queued','checking','working','reviewing','awaiting_result','cancelling','cancel_pending');
create index if not exists std_ai_chat_queue on public.std_ai_chat_requests(created_at) where state='queued';
create index if not exists std_ai_chat_leases on public.std_ai_chat_requests(lease_expires_at) where state in ('checking','working','reviewing','awaiting_result','cancelling');
create index if not exists std_ai_chat_owner_history on public.std_ai_chat_requests(owner_email,created_at desc);
create index if not exists std_ai_chat_thread_requests on public.std_ai_chat_requests(thread_id);
create index if not exists std_ai_chat_parent_actions on public.std_ai_chat_requests(parent_request_id,created_at desc);
create table if not exists public.std_ai_chat_messages (
 seq bigint generated always as identity primary key, thread_id uuid not null references public.std_ai_chat_threads(id),
 owner_email text not null, request_id uuid not null references public.std_ai_chat_requests(id),
 role text not null check(role in ('user','assistant')), text text not null, attempt integer not null default 1,
 created_at timestamptz not null default now(), unique(request_id,role,attempt)
);
create index if not exists std_ai_chat_message_history on public.std_ai_chat_messages(owner_email,seq desc);
create index if not exists std_ai_chat_thread_messages on public.std_ai_chat_messages(thread_id);
create table if not exists public.std_ai_chat_workers (
 id text primary key, label text not null, pid integer, heartbeat_at timestamptz not null default now(), status text not null default 'online'
);
-- Only explicitly paired accounts may dispatch commands to a local computer.
create table if not exists public.std_ai_chat_worker_owners (
 worker_id text not null references public.std_ai_chat_workers(id), owner_email text not null,
 enabled boolean not null default true, primary key(worker_id,owner_email)
);
create index if not exists std_ai_chat_owner_workers on public.std_ai_chat_worker_owners(owner_email) where enabled;
alter table public.std_ai_chat_threads enable row level security;
alter table public.std_ai_chat_requests enable row level security;
alter table public.std_ai_chat_messages enable row level security;
alter table public.std_ai_chat_workers enable row level security;
alter table public.std_ai_chat_worker_owners enable row level security;
revoke all on public.std_ai_chat_threads,public.std_ai_chat_requests,public.std_ai_chat_messages,public.std_ai_chat_workers,public.std_ai_chat_worker_owners from public,anon,authenticated;
grant all on public.std_ai_chat_threads,public.std_ai_chat_requests,public.std_ai_chat_messages,public.std_ai_chat_workers,public.std_ai_chat_worker_owners to service_role;
grant usage,select on sequence public.std_ai_chat_messages_seq_seq to service_role;

create or replace function public.std_ai_chat_enqueue(p_owner text,p_id uuid,p_message text,p_mode text,p_context jsonb,p_receipt jsonb,p_parent uuid default null,p_action jsonb default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare t uuid; r public.std_ai_chat_requests%rowtype; parent public.std_ai_chat_requests%rowtype;
begin
 if p_owner='' or length(p_message)>12000 or p_mode not in ('chat','scene_edit','version') then return jsonb_build_object('error','invalid'); end if;
 insert into public.std_ai_chat_threads(owner_email) values(p_owner) on conflict(owner_email) do nothing;
 select id into t from public.std_ai_chat_threads where owner_email=p_owner for update;
 select * into r from public.std_ai_chat_requests where id=p_id;
 if found then
  if r.owner_email<>p_owner or r.message<>p_message or r.mode<>p_mode or r.context is distinct from p_context or r.receipt is distinct from p_receipt or r.action is distinct from p_action or r.parent_request_id is distinct from p_parent then return jsonb_build_object('error','identity'); end if;
  return jsonb_build_object('id',r.id,'state',r.state);
 end if;
 if exists(select 1 from public.std_ai_chat_requests where thread_id=t and state in ('queued','checking','working','reviewing','awaiting_result','cancelling','cancel_pending')) then return jsonb_build_object('error','busy'); end if;
 if p_mode='version' then
  select * into parent from public.std_ai_chat_requests where id=p_parent and owner_email=p_owner and state='completed' and mode='scene_edit';
  if not found then return jsonb_build_object('error','parent'); end if;
  if parent.attempt is distinct from (p_action->>'expected_attempt')::integer then return jsonb_build_object('error','stale'); end if;
 end if;
 insert into public.std_ai_chat_requests(id,thread_id,owner_email,message,mode,context,receipt,parent_request_id,action)
 values(p_id,t,p_owner,p_message,p_mode,p_context,p_receipt,p_parent,p_action);
 if p_mode<>'version' then insert into public.std_ai_chat_messages(thread_id,owner_email,request_id,role,text) values(t,p_owner,p_id,'user',p_message); end if;
 return jsonb_build_object('id',p_id,'state','queued');
end $$;

create or replace function public.std_ai_chat_control(p_owner text,p_id uuid,p_attempt integer,p_action text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_requests%rowtype;
begin
 perform id from public.std_ai_chat_threads where owner_email=p_owner for update;
 select * into r from public.std_ai_chat_requests where id=p_id and owner_email=p_owner for update;
 if not found then return jsonb_build_object('error','missing'); end if;
 if p_action='retry' and r.attempt=p_attempt+1 then return jsonb_build_object('id',p_id,'state',r.state); end if;
 if r.attempt<>p_attempt then return jsonb_build_object('error','stale'); end if;
 if p_action='cancel' then
  if r.state='cancelled' then return jsonb_build_object('id',p_id,'state',r.state); end if;
  if r.state not in ('queued','checking','working','reviewing','awaiting_result','cancelling','cancel_pending') then return jsonb_build_object('error','state'); end if;
  update public.std_ai_chat_requests set cancel_requested=true,state=case when r.lease_token is null and r.state='queued' then 'cancelled' when r.state='cancel_pending' then 'cancel_pending' else 'cancelling' end,
   lease_token=case when r.state='cancel_pending' then null else lease_token end,updated_at=clock_timestamp() where id=p_id returning * into r;
 elsif p_action='retry' then
  if r.state not in ('failed','interrupted','result_failed') then return jsonb_build_object('error','state'); end if;
  if exists(select 1 from public.std_ai_chat_requests where thread_id=r.thread_id and state in ('queued','checking','working','reviewing','awaiting_result','cancelling','cancel_pending')) then return jsonb_build_object('error','busy'); end if;
  update public.std_ai_chat_requests set retry_from=r.state,state='queued',attempt=attempt+1,attempt_id=gen_random_uuid(),cancel_requested=false,
   worker_id=null,lease_token=null,lease_expires_at=null,updated_at=clock_timestamp() where id=p_id returning * into r;
 else return jsonb_build_object('error','invalid'); end if;
 return jsonb_build_object('id',p_id,'state',r.state);
end $$;

create or replace function public.std_ai_chat_claim(p_worker text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_requests%rowtype; t public.std_ai_chat_threads%rowtype;
begin
 -- Lease expiry never silently starts another copy of a potentially live process.
 update public.std_ai_chat_requests set state=case when cancel_requested then 'cancel_pending' else 'interrupted' end,
  lease_token=case when cancel_requested then null else lease_token end,updated_at=clock_timestamp()
 where lease_expires_at<clock_timestamp() and state in ('checking','working','reviewing','awaiting_result','cancelling');
 select * into r from public.std_ai_chat_requests q where (state='queued' and not cancel_requested and lease_token is null
  and exists(select 1 from public.std_ai_chat_worker_owners a where a.worker_id=p_worker and a.owner_email=q.owner_email and a.enabled)) or (state='cancel_pending' and worker_id=p_worker and lease_token is null)
 order by created_at,id for update skip locked limit 1;
 if not found then return null; end if;
 update public.std_ai_chat_requests set state=case when r.cancel_requested then 'cancelling' else 'checking' end,worker_id=p_worker,lease_token=gen_random_uuid(),lease_expires_at=clock_timestamp()+interval '90 seconds',updated_at=clock_timestamp() where id=r.id returning * into r;
 select * into t from public.std_ai_chat_threads where id=r.thread_id;
 return to_jsonb(r)||jsonb_build_object('cli_thread_id',case when t.cli_worker_id=p_worker then t.cli_thread_id else null end);
end $$;

create or replace function public.std_ai_chat_publish(p_id uuid,p_worker text,p_lease uuid,p_attempt integer,p_state text,p_runtime jsonb,p_progress jsonb,p_reply text default null,p_cli text default null)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_requests%rowtype; next_state text;
begin
 select * into r from public.std_ai_chat_requests where id=p_id and worker_id=p_worker and lease_token=p_lease and attempt=p_attempt and lease_expires_at>clock_timestamp() for update;
 if not found or r.state in ('interrupted','cancel_pending') and p_state not in ('cancelled','cancel_pending') then return false; end if;
 if r.state in ('completed','cancelled','failed','result_failed') and p_state<>r.state then return false; end if;
 if r.cancel_requested and p_state not in ('cancelled','cancel_pending','cancelling') then next_state:='cancelling'; else next_state:=p_state; end if;
 if next_state='queued' then next_state:='checking'; end if;
 update public.std_ai_chat_requests set state=next_state,runtime=p_runtime,progress=p_progress,
  lease_expires_at=clock_timestamp()+interval '90 seconds',updated_at=clock_timestamp() where id=p_id;
 if p_cli is not null then update public.std_ai_chat_threads set cli_thread_id=p_cli,cli_worker_id=p_worker,updated_at=clock_timestamp() where id=r.thread_id; end if;
 if p_reply is not null and p_reply<>'' and not r.cancel_requested and next_state in ('completed','failed','awaiting_result','result_failed') then
  insert into public.std_ai_chat_messages(thread_id,owner_email,request_id,role,text,attempt) values(r.thread_id,r.owner_email,p_id,'assistant',p_reply,p_attempt)
  on conflict(request_id,role,attempt) do update set text=excluded.text;
 end if;
 if r.mode='version' and next_state='completed' then
  update public.std_ai_chat_requests set progress=progress||jsonb_build_object('video_selection',p_progress->'selection'),
   runtime=jsonb_set(runtime,array['tasks',r.parent_request_id::text,'video_selection'],p_progress->'selection',true),updated_at=clock_timestamp()
  where id=r.parent_request_id and owner_email=r.owner_email;
 end if;
 return true;
end $$;
revoke all on function public.std_ai_chat_enqueue(text,uuid,text,text,jsonb,jsonb,uuid,jsonb),public.std_ai_chat_control(text,uuid,integer,text),public.std_ai_chat_claim(text),public.std_ai_chat_publish(uuid,text,uuid,integer,text,jsonb,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.std_ai_chat_enqueue(text,uuid,text,text,jsonb,jsonb,uuid,jsonb),public.std_ai_chat_control(text,uuid,integer,text),public.std_ai_chat_claim(text),public.std_ai_chat_publish(uuid,text,uuid,integer,text,jsonb,jsonb,text,text) to service_role;

-- Fence actual clip selection too: an old/cancelled CLI must not publish a late video.
-- Existing verified versions remain selectable by the normal editor/restore path.
create or replace function public.std_ai_chat_media_fence()
returns trigger language plpgsql security invoker set search_path='' as $$
declare asset jsonb; r public.std_ai_chat_requests%rowtype; video_id text; request_id text; saved jsonb;
begin
 if new.metadata->>'video_asset_id' is not distinct from old.metadata->>'video_asset_id'
  and new.metadata->'director_visual_preview'->>'sha256' is not distinct from old.metadata->'director_visual_preview'->>'sha256' then return new; end if;
 video_id:=new.metadata->>'video_asset_id';
 if video_id is null or video_id !~* '^[0-9a-f-]{36}$' then return new; end if;
 select metadata into asset from public.std_project_assets where id=video_id::uuid and project_id=new.project_id and scene_number=new.scene_number and asset_type='video';
 request_id:=asset->>'ai_chat_request_id';
 if request_id is null or request_id !~* '^[0-9a-f-]{36}$' then return new; end if;
 select * into r from public.std_ai_chat_requests where id=request_id::uuid and mode='scene_edit';
 if not found then return new; end if;
 saved:=r.runtime->'tasks'->request_id;
 if r.state='completed' and saved->'result'->>'asset_id'=video_id and saved->'result'->>'sha256'=asset->>'sha256' then return new; end if;
 if r.state in ('checking','working','reviewing','awaiting_result') and not r.cancel_requested and r.lease_expires_at>clock_timestamp()
  and r.context->>'project_id'=new.project_id::text and (r.context->>'scene_number')::integer=new.scene_number
  and saved->>'_attempt_id'=asset->>'ai_chat_attempt_id' and r.receipt->>'draft_revision'=asset->>'source_draft_revision'
  and new.metadata->'scene_ae_draft'->>'revision'=r.receipt->>'draft_revision'
  and exists(select 1 from public.std_projects p where p.id=new.project_id and p.employee_email=r.owner_email)
 then return new; end if;
 raise exception using errcode='55000',message='AI채팅 실행이 취소되었거나 회차·소유권이 바뀌어 이전 결과 선택을 차단했습니다.';
end $$;
revoke all on function public.std_ai_chat_media_fence() from public,anon,authenticated;
grant execute on function public.std_ai_chat_media_fence() to service_role;
do $$ begin
 if not exists(select 1 from pg_trigger where tgname='std_ai_chat_media_fence' and tgrelid='public.std_project_scenes'::regclass) then
  create trigger std_ai_chat_media_fence before update of metadata on public.std_project_scenes for each row execute function public.std_ai_chat_media_fence();
 end if;
end $$;
