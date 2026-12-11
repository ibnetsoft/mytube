-- Fence the existing editor operations by the owning chat execution and exact
-- scene/project versions. No replacement effect renderer or new public table.
create or replace function public.std_scene_tool_commit(
 p_request uuid,p_worker text,p_lease uuid,p_attempt integer,
 p_project_updated_at timestamptz,p_scene_updated_at timestamptz,p_action text,p_value jsonb
) returns jsonb language plpgsql security invoker set search_path='' set statement_timeout='5s' as $$
declare
 r public.std_ai_chat_requests%rowtype; s public.std_project_scenes%rowtype;
 v_project uuid; v_number integer; project_stamp timestamptz; result jsonb; draft jsonb; base uuid;
begin
 select * into r from public.std_ai_chat_requests where id=p_request for update;
 if not found or r.mode<>'scene_edit' or r.worker_id is distinct from p_worker
  or r.lease_token is distinct from p_lease or r.attempt<>p_attempt or r.cancel_requested
  or r.state not in ('checking','working','reviewing','awaiting_result') or r.lease_expires_at<=clock_timestamp()
  or not exists(select 1 from public.std_ai_chat_worker_owners where worker_id=p_worker and owner_email=r.owner_email and enabled)
 then return jsonb_build_object('error','lease'); end if;
 v_project:=(r.context->>'project_id')::uuid; v_number:=(r.context->>'scene_number')::integer;
 select updated_at into project_stamp from public.std_projects where id=v_project and employee_email=r.owner_email
  and status not in ('approved','canceled','cancelled') for update;
 if not found then return jsonb_build_object('error','locked'); end if;
 select * into s from public.std_project_scenes where std_project_scenes.project_id=v_project and scene_number=v_number for update;
 if not found or s.updated_at is distinct from p_scene_updated_at or project_stamp is distinct from p_project_updated_at
  or s.metadata#>>'{scene_ae_draft,revision}' is distinct from r.receipt->>'draft_revision'
 then return jsonb_build_object('error','stale'); end if;
 if p_action='effect' then
  result:=public.std_apply_scene_effect_choice(v_project,r.owner_email,array[v_number],p_value);
 elsif p_action='draft' then
  if jsonb_typeof(p_value)<>'object' or p_value='{}'::jsonb or exists(select 1 from jsonb_object_keys(p_value) k where k not in ('bubble_choices','effect_texts','whip_pan'))
   then return jsonb_build_object('error','invalid'); end if;
  select id into base from public.std_project_assets where std_project_assets.project_id=v_project and scene_number=v_number
   and metadata->>'kind'='wuxia_scene_ae' and status in ('uploaded','assigned') order by created_at desc,id desc limit 1;
  result:=public.std_commit_scene_ae_requests(v_project,r.owner_email,null,'draft',jsonb_build_array(jsonb_build_object(
   'scene',v_number,'base',base,'draft_revision',r.receipt->>'draft_revision','fields',p_value)));
  if result->>'success'='true' then
   select metadata->'scene_ae_draft' into draft from public.std_project_scenes where std_project_scenes.project_id=v_project and scene_number=v_number;
   if draft->>'direction' is distinct from r.receipt->>'direction' then raise exception 'User direction changed'; end if;
   update public.std_ai_chat_requests set receipt=receipt||jsonb_build_object('draft_revision',draft->>'revision') where id=r.id;
  end if;
 else return jsonb_build_object('error','invalid'); end if;
 return result;
end $$;
revoke all on function public.std_scene_tool_commit(uuid,text,uuid,integer,timestamptz,timestamptz,text,jsonb) from public,anon,authenticated;
grant execute on function public.std_scene_tool_commit(uuid,text,uuid,integer,timestamptz,timestamptz,text,jsonb) to service_role;

-- Stop only child queues created by this exact attempt, including older
-- installed consumers that already honor their own enabled/state/lease flags.
create or replace function public.std_scene_tool_cancel(p_request uuid,p_worker text,p_lease uuid,p_attempt integer)
returns jsonb language plpgsql security invoker set search_path='' set statement_timeout='5s' as $$
declare r public.std_ai_chat_requests%rowtype; v_project uuid; v_number integer; assets integer; native_jobs integer;
begin
 select * into r from public.std_ai_chat_requests where id=p_request for update;
 if not found or r.worker_id is distinct from p_worker or r.lease_token is distinct from p_lease or r.attempt<>p_attempt
  or not r.cancel_requested or r.state not in ('checking','working','reviewing','awaiting_result','cancelling','cancel_pending','cancelled')
 then return jsonb_build_object('error','lease'); end if;
 v_project:=(r.context->>'project_id')::uuid; v_number:=(r.context->>'scene_number')::integer;
 if not exists(select 1 from public.std_projects where id=v_project and employee_email=r.owner_email)
  then return jsonb_build_object('error','owner'); end if;
 update public.std_project_assets set metadata=metadata||jsonb_build_object('enabled',false,'state','canceled','error','Owning scene request canceled'),updated_at=clock_timestamp()
 where project_id=v_project and scene_number=v_number and metadata->>'state' in ('queued','processing','prepared')
 and ((metadata->>'kind'='video_toon_preparation' and metadata#>>'{scene_tool_request,id}'=r.id::text and metadata#>>'{scene_tool_request,attempt_id}'=r.attempt_id::text)
  or (metadata->>'kind'='wuxia_scene_ae' and metadata#>>'{input,scene_tool_request,id}'=r.id::text and metadata#>>'{input,scene_tool_request,attempt_id}'=r.attempt_id::text));
 get diagnostics assets=row_count;
 update public.remote_render_queue set status='canceled',worker_status='CANCELED',message='Owning scene request canceled'
 where job_type='render_air_motion' and status in ('pending','rendering') and email=r.owner_email
 and metadata->>'std_web_project_id'=v_project::text and metadata->>'scene_number'=v_number::text
 and metadata#>>'{scene_tool_request,id}'=r.id::text and metadata#>>'{scene_tool_request,attempt_id}'=r.attempt_id::text;
 get diagnostics native_jobs=row_count;
 return jsonb_build_object('success',true,'assets',assets,'native_jobs',native_jobs);
end $$;
revoke all on function public.std_scene_tool_cancel(uuid,text,uuid,integer) from public,anon,authenticated;
grant execute on function public.std_scene_tool_cancel(uuid,text,uuid,integer) to service_role;
