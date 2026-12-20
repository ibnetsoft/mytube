begin;
set local lock_timeout='5s';
set local statement_timeout='20s';
-- Preserve the existing preparation -> submitted-render ownership boundary.
create function public.std_shopping_submit_render(p_run uuid,p_lease uuid,p_project_revision timestamptz,p_job jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs; p public.std_projects; ok boolean;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_run for update;
 if not found or r.stage<>'postproduction' or r.voice_review->>'paid_voice_review' is distinct from 'false'
 or p_job#>>'{metadata,kind}' is distinct from 'shopping_render' or p_job#>>'{metadata,voice_sha256}' is distinct from r.voice_sha256
 or coalesce(p_job#>>'{metadata,source_hash}','') !~ '^[a-f0-9]{64}$' then return false;end if;
 select * into p from public.std_projects where id=r.project_id and employee_email=r.owner_email for update;
 if not found or p.progress_payload->>'tts_asset_id' is distinct from r.voice_asset_id::text
 or p.progress_payload->>'shorts_cover_completed' is distinct from 'true' or p.project_payload#>>'{shorts_cover_design,production_run_id}' is distinct from r.id::text then return false;end if;
 ok:=public.std_shopping_production_boundary(r.id,p_lease,p.id,p_project_revision,'{}','{}',jsonb_build_object('render_job_id',p_job->>'id'),jsonb_build_array(p_job));
 if not ok then return false;end if;
 update public.std_projects set submitted_at=clock_timestamp(),status='review_requested',progress_payload=progress_payload||jsonb_build_object('shopping_submission_run_id',r.id),updated_at=clock_timestamp() where id=p.id;
 update public.std_ai_chat_production_runs set stage='render' where id=r.id;
 return true;
end $$;

create function public.std_shopping_adopt_final(p_run uuid,p_lease uuid,p_project_revision timestamptz,p_final jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs; p public.std_projects; job public.std_project_assets; q public.remote_render_queue; old public.std_project_assets; settings jsonb; m jsonb;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_run for update;
 if not found or r.cancel_requested or r.state not in ('queued','running') or r.stage<>'render' or p_lease is null or r.lease_token is distinct from p_lease or coalesce(r.lease_until<=now(),true) then return false;end if;
 select s.settings into settings from public.std_ai_chat_production_plans s where s.id=r.plan_id and s.owner_email=r.owner_email and s.settings_sha256=r.plan_sha256;
 if settings#>>'{script,shopping,contract}' is distinct from 'shopping_video_settings/v1' then return false;end if;
 select * into p from public.std_projects where id=r.project_id and employee_email=r.owner_email for update;
 if not found or p.updated_at is distinct from p_project_revision or p.submitted_at is null or p.status<>'review_requested'
 or p.progress_payload->>'shopping_submission_run_id' is distinct from r.id::text or p.progress_payload->>'tts_asset_id' is distinct from r.voice_asset_id::text then return false;end if;
 select * into job from public.std_project_assets where id=r.render_job_id and project_id=p.id;
 if not found or job.metadata->>'kind' is distinct from 'shopping_render' then return false;end if;
 select * into q from public.remote_render_queue where id=(job.metadata->>'remote_task_id')::uuid;
 if not found or q.status<>'completed' or q.email is distinct from r.owner_email or q.metadata->>'shopping_production_run_id' is distinct from r.id::text or q.metadata->>'std_web_project_id' is distinct from p.id::text or q.metadata->>'ae_mouth_job_id' is distinct from job.id::text then return false;end if;
 m:=p_final->'metadata';
 if p_final->>'asset_type' is distinct from 'video' or p_final->>'mime_type' is distinct from 'video/mp4' or (p_final->>'file_size')::bigint<=0
 or m->>'kind' is distinct from 'motion_final' or m->>'job_id' is distinct from job.id::text or m->>'production_run_id' is distinct from r.id::text
 or m->>'remote_render_queue_id' is distinct from q.id::text or coalesce(m->>'sha256','') !~ '^[a-f0-9]{64}$'
 or m->>'gcs_path' is distinct from coalesce(q.metadata->>'gcs_path',q.metadata->>'storage_path')
 or m->>'gcs_bucket' is distinct from coalesce(q.metadata->>'gcs_bucket',q.metadata->>'storage_bucket')
 or m->>'width' is distinct from '1080' or m->>'height' is distinct from '1920'
 or m#>>'{review,final_voice_sha256}' is distinct from r.voice_sha256 or m#>>'{review,paid_voice_review}' is distinct from 'false'
 or m#>>'{review,perceptual_voice_review}' is distinct from 'not_performed' then raise exception 'Verified shopping MP4 required';end if;
 select * into old from public.std_project_assets where id=(p_final->>'id')::uuid;
 if found then
  if old.project_id<>p.id or old.metadata is distinct from m then raise exception 'Final receipt changed';end if;
 else
  insert into public.std_project_assets(id,project_id,asset_type,file_name,mime_type,file_size,status,uploaded_by,metadata)
  values((p_final->>'id')::uuid,p.id,'video',p_final->>'file_name','video/mp4',(p_final->>'file_size')::bigint,'uploaded',p.user_id,m);
 end if;
 update public.std_projects set progress_payload=progress_payload||jsonb_build_object('shopping_final_asset_id',p_final->>'id'),updated_at=clock_timestamp() where id=p.id;
 return true;
end $$;
revoke all on function public.std_shopping_submit_render(uuid,uuid,timestamptz,jsonb),public.std_shopping_adopt_final(uuid,uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.std_shopping_submit_render(uuid,uuid,timestamptz,jsonb),public.std_shopping_adopt_final(uuid,uuid,timestamptz,jsonb) to service_role;
commit;
