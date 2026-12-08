begin;
set local lock_timeout='5s';
set local statement_timeout='20s';
alter table public.std_ai_chat_production_runs
 add column execution_limit text not null default 'render' check(execution_limit='render'),
 add column voice_phase text not null default 'prepare', add column speech_hash text,
 add column voice_job_id uuid references public.std_tts_jobs(id),
 add column voice_asset_id uuid references public.std_project_assets(id), add column voice_sha256 text,
 add column voice_review jsonb, add column render_job_id uuid references public.std_project_assets(id),
 add column final_asset_id uuid references public.std_project_assets(id), add column final_sha256 text;
alter table public.std_tts_jobs add column production_run_id uuid references public.std_ai_chat_production_runs(id);
alter table public.std_tts_jobs drop constraint std_tts_jobs_status_check;
alter table public.std_tts_jobs add constraint std_tts_jobs_status_check check(status in ('queued','processing','completed','failed','cancelled'));
create index std_tts_jobs_chat_run on public.std_tts_jobs(production_run_id) where production_run_id is not null;
create table public.std_ai_chat_voice_cast (
 run_id uuid not null references public.std_ai_chat_production_runs(id), role text not null, label text not null,
 gender text not null default '', sample_text text not null, source_hash text not null,
 selected_voice_id text, selected_voice_name text, selection_receipt jsonb,
 primary key(run_id,role)
);
create table public.std_ai_chat_voice_auditions (
 id uuid primary key default gen_random_uuid(),run_id uuid not null,role text not null,slot integer not null,
 voice_id text not null,voice_name text not null,asset_id uuid references public.std_project_assets(id),sha256 text,
 created_at timestamptz not null default now(),unique(run_id,role,slot),
 foreign key(run_id,role) references public.std_ai_chat_voice_cast(run_id,role)
);
alter table public.std_ai_chat_voice_cast enable row level security;
alter table public.std_ai_chat_voice_auditions enable row level security;
revoke all on public.std_ai_chat_voice_cast,public.std_ai_chat_voice_auditions from public,anon,authenticated;
grant all on public.std_ai_chat_voice_cast,public.std_ai_chat_voice_auditions to service_role;

