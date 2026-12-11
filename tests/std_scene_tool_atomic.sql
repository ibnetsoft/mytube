-- Run after the migration inside a ROLLBACK transaction. No real project IDs.
do $$
declare
 v_owner text:='scene-tool-fixture-'||gen_random_uuid()||'@example.invalid';
 v_project uuid:=gen_random_uuid(); v_request uuid:=gen_random_uuid(); v_thread uuid:=gen_random_uuid();
 v_worker text:='scene-tool-fixture-'||gen_random_uuid(); v_lease uuid:=gen_random_uuid(); v_revision uuid:=gen_random_uuid();
 p_stamp timestamptz; s_stamp timestamptz; neighbor_stamp timestamptz; r jsonb; saved jsonb;
begin
 insert into public.std_projects(id,employee_email,title,project_payload,scene_ae_editing)
 values(v_project,v_owner,'[SCENE TOOL TECHNICAL FIXTURE]',jsonb_build_object('image_style','wuxia_webtoon'),true);
 insert into public.std_project_scenes(project_id,scene_number,scene_text,metadata) values
 (v_project,18,'unchanged words',jsonb_build_object('keep','original','scene_ae_draft',jsonb_build_object('revision',v_revision,'direction','actual original user direction'))),
 (v_project,19,'neighbor unchanged',jsonb_build_object('keep','neighbor'));
 insert into public.std_ai_chat_threads(id,owner_email) values(v_thread,v_owner);
 insert into public.std_ai_chat_workers(id,label,status) values(v_worker,'Synthetic stopped fixture','stopped');
 insert into public.std_ai_chat_worker_owners(worker_id,owner_email,enabled) values(v_worker,v_owner,true);
 insert into public.std_ai_chat_requests(id,thread_id,owner_email,mode,state,worker_id,lease_token,lease_expires_at,context,receipt)
 values(v_request,v_thread,v_owner,'scene_edit','working',v_worker,v_lease,clock_timestamp()+interval '5 minutes',
 jsonb_build_object('project_id',v_project,'scene_number',18),jsonb_build_object('draft_revision',v_revision,'direction','actual original user direction'));
 select updated_at into p_stamp from public.std_projects where id=v_project;
 select updated_at into s_stamp from public.std_project_scenes where project_id=v_project and scene_number=18;
 select updated_at into neighbor_stamp from public.std_project_scenes where project_id=v_project and scene_number=19;
 assert public.std_scene_tool_commit(v_request,v_worker,gen_random_uuid(),1,p_stamp,s_stamp,'effect','{}')->>'error'='lease';
 assert public.std_scene_tool_commit(v_request,v_worker,v_lease,2,p_stamp,s_stamp,'effect','{}')->>'error'='lease';
 assert public.std_scene_tool_commit(v_request,v_worker,v_lease,1,p_stamp,s_stamp-interval '1 second','effect','{}')->>'error'='stale';
 r:=public.std_scene_tool_commit(v_request,v_worker,v_lease,1,p_stamp,s_stamp,'effect',
  '{"kind":"direction","id":"local_glow","label":"local glow","note":"source-bound lamp","x":0.4,"y":0.3,"at":0.6}');
 assert r->>'success'='true',r::text;
 assert (select scene_text='unchanged words' and metadata->>'keep'='original' and metadata#>>'{scene_effect_directions,0,id}'='local_glow' from public.std_project_scenes where project_id=v_project and scene_number=18);
 assert (select updated_at=neighbor_stamp and metadata->>'keep'='neighbor' from public.std_project_scenes where project_id=v_project and scene_number=19);
 assert public.std_scene_tool_commit(v_request,v_worker,v_lease,1,p_stamp,s_stamp,'draft','{"bubble_choices":[]}')->>'error'='stale';
 select updated_at into p_stamp from public.std_projects where id=v_project;
 select updated_at into s_stamp from public.std_project_scenes where project_id=v_project and scene_number=18;
 r:=public.std_scene_tool_commit(v_request,v_worker,v_lease,1,p_stamp,s_stamp,'draft','{"bubble_choices":[]}');
 assert r->>'success'='true',r::text;
 select metadata->'scene_ae_draft' into saved from public.std_project_scenes where project_id=v_project and scene_number=18;
 assert saved->>'direction'='actual original user direction';
 assert (select receipt->>'draft_revision'=saved->>'revision' and receipt->>'direction'='actual original user direction' from public.std_ai_chat_requests where id=v_request);
 update public.std_ai_chat_requests set cancel_requested=true where id=v_request;
 assert public.std_scene_tool_commit(v_request,v_worker,v_lease,1,p_stamp,s_stamp,'effect','{}')->>'error'='lease';
 insert into public.std_project_assets(project_id,scene_number,asset_type,status,file_name,mime_type,metadata) values
 (v_project,18,'other','uploaded','own-preparation.json','application/json',jsonb_build_object('kind','video_toon_preparation','state','queued','enabled',true,'scene_tool_request',jsonb_build_object('id',v_request,'attempt_id',(select attempt_id from public.std_ai_chat_requests where id=v_request)))),
 (v_project,18,'other','uploaded','foreign-preparation.json','application/json',jsonb_build_object('kind','video_toon_preparation','state','queued','enabled',true,'scene_tool_request',jsonb_build_object('id',gen_random_uuid(),'attempt_id',gen_random_uuid())));
 assert public.std_scene_tool_cancel(v_request,v_worker,gen_random_uuid(),1)->>'error'='lease';
 r:=public.std_scene_tool_cancel(v_request,v_worker,v_lease,1);
 assert r->>'success'='true' and r->>'assets'='1',r::text;
 assert (select metadata->>'state'='canceled' and metadata->>'enabled'='false' from public.std_project_assets where project_id=v_project and file_name='own-preparation.json');
 assert (select metadata->>'state'='queued' and metadata->>'enabled'='true' from public.std_project_assets where project_id=v_project and file_name='foreign-preparation.json');
 assert not has_function_privilege('anon','public.std_scene_tool_commit(uuid,text,uuid,integer,timestamptz,timestamptz,text,jsonb)','EXECUTE');
 assert not has_function_privilege('authenticated','public.std_scene_tool_commit(uuid,text,uuid,integer,timestamptz,timestamptz,text,jsonb)','EXECUTE');
 assert has_function_privilege('service_role','public.std_scene_tool_commit(uuid,text,uuid,integer,timestamptz,timestamptz,text,jsonb)','EXECUTE');
 assert not has_function_privilege('anon','public.std_scene_tool_cancel(uuid,text,uuid,integer)','EXECUTE');
end $$;
select 'lease/source/CAS/neighbor/draft/cancel/role checks passed; fixture rolled back' as verification;
