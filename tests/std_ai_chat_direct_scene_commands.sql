-- Run after the migration, inside a transaction. No fixture survives rollback.
begin;
set local statement_timeout='8s';
do $$
declare
 owner text:='dispatch-fixture-'||gen_random_uuid()||'@example.invalid';
 project uuid:=gen_random_uuid(); request uuid:=gen_random_uuid(); worker text:='integrated-dispatch-'||gen_random_uuid();
 stamp timestamptz; selected_stamp timestamptz; revision uuid; r jsonb; bound jsonb; draft jsonb; saved_revision text;
begin
 insert into public.std_projects(id,employee_email,title,project_payload,scene_ae_editing)
 values(project,owner,'[DISPATCH FIXTURE]',jsonb_build_object('image_style','wuxia_webtoon'),true);
 revision:=gen_random_uuid();
 insert into public.std_project_scenes(project_id,scene_number,scene_text,metadata) values
 (project,24,'actual target',jsonb_build_object('keep','original','scene_ae_draft',jsonb_build_object('revision',revision,'direction','existing direction','bubble_choices',jsonb_build_array('preserve')))),
 (project,27,'selected other scene',jsonb_build_object('keep','selected'));
 select updated_at into stamp from public.std_project_scenes where project_id=project and scene_number=24;
 select updated_at into selected_stamp from public.std_project_scenes where project_id=project and scene_number=27;
 insert into public.std_ai_chat_workers(id,label) values(worker,'Stopped synthetic dispatcher');
 insert into public.std_ai_chat_worker_owners(worker_id,owner_email) values(worker,owner);
 r:=public.std_ai_chat_enqueue(owner,request,'24씬을 영상클립으로 만들어서 적용해줘','chat',jsonb_build_object('project_id',project,'scene_number',27),null);
 assert r->>'state'='queued';
 -- Claim only this disposable request; do not touch global production queues.
 update public.std_ai_chat_requests set state='working',worker_id=worker,lease_token=gen_random_uuid(),lease_expires_at=clock_timestamp()+interval '90 seconds' where id=request;
 select to_jsonb(q) into r from public.std_ai_chat_requests q where id=request;
 assert public.std_ai_chat_bind_scene_command(request,worker,gen_random_uuid(),1,project,24,stamp,null,revision)->>'error'='lease';
 assert public.std_ai_chat_bind_scene_command(request,worker,(r->>'lease_token')::uuid,2,project,24,stamp,null,revision)->>'error'='lease';
 assert public.std_ai_chat_bind_scene_command(request,worker,(r->>'lease_token')::uuid,1,gen_random_uuid(),24,stamp,null,revision)->>'error'='not_found';
 assert public.std_ai_chat_bind_scene_command(request,worker,(r->>'lease_token')::uuid,1,project,24,stamp-interval '1 second',null,revision)->>'error'='stale';
 assert public.std_ai_chat_bind_scene_command(request,worker,(r->>'lease_token')::uuid,1,project,24,stamp,null,gen_random_uuid())->>'error'='stale';
 update public.std_ai_chat_requests set cancel_requested=true where id=request;
 assert public.std_ai_chat_bind_scene_command(request,worker,(r->>'lease_token')::uuid,1,project,24,stamp,null,revision)->>'error'='lease';
 update public.std_ai_chat_requests set cancel_requested=false where id=request;
 bound:=public.std_ai_chat_bind_scene_command(request,worker,(r->>'lease_token')::uuid,1,project,24,stamp,null,revision);
 assert bound#>>'{context,scene_number}'='24',bound::text;
 assert bound#>>'{receipt,stage}'='direction_saved';
 select metadata->'scene_ae_draft' into draft from public.std_project_scenes where project_id=project and scene_number=24;
 assert draft->>'direction'=E'existing direction\n\n[AI채팅 수정 요청]\n24씬을 영상클립으로 만들어서 적용해줘';
 assert draft->'bubble_choices'=jsonb_build_array('preserve');
 assert (select metadata->>'keep' from public.std_project_scenes where project_id=project and scene_number=24)='original';
 saved_revision:=draft->>'revision';
 assert public.std_ai_chat_bind_scene_command(request,worker,(r->>'lease_token')::uuid,1,project,24,stamp,null,revision)=bound;
 assert (select metadata#>>'{scene_ae_draft,revision}' from public.std_project_scenes where project_id=project and scene_number=24)=saved_revision;
 assert public.std_ai_chat_bind_scene_command(request,worker,(r->>'lease_token')::uuid,1,project,27,selected_stamp,null,null)->>'error'='identity';
 assert (select updated_at from public.std_project_scenes where project_id=project and scene_number=27)=selected_stamp;
 assert (select metadata from public.std_project_scenes where project_id=project and scene_number=27)=jsonb_build_object('keep','selected');
 assert (select action#>>'{submitted_context,scene_number}' from public.std_ai_chat_requests where id=request)='27';
 assert (select count(*) from public.std_ai_chat_messages where request_id=request)=1;
 assert not has_function_privilege('anon','public.std_ai_chat_bind_scene_command(uuid,text,uuid,integer,uuid,integer,timestamptz,uuid,uuid)','EXECUTE');
 assert not has_function_privilege('authenticated','public.std_ai_chat_bind_scene_command(uuid,text,uuid,integer,uuid,integer,timestamptz,uuid,uuid)','EXECUTE');
end $$;
rollback;
