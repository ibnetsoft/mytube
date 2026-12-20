begin;
set local lock_timeout='5s';
set local statement_timeout='15s';
create function public.std_shopping_production_control(p_owner text,p_id uuid,p_revision integer,p_action text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.std_ai_chat_production_runs; result jsonb; task uuid;
begin
 select * into r from public.std_ai_chat_production_runs where id=p_id and owner_email=p_owner for update;
 if not found or not exists(select 1 from public.std_ai_chat_production_plans p where p.id=r.plan_id and p.owner_email=p_owner and p.settings#>>'{script,shopping,contract}'='shopping_video_settings/v1') then return jsonb_build_object('error','missing');end if;
 result:=public.std_story_supervision_control_run(p_owner,p_id,p_revision,p_action);
 if result ? 'error' or p_action<>'retry' then return result;end if;
 -- A new explicit Retry grants a bounded new retry window, without discarding
 -- the approved voice, scene sources, successful clips, cover or original files.
 update public.std_ai_chat_production_runs set voice_review=case when voice_review is null then null else voice_review||jsonb_build_object('shopping_retry_after',clock_timestamp()) end where id=r.id;
 if r.render_job_id is not null then
  select (metadata->>'remote_task_id')::uuid into task from public.std_project_assets where id=r.render_job_id and project_id=r.project_id and metadata->>'kind'='shopping_render';
  if task is not null then
   update public.remote_render_queue set status='pending',progress=0,error_message=null,metadata=metadata||jsonb_build_object('shopping_auto_retries',0),updated_at=clock_timestamp()
   where id=task and email=p_owner and status='failed' and metadata->>'shopping_production_run_id'=r.id::text;
  end if;
 end if;
 return result;
end $$;
revoke all on function public.std_shopping_production_control(text,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.std_shopping_production_control(text,uuid,integer,text) to service_role;
commit;
