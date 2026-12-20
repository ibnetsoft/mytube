-- SET air.qa_user_id to an existing owned QA profile UUID; all fixtures roll back.
begin;
set local statement_timeout='10s';
set local role service_role;
do $$
declare uid uuid:=current_setting('air.qa_user_id')::uuid;
 plan uuid:=gen_random_uuid(); project uuid:=gen_random_uuid(); run uuid:=gen_random_uuid(); lease uuid:=gen_random_uuid(); audio uuid:=gen_random_uuid(); rev timestamptz:=clock_timestamp(); ok boolean; result jsonb; wrapper uuid:=gen_random_uuid(); task uuid:=gen_random_uuid(); blocked boolean:=false; normal_plan uuid:=gen_random_uuid(); normal_run uuid:=gen_random_uuid();
begin
 assert not has_function_privilege('anon','public.std_shopping_production_start(text,uuid,text)','execute');
 assert not has_function_privilege('authenticated','public.std_shopping_production_boundary(uuid,uuid,uuid,timestamptz,jsonb,jsonb,jsonb,jsonb)','execute');
 assert has_function_privilege('service_role','public.std_shopping_production_start(text,uuid,text)','execute');
 -- All fixtures live in this rolled-back transaction. No worker can see them.
 insert into public.std_ai_chat_production_plans(id,owner_email,contract,message,locale,settings,settings_sha256,status)
 values(plan,'shopping-fixture@example.invalid','ai_chat_full_production_settings/v1','rollback fixture','ko','{"script":{"shopping":{"contract":"shopping_video_settings/v1","paid_voice_review":false}},"voice":{"strategy":"shopping_automatic"},"delivery":{"target":"render"}}',repeat('a',64),'setup_confirmed');
 insert into public.std_projects(id,user_id,employee_email,title,status,updated_at,project_payload,progress_payload)
 values(project,uid,'shopping-fixture@example.invalid','ROLLBACK shopping boundary fixture','in_progress',rev,'{}',jsonb_build_object('tts_asset_id',audio));
 insert into public.std_ai_chat_production_runs(id,plan_id,owner_email,plan_sha256,state,stage,project_id,lease_token,lease_until)
 values(run,plan,'shopping-fixture@example.invalid',repeat('a',64),'running','voice',project,lease,now()+interval '2 minutes');
 result:=public.std_shopping_production_start('shopping-fixture@example.invalid',plan,repeat('a',64));assert result->>'id'=run::text;
 result:=public.std_shopping_production_start('other@example.invalid',plan,repeat('a',64));assert result->>'error'='missing';
 result:=public.std_shopping_production_start('shopping-fixture@example.invalid',plan,repeat('b',64));assert result->>'error'='stale';
 ok:=public.std_shopping_production_boundary(run,gen_random_uuid(),project,rev,'{}','{}','{}','[]');assert ok=false;
 ok:=public.std_shopping_production_boundary(run,lease,project,rev-interval '1 second','{}','{}','{}','[]');assert ok=false;
 insert into public.std_project_assets(id,project_id,asset_type,file_name,mime_type,file_size,status,metadata)
 values(audio,project,'audio','fixture.wav','audio/wav',1000,'uploaded',jsonb_build_object('sha256',repeat('c',64)));
 ok:=public.std_shopping_production_boundary(run,lease,project,rev,'{}','{}',jsonb_build_object('voice_asset_id',audio,'voice_sha256',repeat('c',64),'voice_review',jsonb_build_object('method','recording_file_and_clock_checks','perceptual_review','not_performed','paid_voice_review',false)),'[]');assert ok;
 assert (select voice_review->>'perceptual_review'='not_performed' from public.std_ai_chat_production_runs where id=run);
 update public.std_projects set project_payload=jsonb_build_object('shorts_cover_design',jsonb_build_object('production_run_id',run)),progress_payload=progress_payload||'{"shorts_cover_completed":true}'::jsonb where id=project;
 update public.std_ai_chat_production_runs set stage='postproduction' where id=run;
 ok:=public.std_shopping_submit_render(run,lease,rev,jsonb_build_object('id',wrapper,'asset_type','original','file_name','fixture.json','mime_type','application/vnd.air.shopping-render+json','file_size',0,'metadata',jsonb_build_object('kind','shopping_render','production_run_id',run,'remote_task_id',task,'source_hash',repeat('a',64),'voice_sha256',repeat('c',64))));
 assert ok;
 assert (select submitted_at is not null and status='review_requested' from public.std_projects where id=project);
 assert (select stage='render' from public.std_ai_chat_production_runs where id=run);
 select updated_at into rev from public.std_projects where id=project;
 insert into public.remote_render_queue(id,project_id,project_name,email,status,render_mode,metadata)
 values(task,1900000001,'ROLLBACK shopping render fixture','shopping-fixture@example.invalid','pending','gcs_portrait_v1',jsonb_build_object('shopping_production_run_id',run,'std_web_project_id',project,'ae_mouth_job_id',wrapper));
 update public.std_ai_chat_production_runs set cancel_requested=true where id=run;
 begin
  update public.remote_render_queue set status='rendering' where id=task;
 exception when raise_exception then blocked:=true;
 end;
 assert blocked;
 ok:=public.std_shopping_adopt_final(run,lease,rev,'{}');assert ok=false;


 ok:=public.std_shopping_production_boundary(run,lease,project,rev,'{}','{}','{}','[]');assert ok=false;
 update public.std_ai_chat_production_runs set cancel_requested=false where id=run;
 -- A late cancelled output never adopts; the active exact completed queue can.
 update public.remote_render_queue set status='completed',metadata=metadata||jsonb_build_object('gcs_bucket','fixture-bucket','gcs_path','std-renders/'||task||'/fixture.mp4') where id=task;
 ok:=public.std_shopping_adopt_final(run,lease,rev,jsonb_build_object('id',gen_random_uuid(),'asset_type','video','mime_type','video/mp4','file_name','ROLLBACK-fixture.mp4','file_size',18011,'metadata',jsonb_build_object('kind','motion_final','job_id',wrapper,'production_run_id',run,'remote_render_queue_id',task,'sha256',repeat('d',64),'width',1080,'height',1920,'gcs_bucket','fixture-bucket','gcs_path','std-renders/'||task||'/fixture.mp4','review',jsonb_build_object('final_voice_sha256',repeat('c',64),'paid_voice_review',false,'perceptual_voice_review','not_performed'))));
 assert ok;
 insert into public.std_ai_chat_production_plans(id,owner_email,contract,message,locale,settings,settings_sha256,status)
 values(normal_plan,'longform-fixture@example.invalid','ai_chat_full_production_settings/v1','rollback longform fixture','ko','{"script":{"title":"Longform"},"voice":{"strategy":"audition_select"}}',repeat('b',64),'setup_confirmed');
 insert into public.std_ai_chat_production_runs(id,plan_id,owner_email,plan_sha256,state,stage,project_id,lease_token,lease_until)
 values(normal_run,normal_plan,'longform-fixture@example.invalid',repeat('b',64),'running','voice',project,lease,now()+interval '2 minutes');
 ok:=public.std_shopping_production_boundary(normal_run,lease,project,rev,'{}','{}','{}','[]');assert ok=false;
 raise notice 'PASS shopping owner/hash/idempotency/lease/revision/cancellation/longform exclusion/technical voice record';
end $$;
rollback;
