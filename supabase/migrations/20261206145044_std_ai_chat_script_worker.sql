-- Browser requests stay service-only; the paired script worker claims production modes.
alter table public.std_ai_chat_requests drop constraint std_ai_chat_requests_mode_check;
alter table public.std_ai_chat_requests add constraint std_ai_chat_requests_mode_check check(mode in ('chat','scene_edit','version','script_generate','image_generate'));
create table public.std_ai_chat_artifacts (
 id uuid primary key default gen_random_uuid(), request_id uuid not null references public.std_ai_chat_requests(id),
 attempt integer not null, owner_email text not null, sha256 text not null check(sha256 ~ '^[a-f0-9]{64}$'),
 bucket text not null, object_path text not null, width integer not null, height integer not null,
 file_size bigint not null, mime_type text not null check(mime_type in ('image/png','image/jpeg','image/webp')),
 unique(request_id,attempt)
);
alter table public.std_ai_chat_artifacts enable row level security;
revoke all on public.std_ai_chat_artifacts from public,anon,authenticated;
grant all on public.std_ai_chat_artifacts to service_role;
create or replace function public.std_ai_chat_enqueue(p_owner text,p_id uuid,p_message text,p_mode text,p_context jsonb,p_receipt jsonb,p_parent uuid default null,p_action jsonb default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare t uuid; r public.std_ai_chat_requests%rowtype; parent public.std_ai_chat_requests%rowtype;
begin
 if p_owner='' or length(p_message)>12000 or p_mode not in ('chat','scene_edit','version','script_generate','image_generate') then return jsonb_build_object('error','invalid'); end if;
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

create or replace function public.std_ai_chat_claim(p_worker text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_requests%rowtype; t public.std_ai_chat_threads%rowtype;
begin
 -- Lease expiry never silently starts another copy of a potentially live process.
 update public.std_ai_chat_requests set state=case when cancel_requested then 'cancel_pending' else 'interrupted' end,
  lease_token=case when cancel_requested then null else lease_token end,updated_at=clock_timestamp()
 where lease_expires_at<clock_timestamp() and state in ('checking','working','reviewing','awaiting_result','cancelling');
 select * into r from public.std_ai_chat_requests q where (state='queued' and not cancel_requested and lease_token is null
  and ((q.mode in ('script_generate','image_generate') and p_worker like 'script-%') or (q.mode not in ('script_generate','image_generate') and p_worker not like 'script-%'))
  and exists(select 1 from public.std_ai_chat_worker_owners a where a.worker_id=p_worker and a.owner_email=q.owner_email and a.enabled)) or (state='cancel_pending' and worker_id=p_worker and lease_token is null)
 order by created_at,id for update skip locked limit 1;
 if not found then return null; end if;
 update public.std_ai_chat_requests set state=case when r.cancel_requested then 'cancelling' else 'checking' end,worker_id=p_worker,lease_token=gen_random_uuid(),lease_expires_at=clock_timestamp()+interval '90 seconds',updated_at=clock_timestamp() where id=r.id returning * into r;
 select * into t from public.std_ai_chat_threads where id=r.thread_id;
 return to_jsonb(r)||jsonb_build_object('cli_thread_id',case when t.cli_worker_id=p_worker then t.cli_thread_id else null end);
end $$;


-- Fenced image registration cannot select or overwrite existing scene artwork.
create or replace function public.std_ai_chat_register_image(p_id uuid,p_worker text,p_lease uuid,p_attempt integer,p_image jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_requests%rowtype; a public.std_ai_chat_artifacts%rowtype; scene uuid; project uuid;
begin
 select * into r from public.std_ai_chat_requests where id=p_id for update;
 if not found or r.mode<>'image_generate' or r.worker_id<>p_worker or r.lease_token is distinct from p_lease
 or r.attempt<>p_attempt or r.cancel_requested or r.lease_expires_at<=clock_timestamp()
 or r.state not in ('checking','working','reviewing') then raise exception 'Image execution lease changed' using errcode='55000'; end if;
 if p_image->>'object_path' not like 'ai-chat/'||p_id::text||'/'||p_attempt::text||'/%'
 or (p_image->>'width')::integer<1 or (p_image->>'height')::integer<1 or (p_image->>'file_size')::bigint not between 1 and 30000000 then raise exception 'Invalid image artifact'; end if;
 select * into a from public.std_ai_chat_artifacts where request_id=p_id and attempt=p_attempt;
 if found then
  if a.sha256<>p_image->>'sha256' then raise exception 'Image artifact changed'; end if;
  return a.id;
 end if;
 project := (r.context->>'project_id')::uuid;
 if project is not null then
  perform 1 from public.std_projects where id=project and employee_email=r.owner_email and status not in ('canceled','cancelled');
  if not found then raise exception 'Project ownership changed'; end if;
  if r.context->>'scene_number' is not null then
   select id into scene from public.std_project_scenes where project_id=project and scene_number=(r.context->>'scene_number')::integer;
   if not found then raise exception 'Scene changed'; end if;
  end if;
 end if;
 insert into public.std_ai_chat_artifacts(request_id,attempt,owner_email,sha256,bucket,object_path,width,height,file_size,mime_type)
 values(p_id,p_attempt,r.owner_email,p_image->>'sha256',p_image->>'bucket',p_image->>'object_path',(p_image->>'width')::integer,(p_image->>'height')::integer,(p_image->>'file_size')::bigint,p_image->>'mime_type') returning * into a;
 if project is not null then
  insert into public.std_project_assets(id,project_id,scene_id,scene_number,asset_type,file_name,mime_type,file_size,status,metadata)
  values(a.id,project,scene,(r.context->>'scene_number')::integer,'image','ai-chat-'||p_id::text||'.png',a.mime_type,a.file_size,'uploaded',
   jsonb_build_object('storage_provider','gcs','gcs_bucket',a.bucket,'gcs_path',a.object_path,'storage_bucket',a.bucket,'storage_path',a.object_path,'sha256',a.sha256,'ai_chat_request_id',p_id,'ai_chat_attempt',p_attempt,'candidate',true));
 end if;
 return a.id;
end $$;
revoke all on function public.std_ai_chat_register_image(uuid,text,uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.std_ai_chat_register_image(uuid,text,uuid,integer,jsonb) to service_role;
