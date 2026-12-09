-- Resolve a chat command without another user send or editor selection. The
-- original message, request identity, attempt and lease remain authoritative.
create or replace function public.std_ai_chat_bind_scene_command(
 p_id uuid,p_worker text,p_lease uuid,p_attempt integer,p_project uuid,p_scene integer,
 p_scene_updated_at timestamptz,p_base uuid,p_draft_revision uuid
) returns jsonb language plpgsql security invoker set search_path='' set statement_timeout='5s' as $$
declare
 r public.std_ai_chat_requests%rowtype; s public.std_project_scenes%rowtype;
 project_title text; prior_direction text; result jsonb; draft jsonb; v_context jsonb; v_receipt jsonb;
begin
 select * into r from public.std_ai_chat_requests where id=p_id for update;
 if not found or r.worker_id is distinct from p_worker or r.lease_token is distinct from p_lease
  or r.attempt<>p_attempt or r.cancel_requested or r.lease_expires_at<=clock_timestamp()
  or r.state not in ('checking','working')
  or not exists(select 1 from public.std_ai_chat_worker_owners where worker_id=p_worker and owner_email=r.owner_email and enabled)
 then return jsonb_build_object('error','lease'); end if;
 if r.mode='scene_edit' and r.action->>'contract'='ai_chat_dispatch/v1' then
  if r.context->>'project_id' is distinct from p_project::text or r.context->>'scene_number' is distinct from p_scene::text
   then return jsonb_build_object('error','identity'); end if;
  return jsonb_build_object('context',r.context,'receipt',r.receipt);
 end if;
 if r.mode<>'chat' or p_scene is null or p_scene<1 then return jsonb_build_object('error','invalid'); end if;
 select title into project_title from public.std_projects where id=p_project and employee_email=r.owner_email
  and status not in ('canceled','cancelled') for update;
 if not found then return jsonb_build_object('error','not_found'); end if;
 select * into s from public.std_project_scenes where project_id=p_project and scene_number=p_scene for update;
 if not found then return jsonb_build_object('error','not_found'); end if;
 if s.updated_at is distinct from p_scene_updated_at then return jsonb_build_object('error','stale'); end if;
 select coalesce(s.metadata#>>'{scene_ae_draft,direction}',
  (select metadata->>'direction' from public.std_project_assets where id=p_base and project_id=p_project and scene_number=p_scene),'') into prior_direction;
 -- Use the editor's existing optimistic lock and field-preserving draft path.
 result:=public.std_commit_scene_ae_requests(p_project,r.owner_email,null,'draft',jsonb_build_array(jsonb_build_object(
  'scene',p_scene,'base',p_base,'draft_revision',p_draft_revision,
  'fields',jsonb_build_object('direction',case when prior_direction='' then '' else prior_direction||E'\n\n' end||'[AI채팅 수정 요청]'||E'\n'||r.message))));
 if result ? 'error' then return result; end if;
 select metadata->'scene_ae_draft' into draft from public.std_project_scenes where project_id=p_project and scene_number=p_scene;
 if draft is null or draft->>'revision' is distinct from result#>>array['drafts',p_scene::text,'revision']
  then raise exception 'Chat direction readback mismatch'; end if;
 v_context:=jsonb_build_object('project_id',p_project,'project_title',project_title,'scene_number',p_scene,
  'cut_id',coalesce(s.metadata->>'cut_id',''),'scene_text',left(coalesce(s.scene_text,''),2000),
  'direction',draft->>'direction','can_edit',true,'view',coalesce(r.context->>'view','subtitle_vrew'),
  'source_scene_revision',s.updated_at);
 v_receipt:=jsonb_build_object('project_id',p_project,'scene_number',p_scene,'stage','direction_saved',
  'draft_revision',draft->>'revision','direction',draft->>'direction');
 update public.std_ai_chat_requests set mode='scene_edit',context=v_context,receipt=v_receipt,
  action=jsonb_build_object('contract','ai_chat_dispatch/v1','submitted_mode',r.mode,'submitted_context',r.context,'submitted_receipt',r.receipt),
  updated_at=clock_timestamp() where id=p_id;
 return jsonb_build_object('context',v_context,'receipt',v_receipt);
end $$;
revoke all on function public.std_ai_chat_bind_scene_command(uuid,text,uuid,integer,uuid,integer,timestamptz,uuid,uuid) from public,anon,authenticated;
grant execute on function public.std_ai_chat_bind_scene_command(uuid,text,uuid,integer,uuid,integer,timestamptz,uuid,uuid) to service_role;
