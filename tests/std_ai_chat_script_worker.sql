begin;
set local statement_timeout='8s';
do $$
declare owner text:='script-fixture-'||gen_random_uuid()||'@example.invalid';rid uuid:=gen_random_uuid();lease jsonb;image uuid;
begin
 insert into public.std_ai_chat_workers(id,label) values('integrated-production-fixture','Fixture'),('script-production-fixture','Fixture') on conflict(id) do nothing;
 insert into public.std_ai_chat_worker_owners(worker_id,owner_email) values('integrated-production-fixture',owner),('script-production-fixture',owner);
 perform public.std_ai_chat_enqueue(owner,rid,'fixture image','image_generate',null,null);
 assert public.std_ai_chat_claim('integrated-production-fixture') is null;
 lease:=public.std_ai_chat_claim('script-production-fixture');assert lease->>'id'=rid::text;
 image:=public.std_ai_chat_register_image(rid,'script-production-fixture',(lease->>'lease_token')::uuid,1,
 jsonb_build_object('sha256',repeat('a',64),'bucket','fixture','object_path','ai-chat/'||rid||'/1/fixture.png','width',128,'height',96,'file_size',100,'mime_type','image/png'));
 assert exists(select 1 from public.std_ai_chat_artifacts where id=image and owner_email=owner);
 perform public.std_ai_chat_control(owner,rid,1,'cancel');
 begin
  perform public.std_ai_chat_register_image(rid,'script-production-fixture',(lease->>'lease_token')::uuid,1,
   jsonb_build_object('sha256',repeat('a',64),'bucket','fixture','object_path','ai-chat/'||rid||'/1/fixture.png','width',128,'height',96,'file_size',100,'mime_type','image/png'));
  raise exception 'Cancelled image was registered';
 exception when sqlstate '55000' then null;end;
 assert not has_table_privilege('anon','public.std_ai_chat_artifacts','SELECT');
 assert not has_table_privilege('authenticated','public.std_ai_chat_artifacts','SELECT');
end $$;
rollback;
