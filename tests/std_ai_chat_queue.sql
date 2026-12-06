-- Transactional production-schema check; leaves no test rows or claimed work.
begin;
set local statement_timeout='8s';
do $$
declare owner text:='cloud-chat-fixture-'||gen_random_uuid()||'@example.invalid';rid uuid:=gen_random_uuid();lease jsonb;other jsonb;result jsonb;old_token uuid;
begin
 insert into public.std_ai_chat_workers(id,label) values('fixture-worker','Fixture'),('competing-worker','Fixture') on conflict(id) do nothing;
 insert into public.std_ai_chat_worker_owners(worker_id,owner_email) values('fixture-worker',owner),('competing-worker',owner);
 result:=public.std_ai_chat_enqueue(owner,rid,'fixture','chat',null,null);
 assert result->>'state'='queued';
 assert public.std_ai_chat_claim('unpaired-worker') is null;
 perform public.std_ai_chat_enqueue(owner,rid,'fixture','chat',null,null);
 assert (select count(*) from public.std_ai_chat_messages where request_id=rid)=1;
 assert public.std_ai_chat_enqueue(owner,rid,'different','chat',null,null)->>'error'='identity';
 assert public.std_ai_chat_control('other-owner',rid,1,'cancel')->>'error'='missing';
 lease:=public.std_ai_chat_claim('fixture-worker');assert lease->>'id'=rid::text;
 old_token:=(lease->>'lease_token')::uuid;
 assert public.std_ai_chat_claim('competing-worker') is null;
 assert not public.std_ai_chat_publish(rid,'fixture-worker',gen_random_uuid(),1,'completed','{}','{}','wrong reply',null);
 assert public.std_ai_chat_publish(rid,'fixture-worker',old_token,1,'queued','{}','{}',null,null);
 assert public.std_ai_chat_claim('competing-worker') is null;
 perform public.std_ai_chat_control(owner,rid,1,'cancel');
 perform public.std_ai_chat_publish(rid,'fixture-worker',old_token,1,'completed','{}','{}','late reply',null);
 assert (select state from public.std_ai_chat_requests where std_ai_chat_requests.id=rid)='cancelling';
 assert not exists(select 1 from public.std_ai_chat_messages where request_id=rid and role='assistant');
 perform public.std_ai_chat_publish(rid,'fixture-worker',old_token,1,'cancelled','{}','{}',null,null);
 assert not public.std_ai_chat_publish(rid,'fixture-worker',old_token,1,'completed','{}','{}','late completion',null);
 update public.std_ai_chat_requests set state='cancel_pending' where std_ai_chat_requests.id=rid;
 assert public.std_ai_chat_claim('fixture-worker') is null; -- No endless recovery loop or queue starvation.
 perform public.std_ai_chat_control(owner,rid,1,'cancel');
 other:=public.std_ai_chat_claim('fixture-worker');assert other->>'id'=rid::text;
 perform public.std_ai_chat_publish(rid,'fixture-worker',(other->>'lease_token')::uuid,1,'cancelled','{}','{}',null,null);
 update public.std_ai_chat_requests set state='failed' where std_ai_chat_requests.id=rid;
 perform public.std_ai_chat_control(owner,rid,1,'retry');perform public.std_ai_chat_control(owner,rid,1,'retry');
 assert (select attempt from public.std_ai_chat_requests where std_ai_chat_requests.id=rid)=2;
 other:=public.std_ai_chat_claim('fixture-worker');assert other->>'id'=rid::text;
 assert not public.std_ai_chat_publish(rid,'fixture-worker',old_token,1,'completed','{}','{}','stale reply',null);
 assert not has_table_privilege('anon','public.std_ai_chat_messages','SELECT');
 assert not has_table_privilege('authenticated','public.std_ai_chat_requests','UPDATE');
 assert not has_function_privilege('anon','public.std_ai_chat_claim(text)','EXECUTE');
end $$;
rollback;
