begin;
set local statement_timeout='10s';
do $$
declare server text:='server-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';a text:='a@example.invalid';b text:='b@example.invalid';
 c text:='c@example.invalid';rid uuid:=gen_random_uuid();bid uuid:=gen_random_uuid();cid uuid:=gen_random_uuid();lease jsonb;other jsonb;limits jsonb:='{"ae":1,"chat":2,"script":2,"generation":2,"io":2}';
begin
 assert public.std_execution_server_pair(a) is null;
 perform public.std_execution_server_heartbeat(server,'fixture',1,'{"protocol":"air_execution_server/v1"}',limits,4,true);
 assert public.std_execution_server_pair(a)=server;
 assert public.std_execution_server_pair(b)=server;
 assert public.std_execution_server_pair(c)=server;
 assert not has_function_privilege('anon','public.std_ai_chat_claim_server(text,text[])','execute');
 assert not has_table_privilege('authenticated','public.std_execution_servers','select');
 perform public.std_ai_chat_enqueue(a,rid,'fixture a','script_generate',null,null);
 perform public.std_ai_chat_enqueue(b,bid,'fixture b','script_generate',null,null);
 perform public.std_ai_chat_enqueue(c,cid,'fixture c','script_generate',null,null);
 update public.std_ai_chat_requests set created_at=now()-interval '3s' where id=rid;
 update public.std_ai_chat_requests set created_at=now()-interval '2s' where id=bid;
 update public.std_ai_chat_requests set created_at=now()-interval '1s' where id=cid;
 assert jsonb_array_length(public.std_execution_server_queue(server))=3;
 assert public.std_execution_server_queue(server)->0->>'owner_email'=a;
 assert public.std_ai_chat_claim_server('server-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',array['script']) is null;
 lease:=public.std_ai_chat_claim_server(server,array['script']);assert lease->>'owner_email'=a;
 other:=public.std_ai_chat_claim_server(server,array['script']);assert other->>'owner_email'=b;
 assert public.std_ai_chat_claim_server(server,array['script']) is null;
 assert not public.std_ai_chat_publish(rid,server,gen_random_uuid(),1,'completed','{}','{}','wrong',null);
 assert not public.std_ai_chat_publish(rid,server,(lease->>'lease_token')::uuid,2,'completed','{}','{}','wrong',null);
 assert public.std_ai_chat_publish(rid,server,(lease->>'lease_token')::uuid,1,'completed','{}','{}','only a',null);
 assert (select owner_email from public.std_ai_chat_messages where request_id=rid and role='assistant')=a;
 assert not exists(select 1 from public.std_ai_chat_messages where request_id=rid and owner_email=b);
 assert public.std_ai_chat_claim_server(server,array['script'])->>'owner_email'=c;
 assert not public.std_execution_server_release(server,bid,1,gen_random_uuid());
 assert public.std_execution_server_control(server,bid,1,'cancel')->>'state'='cancelling';
 assert public.std_ai_chat_publish(bid,server,(other->>'lease_token')::uuid,1,'completed','{}','{}','late wrong success',null);
 assert not exists(select 1 from public.std_ai_chat_messages where request_id=bid and role='assistant');
 update public.std_execution_servers set enabled=false where worker_id=server;
 perform public.std_execution_server_heartbeat(server,'fixture',1,'{"protocol":"air_execution_server/v1"}',limits,4,true);
 assert public.std_ai_chat_claim_server(server,array['chat']) is null;
end $$;
rollback;

begin;
do $$
declare server text:='server-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';old text:='integrated-fixture';
 a text:='a@example.invalid';b text:='b@example.invalid';rid uuid:=gen_random_uuid();bid uuid:=gen_random_uuid();
 project uuid:=gen_random_uuid();lease jsonb;limits jsonb:='{"ae":1,"chat":2,"script":2,"generation":2,"io":2}';
begin
 perform public.std_execution_server_heartbeat(server,'fixture',1,'{"protocol":"air_execution_server/v1"}',limits,4,true);
 insert into public.std_ai_chat_workers(id,label)values(old,'legacy fixture');
 insert into public.std_ai_chat_worker_owners(worker_id,owner_email)values(old,a);
 perform public.std_ai_chat_enqueue(a,rid,'fixture','scene_edit',jsonb_build_object('project_id',project),null);
 update public.std_ai_chat_requests set state='working',worker_id=old,lease_token=gen_random_uuid(),lease_expires_at=now()+interval '60s' where id=rid;
 assert public.std_execution_server_pair(a) is null; -- live legacy work must remain owned
 assert (select enabled from public.std_ai_chat_worker_owners where worker_id=old and owner_email=a);
 update public.std_ai_chat_requests set state='queued',worker_id=null,lease_token=null where id=rid;
 assert public.std_execution_server_pair(a)=server;
 assert not(select enabled from public.std_ai_chat_worker_owners where worker_id=old and owner_email=a);
 assert public.std_execution_server_pair(b)=server;
 perform public.std_ai_chat_enqueue(b,bid,'fixture','scene_edit',jsonb_build_object('project_id',project),null);
 update public.std_ai_chat_requests set created_at=now()-interval '1s' where id=rid;
 lease:=public.std_ai_chat_claim_server(server,array['generation']);assert lease->>'id'=rid::text;
 assert public.std_ai_chat_claim_server(server,array['generation']) is null; -- project is serialized
 update public.std_ai_chat_requests set lease_expires_at=now()-interval '1s' where id=rid;
 perform public.std_ai_chat_claim_server(server,array['chat']);
 assert (select state from public.std_ai_chat_requests where id=rid)='interrupted';
 assert (select lease_token from public.std_ai_chat_requests where id=rid) is not null; -- no blind replay
 assert public.std_execution_server_interrupt(server,rid,1,(lease->>'lease_token')::uuid,true);
 assert (select runtime#>>array['tasks',rid::text,'_execution_stopped'] from public.std_ai_chat_requests where id=rid)='true';
 begin
  perform public.std_execution_server_heartbeat(server,'fixture',1,'{}','{}',4,true);
  assert false,'missing protocol/AE exclusivity must be rejected';
 exception when raise_exception then
  if SQLERRM like 'missing protocol%' then raise;end if;
 end;
end $$;
rollback;