create function public.std_ai_chat_prepare_cast(p_run uuid,p_lease uuid,p_hash text,p_roles jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs; role jsonb; candidate jsonb; number integer;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_run for update;
 if not found or p_lease is null or r.lease_token is distinct from p_lease or r.lease_until<=now() or r.cancel_requested or r.stage<>'voice' then return false;end if;
 if exists(select 1 from public.std_ai_chat_voice_cast where run_id=p_run) then return true;end if;
 for role in select value from jsonb_array_elements(p_roles) loop
  insert into public.std_ai_chat_voice_cast(run_id,role,label,gender,sample_text,source_hash,selected_voice_id,selected_voice_name,selection_receipt)
   values(p_run,role->>'role',role->>'label',coalesce(role->>'gender',''),role->>'sample_text',p_hash,nullif(role->>'selected_voice_id',''),role->>'selected_voice_name',case when nullif(role->>'selected_voice_id','') is not null then '{"method":"preserved_project_cast"}'::jsonb else null end);
  number:=0;
  for candidate in select value from jsonb_array_elements(role->'candidates') loop
   insert into public.std_ai_chat_voice_auditions(run_id,role,slot,voice_id,voice_name) values(p_run,role->>'role',number,candidate->>'voice_id',candidate->>'voice_name');number:=number+1;
  end loop;
 end loop;
 update public.std_ai_chat_production_runs set speech_hash=p_hash,voice_phase='auditions' where id=p_run;
 return true;
end $$;

create function public.std_ai_chat_audition_result(p_run uuid,p_lease uuid,p_audition uuid,p_asset uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs; a public.std_project_assets;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_run for update;
 if not found or r.cancel_requested or p_lease is null or r.lease_token is distinct from p_lease or r.lease_until<=now() then return false;end if;
 select * into a from public.std_project_assets where id=p_asset and project_id=r.project_id;
 if not found or coalesce(a.metadata->>'sha256','') !~ '^[a-f0-9]{64}$' or a.metadata->>'kind'<>'vrew_segment_tts' then raise exception 'Verified audition audio required';end if;
 update public.std_ai_chat_voice_auditions set asset_id=p_asset,sha256=a.metadata->>'sha256' where id=p_audition and run_id=p_run;
 return found;
end $$;

create function public.std_ai_chat_select_cast(p_owner text,p_run uuid,p_revision integer,p_speech_hash text,p_project_revision timestamptz,p_payload jsonb,p_next_hash text,p_choices jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs; p public.std_projects; cast_row record; audition public.std_ai_chat_voice_auditions;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_run and owner_email=p_owner for update;
 if not found or r.revision<>p_revision or r.cancel_requested or r.stage<>'voice' or r.voice_phase not in ('choose','auditions') or r.speech_hash is distinct from p_speech_hash then raise exception 'Voice selection changed';end if;
 select * into p from public.std_projects where id=r.project_id and employee_email=p_owner for update;
 if not found or p.updated_at<>p_project_revision or p.submitted_at is not null then raise exception 'Project changed';end if;
 for cast_row in select * from public.std_ai_chat_voice_cast where run_id=p_run for update loop
  if cast_row.selected_voice_id is not null then continue;end if;
  select * into audition from public.std_ai_chat_voice_auditions a where a.id=(p_choices->>cast_row.role)::uuid and a.run_id=p_run and a.role=cast_row.role;
  if not found or audition.asset_id is null or audition.sha256 is null then raise exception 'Actual audition selection required';end if;
  if p_payload->'voice_map'->>cast_row.role is distinct from audition.voice_id then raise exception 'Selected voice differs';end if;
  update public.std_ai_chat_voice_cast set selected_voice_id=audition.voice_id,selected_voice_name=audition.voice_name,
   selection_receipt=jsonb_build_object('method','user_compared_actual_audio','audition_id',audition.id,'asset_id',audition.asset_id,'sha256',audition.sha256,'at',now()) where run_id=p_run and role=cast_row.role;
 end loop;
 update public.std_projects set project_payload=p_payload,updated_at=clock_timestamp() where id=p.id;
 update public.std_ai_chat_production_runs set speech_hash=p_next_hash,voice_phase='synthesize',state='queued',detail='선택한 성우로 음성 제작 준비',revision=revision+1,next_tick_at=now() where id=p_run;
 return true;
end $$;

create function public.std_ai_chat_enqueue_voice(p_run uuid,p_lease uuid,p_project_revision timestamptz,p_user text,p_fingerprint text,p_source_hash text,p_body jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs;p public.std_projects;job uuid;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_run for update;
 if not found or r.cancel_requested or p_lease is null or r.lease_token is distinct from p_lease or r.lease_until<=now() or r.stage<>'voice' then raise exception 'Voice run changed';end if;
 if r.voice_job_id is not null then return r.voice_job_id;end if;
 select * into p from public.std_projects where id=r.project_id and employee_email=r.owner_email for update;
 if not found or p.updated_at<>p_project_revision or p.submitted_at is not null then raise exception 'Project changed';end if;
 if exists(select 1 from public.std_tts_jobs where project_id=p.id and status in ('queued','processing')) then raise exception 'Another voice job is active';end if;
 insert into public.std_tts_jobs(project_id,owner_email,user_id,fingerprint,source_hash,request,script,total,production_run_id)
 values(p.id,r.owner_email,p_user,p_fingerprint,p_source_hash,p_body||jsonb_build_object('production_run_id',r.id),p.project_payload->>'script',jsonb_array_length(p_body->'voice_segments'),r.id) returning id into job;
 update public.std_ai_chat_production_runs set voice_job_id=job where id=p_run;return job;
end $$;

create function public.std_ai_chat_commit_narration(p_run uuid,p_revision timestamptz,p_asset uuid,p_payload jsonb,p_progress jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs;p public.std_projects;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_run for update;
 if not found or r.cancel_requested or r.stage<>'voice' or r.state not in ('running','queued','waiting_input') then raise exception 'Voice run cancelled';end if;
 select * into p from public.std_projects where id=r.project_id and employee_email=r.owner_email for update;
 if not found or p.updated_at<>p_revision then raise exception 'Project changed';end if;
 perform 1 from public.std_project_assets where id=p_asset and project_id=p.id and asset_type='audio';if not found then raise exception 'Audio scope mismatch';end if;
 update public.std_projects set project_payload=p_payload,progress_payload=p_progress,updated_at=clock_timestamp() where id=p.id;
 return true;
end $$;

create function public.std_ai_chat_review_voice(p_owner text,p_run uuid,p_revision integer,p_asset uuid,p_sha text,p_speech_hash text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs;p public.std_projects;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_run and owner_email=p_owner for update;
 if not found or r.cancel_requested or r.revision<>p_revision or r.stage<>'voice' or r.voice_phase<>'review' or r.speech_hash is distinct from p_speech_hash or r.voice_asset_id is distinct from p_asset or r.voice_sha256 is distinct from p_sha then raise exception 'Reviewed audio changed';end if;
 select * into p from public.std_projects where id=r.project_id and employee_email=p_owner for update;
 if p.progress_payload->>'tts_asset_id' is distinct from p_asset::text then raise exception 'Selected audio changed';end if;
 update public.std_ai_chat_production_runs set voice_review=jsonb_build_object('method','user_reviewed_actual_recording','asset_id',p_asset,'sha256',p_sha,'at',now()),stage='postproduction',state='queued',detail='확정 음성으로 최종 렌더 준비',revision=revision+1,next_tick_at=now() where id=p_run;
 return true;
end $$;

create function public.register_std_chat_motion_pipeline(p_project_id uuid,p_user_id uuid,p_updated_at timestamptz,p_run_id uuid,p_job_id uuid,p_manifest jsonb,p_hash text,p_chat_run uuid,p_chat_lease uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs;result jsonb;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_chat_run for update;
 if not found or r.cancel_requested or p_chat_lease is null or r.lease_token is distinct from p_chat_lease or r.lease_until<=now() or r.project_id<>p_project_id or r.stage not in ('postproduction','render') or r.voice_review is null then raise exception 'Render run changed';end if;
 if r.render_job_id is not null then return jsonb_build_object('job_id',r.render_job_id);end if;
 result:=public.register_std_motion_pipeline(p_project_id,p_user_id,p_updated_at,p_run_id,p_job_id,p_manifest,p_hash);
 if result->>'job_id' is distinct from p_job_id::text then raise exception 'Another render is already submitted';end if;
 update public.std_project_assets set metadata=metadata||jsonb_build_object('chat_production_run_id',r.id,'chat_execution_contract','chat_voice_final/v1','upload_excluded',true) where id=p_job_id;
 update public.std_ai_chat_production_runs set render_job_id=p_job_id,stage='render',detail='통합워커에서 최종 렌더 대기',revision=revision+1 where id=r.id;
 return result;
end $$;

-- Fence late publication even if an older worker has not observed cancellation yet.
alter function public.complete_std_motion_job(uuid,text,uuid,jsonb,jsonb) rename to complete_std_motion_job_before_chat_render;
create function public.complete_std_motion_job(p_job_id uuid,p_token text,p_asset_id uuid,p_final jsonb,p_review jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare job public.std_project_assets;r public.std_ai_chat_production_runs;result jsonb;
begin
 select * into job from public.std_project_assets where id=p_job_id;
 if job.metadata->>'chat_production_run_id' is not null then
  select * into r from public.std_ai_chat_production_runs where id=(job.metadata->>'chat_production_run_id')::uuid for update;
  if not found or r.cancel_requested or r.render_job_id<>p_job_id or r.voice_sha256 is distinct from p_review->>'final_voice_sha256' or job.metadata#>>'{chat_execution_ack,lease_token}' is distinct from p_token then raise exception 'Chat render cancelled or recording changed';end if;
 end if;
 select * into job from public.std_project_assets where id=p_job_id;
 if job.metadata->'cancel_requested'='true'::jsonb then raise exception 'Render cancellation requested';end if;
 result:=public.complete_std_motion_job_before_chat_render(p_job_id,p_token,p_asset_id,p_final,p_review);
 if r.id is not null then update public.remote_render_queue set metadata=metadata||jsonb_build_object('upload_excluded',true,'admin_publish_status','not_requested','admin_action_required','review_only') where id=p_job_id;end if;
 return result;
end $$;
revoke all on function public.complete_std_motion_job(uuid,text,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.complete_std_motion_job(uuid,text,uuid,jsonb,jsonb) to service_role;

create or replace function public.std_ai_chat_production_checkpoint(p_id uuid,p_lease uuid,p_patch jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare run public.std_ai_chat_production_runs%rowtype; next_stage text;
begin
 select * into run from public.std_ai_chat_production_runs where id=p_id for update;
 if not found or p_lease is null or run.lease_token is distinct from p_lease or run.lease_until is null or run.lease_until<=now() then return false; end if;
 if run.cancel_requested and p_patch->>'state' is distinct from 'cancelled' then
  update public.std_ai_chat_production_runs set lease_token=null,lease_until=null,next_tick_at=now()+interval '10 seconds',updated_at=now() where id=p_id; return false;
 end if;
 next_stage:=coalesce(p_patch->>'stage',run.stage);
 if next_stage<>run.stage and not ((run.stage='script' and next_stage='registration') or (run.stage='registration' and next_stage='images') or (run.stage='images' and next_stage='voice') or (run.stage='voice' and next_stage='postproduction') or (run.stage='postproduction' and next_stage='render') or (run.stage='render' and next_stage='done')) then raise exception 'Unsupported production stage transition'; end if;
 if p_patch->>'state'='completed' then
  if run.stage<>'render' or next_stage<>'done' or not exists(select 1 from public.std_project_assets a where a.id=(p_patch->>'final_asset_id')::uuid and a.project_id=run.project_id and a.metadata->>'kind'='motion_final' and a.metadata->>'job_id'=run.render_job_id::text and a.metadata->>'sha256'=p_patch->>'final_sha256' and a.metadata#>>'{review,final_voice_sha256}'=run.voice_sha256) then raise exception 'Verified final render required';end if;
 end if;
 update public.std_ai_chat_production_runs set
  state=coalesce(p_patch->>'state',state),stage=next_stage,
  detail=left(coalesce(p_patch->>'detail',detail),1000),
  project_id=coalesce((p_patch->>'project_id')::uuid,project_id),
  current_request_id=case when p_patch ? 'current_request_id' then (p_patch->>'current_request_id')::uuid else current_request_id end,
  scene_cursor=coalesce((p_patch->>'scene_cursor')::integer,scene_cursor),scene_count=coalesce((p_patch->>'scene_count')::integer,scene_count),
  voice_phase=coalesce(p_patch->>'voice_phase',voice_phase),
  speech_hash=coalesce(p_patch->>'speech_hash',speech_hash),
  voice_asset_id=coalesce((p_patch->>'voice_asset_id')::uuid,voice_asset_id),voice_sha256=coalesce(p_patch->>'voice_sha256',voice_sha256),
  final_asset_id=coalesce((p_patch->>'final_asset_id')::uuid,final_asset_id),final_sha256=coalesce(p_patch->>'final_sha256',final_sha256),
  revision=revision+1,lease_token=null,lease_until=null,next_tick_at=case when next_stage<>run.stage or p_patch ? 'scene_cursor' or p_patch ? 'current_request_id' or p_patch ? 'voice_phase' then now() else now()+interval '10 seconds' end,updated_at=now()
 where id=p_id;
 return true;
end $$;


-- Keep existing source-stage controls; extend only this run's linked voice/render.
alter function public.std_ai_chat_production_control(text,uuid,integer,text) rename to std_ai_chat_production_control_sources;
create function public.std_ai_chat_production_control(p_owner text,p_id uuid,p_revision integer,p_action text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs; t public.std_tts_jobs; a public.std_project_assets; result jsonb;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_id and owner_email=p_owner for update;
 if not found then return jsonb_build_object('error','missing');end if;
 if r.revision<>p_revision then return jsonb_build_object('error','stale');end if;
 if r.voice_job_id is not null then select * into t from public.std_tts_jobs where id=r.voice_job_id and production_run_id=r.id for update;end if;
 if r.render_job_id is not null then select * into a from public.std_project_assets where id=r.render_job_id and project_id=r.project_id for update;end if;
 if p_action='retry' and (t.status='processing' or a.metadata->>'state'='processing') then return jsonb_build_object('error','state');end if;
 result:=public.std_ai_chat_production_control_sources(p_owner,p_id,p_revision,p_action);
 if result ? 'error' or r.state='completed' then return result;end if;
 if p_action='cancel' then
  if t.status='queued' and t.lease_token is null then update public.std_tts_jobs j set status='cancelled',result=coalesce(j.result,'{}'::jsonb)||'{"cancel_ack":true}'::jsonb,updated_at=now() where id=t.id;end if;
  if a.id is not null and a.metadata->>'state'<>'complete' then
   update public.std_project_assets set metadata=metadata||jsonb_build_object('cancel_requested',true)||case when a.metadata->>'state' in ('queued','failed','needs_review') then '{"state":"cancelled","execution_stopped":true}'::jsonb else '{}'::jsonb end,updated_at=clock_timestamp() where id=a.id;
  end if;
 elsif p_action='retry' then
  if t.status in ('failed','cancelled') then update public.std_tts_jobs set status='queued',lease_token=null,lease_until=null,next_run_at=now(),attempts=0,error=null,updated_at=now() where id=t.id;end if;
  if a.id is not null and a.metadata->>'state' in ('failed','cancelled','needs_review') then
   if a.metadata->>'state'='cancelled' and a.metadata->'execution_stopped' is distinct from 'true'::jsonb then raise exception 'Actual render stop acknowledgement required';end if;
   update public.std_project_assets set metadata=(metadata-'error'-'retry_after'-'cancel_requested'-'execution_stopped')||'{"state":"queued"}'::jsonb,updated_at=clock_timestamp() where id=a.id;
  end if;
 end if;
 return result;
end $$;

create function public.std_ai_chat_refresh_voice(p_owner text,p_run uuid,p_revision integer,p_project_revision timestamptz,p_asset uuid,p_sha text,p_hash text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs;p public.std_projects;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_run and owner_email=p_owner for update;
 if not found or r.cancel_requested or r.revision<>p_revision or r.stage<>'voice' then raise exception 'Voice run changed';end if;
 if exists(select 1 from public.std_tts_jobs where id=r.voice_job_id and status in ('queued','processing')) then raise exception 'Voice generation still active';end if;
 select * into p from public.std_projects where id=r.project_id and employee_email=p_owner for update;
 if not found or p.updated_at<>p_project_revision or p.progress_payload->>'tts_asset_id' is distinct from p_asset::text then raise exception 'Saved audio changed';end if;
 perform 1 from public.std_project_assets where id=p_asset and project_id=p.id and asset_type='audio' and metadata->>'sha256'=p_sha;if not found then raise exception 'Verified recording required';end if;
 update public.std_ai_chat_production_runs set speech_hash=p_hash,voice_asset_id=p_asset,voice_sha256=p_sha,voice_review=null,voice_phase='review',state='waiting_input',detail='현재 저장 음성을 다시 확인해 주세요.',revision=revision+1 where id=p_run;
 return true;
end $$;

create function public.std_ai_chat_render_claim_fence() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.metadata->>'chat_execution_contract'='chat_voice_final/v1' and new.metadata->>'state'='processing' and
  (old.metadata->>'state' is distinct from 'processing' or old.metadata->>'worker_token' is distinct from new.metadata->>'worker_token') then
  if exists(select 1 from public.std_ai_chat_production_runs where id=(new.metadata->>'chat_production_run_id')::uuid and cancel_requested) then raise exception 'Chat render cancelled';end if;
  if new.metadata#>>'{chat_execution_ack,contract}' is distinct from 'chat_voice_final/v1' or new.metadata#>>'{chat_execution_ack,lease_token}' is distinct from new.metadata->>'worker_token' then raise exception 'Chat render worker capability required';end if;
 end if;
 return new;
end $$;
create trigger std_ai_chat_render_claim_fence before update of metadata on public.std_project_assets for each row execute function public.std_ai_chat_render_claim_fence();
revoke all on function public.std_ai_chat_render_claim_fence() from public,anon,authenticated;

create or replace function public.std_ai_chat_production_claim(p_id uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare run public.std_ai_chat_production_runs%rowtype; plan public.std_ai_chat_production_plans%rowtype;
begin
 select * into run from public.std_ai_chat_production_runs
 where (p_id is null or id=p_id) and state in ('queued','running','cancelling') and next_tick_at<=now() and (lease_until is null or lease_until<now())
 order by next_tick_at,id for update skip locked limit 1;
 if not found then return null; end if;
 update public.std_ai_chat_production_runs set lease_token=gen_random_uuid(),lease_until=now()+case when stage in ('voice','postproduction','render') then interval '6 minutes' else interval '120 seconds' end,
 state=case when cancel_requested then 'cancelling' else 'running' end,updated_at=now() where id=run.id returning * into run;
 select * into plan from public.std_ai_chat_production_plans where id=run.plan_id and owner_email=run.owner_email;
 if plan.settings_sha256 is distinct from run.plan_sha256 then raise exception 'Production plan changed'; end if;
 return to_jsonb(run)||jsonb_build_object('plan',to_jsonb(plan));
end $$;


-- Existing voice-stage waits resume only after the user explicitly asks to continue.
-- No run, existing project, or paid generation is started by this migration.
do $$
declare f record;
begin
 for f in select p.proname,pg_get_function_identity_arguments(p.oid) as args from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname in ('std_ai_chat_refresh_voice','std_ai_chat_prepare_cast','std_ai_chat_audition_result','std_ai_chat_select_cast','std_ai_chat_enqueue_voice','std_ai_chat_commit_narration','std_ai_chat_review_voice','register_std_chat_motion_pipeline','std_ai_chat_production_control') loop
  execute format('revoke all on function public.%I(%s) from public,anon,authenticated',f.proname,f.args);
  execute format('grant execute on function public.%I(%s) to service_role',f.proname,f.args);
 end loop;
end $$;
commit;
