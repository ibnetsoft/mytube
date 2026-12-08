-- Transaction-only protocol test. No fixture queue or worker record is committed.
begin;
set local statement_timeout='15s';
do $test$
declare owner text:='production-run-test-'||gen_random_uuid()::text||'@example.invalid'; plan uuid:=gen_random_uuid(); worker text:='script-run-test-'||gen_random_uuid()::text;
 run uuid; response jsonb; claimed jsonb; lease uuid; child uuid; revision integer; before_attempt integer;
begin
 insert into public.std_ai_chat_workers(id,label,status) values(worker,'Transaction-only fixture','stopped');
 insert into public.std_ai_chat_worker_owners(worker_id,owner_email) values(worker,owner);
 insert into public.std_ai_chat_production_plans(id,owner_email,contract,message,locale,settings,settings_sha256)
 values(plan,owner,'ai_chat_full_production_settings/v1','Fixture request','th','{"script":{"title":"Fixture"}}',repeat('a',64));
 response:=public.std_ai_chat_production_start(owner,plan,repeat('a',64));run:=(response->>'id')::uuid;
 if run is null then raise exception 'Start failed: %',response;end if;
 if public.std_ai_chat_production_start(owner,plan,repeat('a',64))->>'id'<>run::text then raise exception 'Duplicate run';end if;
 if public.std_ai_chat_production_start('other@example.invalid',plan,repeat('a',64))->>'error'<>'missing' then raise exception 'Owner isolation failed';end if;
 claimed:=public.std_ai_chat_production_claim(run);lease:=(claimed->>'lease_token')::uuid;
 if public.std_ai_chat_production_claim(run) is not null then raise exception 'Double claim';end if;
 if public.std_ai_chat_production_dispatch(run,null,'Fixture request',null,'{}')->>'error'<>'stale' then raise exception 'Null lease accepted';end if;
 if public.std_ai_chat_production_checkpoint(run,null,'{"state":"failed"}') then raise exception 'Null checkpoint lease accepted';end if;
 response:=public.std_ai_chat_production_dispatch(run,gen_random_uuid(),'Fixture request',null,'{}');
 if response->>'error'<>'stale' then raise exception 'Lease not fenced';end if;
 response:=public.std_ai_chat_production_dispatch(run,lease,'Fixture request',null,'{"contract":"ai_chat_script_settings/v1","confirmed":true,"settings":{"title":"Fixture"}}');child:=(response->>'id')::uuid;
 if child is null then raise exception 'Dispatch failed: %',response;end if;
 if (select reply_locale from public.std_ai_chat_requests where id=child)<>'th' then raise exception 'Reply language changed';end if;
 response:=public.std_ai_chat_production_dispatch(run,lease,'Fixture request',null,'{"contract":"ai_chat_script_settings/v1","confirmed":true,"settings":{"title":"Fixture"}}');
 if response->>'id'<>child::text or (select count(*) from public.std_ai_chat_production_steps where run_id=run)<>1 then raise exception 'Duplicate step';end if;
 select r.revision into revision from public.std_ai_chat_production_runs r where id=run;
 response:=public.std_ai_chat_production_control(owner,run,revision,'cancel');
 if response ? 'error' then raise exception 'Cancel failed: %',response;end if;
 if (select state from public.std_ai_chat_requests where id=child)<>'cancelled' then raise exception 'Child cancellation failed';end if;
 if public.std_ai_chat_production_dispatch(run,lease,'Fixture request',null,'{}')->>'error'<>'stale' then raise exception 'Dispatch after cancellation';end if;
 if not public.std_ai_chat_production_checkpoint(run,lease,'{"state":"cancelled"}') then raise exception 'Cancellation acknowledgement failed';end if;
 if public.std_ai_chat_production_checkpoint(run,lease,'{"stage":"registration"}') then raise exception 'Expired fence accepted';end if;
 select r.revision into revision from public.std_ai_chat_production_runs r where id=run;
 response:=public.std_ai_chat_production_control(owner,run,revision,'retry');
 if response ? 'error' or (select attempt from public.std_ai_chat_requests where id=child)<>2 then raise exception 'Cancelled queue resume failed: %',response;end if;
 update public.std_ai_chat_requests set state='failed' where id=child;
 claimed:=public.std_ai_chat_production_claim(run);lease:=(claimed->>'lease_token')::uuid;
 perform public.std_ai_chat_production_checkpoint(run,lease,'{"state":"failed"}');
 select r.revision into revision from public.std_ai_chat_production_runs r where id=run;
 response:=public.std_ai_chat_production_control(owner,run,revision,'retry');
 if response ? 'error' or (select attempt from public.std_ai_chat_requests where id=child)<>3 then raise exception 'Failed stage retry failed';end if;
 if public.std_ai_chat_production_control(owner,run,revision,'retry')->>'error'<>'stale' then raise exception 'Stale action accepted';end if;
 if (select count(*) from public.std_ai_chat_requests where owner_email=owner)<>1 then raise exception 'Retry duplicated child request';end if;
 raise notice 'PASS: owner/hash/lease/dispatch fencing, single run/step, language, cancel, same-request resume and retry';
end $test$;
rollback;
