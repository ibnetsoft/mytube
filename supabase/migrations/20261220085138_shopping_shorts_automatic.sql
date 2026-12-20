begin;
set local lock_timeout='5s';
set local statement_timeout='20s';
-- Dedicated opt-in entry: existing longform/manual start functions stay unchanged.
create function public.std_shopping_production_start(p_owner text,p_plan uuid,p_hash text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare plan public.std_ai_chat_production_plans; r public.std_ai_chat_production_runs;
begin
 perform pg_advisory_xact_lock(hashtextextended('chat-production:'||p_owner,0));
 select * into plan from public.std_ai_chat_production_plans where id=p_plan and owner_email=p_owner;
 if not found then return jsonb_build_object('error','missing');end if;
 if plan.settings_sha256 is distinct from p_hash then return jsonb_build_object('error','stale');end if;
 if plan.settings#>>'{script,shopping,contract}' is distinct from 'shopping_video_settings/v1'
 or plan.settings#>>'{voice,strategy}' is distinct from 'shopping_automatic'
 or plan.settings#>'{script,shopping,paid_voice_review}' is distinct from 'false'::jsonb
 or plan.settings#>>'{delivery,target}' is distinct from 'render' then return jsonb_build_object('error','invalid');end if;
 select * into r from public.std_ai_chat_production_runs where plan_id=p_plan and owner_email=p_owner;
 if found then return jsonb_build_object('id',r.id);end if;
 if exists(select 1 from public.std_ai_chat_production_runs where owner_email=p_owner and state in ('queued','running','waiting_input','failed','cancelling')) then return jsonb_build_object('error','busy');end if;
 if public.std_execution_server_pair(p_owner) is null then return jsonb_build_object('error','worker');end if;
 insert into public.std_ai_chat_production_runs(plan_id,owner_email,plan_sha256,detail) values(p_plan,p_owner,p_hash,'쇼핑쇼츠 상품 분석·대본 생성 대기') returning * into r;
 return jsonb_build_object('id',r.id);
end $$;

-- Atomic run lease + exact project revision + owner/source-link guard.
-- Only backend service_role can call; inputs are prepared/byte-checked by the web worker.
create function public.std_shopping_production_boundary(p_run uuid,p_lease uuid,p_project uuid,p_project_revision timestamptz,p_payload jsonb,p_progress jsonb,p_run_patch jsonb,p_assets jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs; p public.std_projects; a jsonb; old public.std_project_assets; settings jsonb;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_run for update;
 if not found or r.cancel_requested or r.state not in ('queued','running') or p_lease is null or r.lease_token is distinct from p_lease or coalesce(r.lease_until<=now(),true) then return false;end if;
 select s.settings into settings from public.std_ai_chat_production_plans s where s.id=r.plan_id and s.owner_email=r.owner_email and s.settings_sha256=r.plan_sha256;
 if settings#>>'{script,shopping,contract}' is distinct from 'shopping_video_settings/v1' or settings#>>'{voice,strategy}' is distinct from 'shopping_automatic' then return false;end if;
 if r.project_id is distinct from p_project and not (r.stage='registration' and r.project_id is null and exists(select 1 from public.std_ai_chat_project_links where project_id=p_project and source_request_id=r.script_request_id and owner_email=r.owner_email)) then return false;end if;
 select * into p from public.std_projects where id=p_project and employee_email=r.owner_email for update;
 if not found or p.updated_at is distinct from p_project_revision or p.submitted_at is not null or p.status not in ('claimed','in_progress') then return false;end if;
 if jsonb_typeof(p_payload)<>'object' or jsonb_typeof(p_progress)<>'object' or jsonb_typeof(p_run_patch)<>'object' or jsonb_typeof(p_assets)<>'array' or jsonb_array_length(p_assets)>3 then raise exception 'Invalid shopping boundary';end if;
 if exists(select 1 from jsonb_object_keys(p_run_patch) k where k not in ('speech_hash','voice_asset_id','voice_sha256','voice_phase','voice_review','render_job_id')) then raise exception 'Invalid run patch';end if;
 if p_run_patch ? 'voice_review' and (r.stage<>'voice' or p_run_patch#>>'{voice_review,method}' is distinct from 'recording_file_and_clock_checks' or p_run_patch#>>'{voice_review,perceptual_review}' is distinct from 'not_performed' or p_run_patch#>'{voice_review,paid_voice_review}' is distinct from 'false'::jsonb or p.progress_payload->>'tts_asset_id' is distinct from p_run_patch->>'voice_asset_id' or not exists(select 1 from public.std_project_assets where id=(p_run_patch->>'voice_asset_id')::uuid and project_id=p.id and metadata->>'sha256'=p_run_patch->>'voice_sha256')) then raise exception 'Actual selected recording required';end if;
 for a in select value from jsonb_array_elements(p_assets) loop
  if a#>>'{metadata,production_run_id}' is distinct from r.id::text or a->>'asset_type' not in ('original','video') then raise exception 'Invalid asset scope';end if;
  select * into old from public.std_project_assets where id=(a->>'id')::uuid;
  if found then
   if old.project_id<>p.id or old.metadata is distinct from a->'metadata' then raise exception 'Asset receipt changed';end if;
  else
   insert into public.std_project_assets(id,project_id,asset_type,file_name,mime_type,file_size,status,uploaded_by,metadata)
   values((a->>'id')::uuid,p.id,a->>'asset_type',a->>'file_name',a->>'mime_type',(a->>'file_size')::bigint,'uploaded',p.user_id,a->'metadata');
  end if;
 end loop;
 if p_payload<>'{}'::jsonb or p_progress<>'{}'::jsonb then
  update public.std_projects set project_payload=coalesce(project_payload,'{}'::jsonb)||p_payload,progress_payload=coalesce(progress_payload,'{}'::jsonb)||p_progress,updated_at=clock_timestamp() where id=p.id;
 end if;
 update public.std_ai_chat_production_runs set
 speech_hash=coalesce(p_run_patch->>'speech_hash',speech_hash),voice_asset_id=coalesce((p_run_patch->>'voice_asset_id')::uuid,voice_asset_id),voice_sha256=coalesce(p_run_patch->>'voice_sha256',voice_sha256),voice_phase=coalesce(p_run_patch->>'voice_phase',voice_phase),voice_review=coalesce(p_run_patch->'voice_review',voice_review),render_job_id=coalesce((p_run_patch->>'render_job_id')::uuid,render_job_id) where id=r.id;
 return true;
end $$;
revoke all on function public.std_shopping_production_start(text,uuid,text),public.std_shopping_production_boundary(uuid,uuid,uuid,timestamptz,jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.std_shopping_production_start(text,uuid,text),public.std_shopping_production_boundary(uuid,uuid,uuid,timestamptz,jsonb,jsonb,jsonb,jsonb) to service_role;
commit;
