-- Preserve the media fence while accepting the same completed AE producer after draft consumption.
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
  and (
   new.metadata->'scene_ae_draft'->>'revision'=r.receipt->>'draft_revision'
   or (
    -- The existing AE queue consumes its frozen draft. Only its current,
    -- ready, request-bound producer may deliver without a remaining draft.
    old.metadata->'scene_ae_draft' is null and new.metadata->'scene_ae_draft' is null
    and asset->>'kind'='scene_directed_clip'
    and asset->>'origin'='authorized_scene_tool_ae_render'
    and (asset->>'source_prior_asset_id') is not distinct from (old.metadata->>'video_asset_id')
    and asset->>'source_image_sha256'=old.metadata->>'source_image_sha256'
    and new.metadata->>'source_image_sha256'=old.metadata->>'source_image_sha256'
    and exists (
     select 1 from public.std_project_assets producer
     where producer.id::text=asset->>'producer_job_id'
      and producer.project_id=new.project_id and producer.scene_number=new.scene_number
      and producer.status in ('uploaded','assigned')
      and producer.metadata->>'kind'='wuxia_scene_ae'
      and producer.metadata->>'state'='ready'
      and producer.metadata#>>'{input,scene_tool_request,id}'=r.id::text
      and producer.metadata#>>'{input,scene_tool_request,attempt}'=r.attempt::text
      and producer.metadata#>>'{input,scene_tool_request,attempt_id}'=r.attempt_id::text
      and producer.metadata#>>'{input,scene_tool_request,source_draft_revision}'=r.receipt->>'draft_revision'
      and producer.metadata->>'direction'=r.receipt->>'direction'
      and producer.metadata->>'fingerprint'=asset->>'scene_ae_input_sha256'
      and producer.metadata#>>'{result,sha256}'=asset->>'sha256'
      and producer.id=(
       select latest.id from public.std_project_assets latest
       where latest.project_id=new.project_id and latest.scene_number=new.scene_number
        and latest.status in ('uploaded','assigned') and latest.metadata->>'kind'='wuxia_scene_ae'
       order by latest.created_at desc,latest.id desc limit 1
      )
    )
   )
  )
  and exists(select 1 from public.std_projects p where p.id=new.project_id and p.employee_email=r.owner_email)
 then return new; end if;
 raise exception using errcode='55000',message='AI채팅 실행이 취소되었거나 회차·소유권이 바뀌어 이전 결과 선택을 차단했습니다.';
end $$;
revoke all on function public.std_ai_chat_media_fence() from public,anon,authenticated;
grant execute on function public.std_ai_chat_media_fence() to service_role;
