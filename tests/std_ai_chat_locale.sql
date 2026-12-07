begin;
set local statement_timeout='10s';
set local role service_role;
do $$
declare owner text:='thai-locale-fixture@example.invalid'; request_uuid uuid:=gen_random_uuid(); result jsonb;
begin
 result:=public.std_ai_chat_enqueue_localized(owner,request_uuid,'원문은 변경하지 않는다','chat',null,null,'th');
 assert result->>'id'=request_uuid::text;
 assert (select reply_locale from public.std_ai_chat_requests where std_ai_chat_requests.id=request_uuid)='th';
 assert (select text from public.std_ai_chat_messages where request_id=request_uuid and role='user')='원문은 변경하지 않는다';
 result:=public.std_ai_chat_enqueue_localized(owner,request_uuid,'원문은 변경하지 않는다','chat',null,null,'th');
 assert result->>'id'=request_uuid::text;
 assert (select count(*) from public.std_ai_chat_messages where request_id=request_uuid)=1;
 result:=public.std_ai_chat_enqueue_localized(owner,request_uuid,'원문은 변경하지 않는다','chat',null,null,'ko');
 assert result->>'error'='identity';
 result:=public.std_ai_chat_enqueue_localized(owner,gen_random_uuid(),'invalid','chat',null,null,'xx');
 assert result->>'error'='invalid';
 update public.std_ai_chat_requests set state='failed' where std_ai_chat_requests.id=request_uuid;
 result:=public.std_ai_chat_control(owner,request_uuid,1,'retry');
 assert result->>'state'='queued';
 assert (select reply_locale from public.std_ai_chat_requests where std_ai_chat_requests.id=request_uuid)='th';
 assert not has_function_privilege('authenticated','public.std_ai_chat_enqueue_localized(text,uuid,text,text,jsonb,jsonb,text,uuid,jsonb)','EXECUTE');
end $$;
rollback;
