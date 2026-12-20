-- Disposable fixtures only. Run inside a transaction and always roll back.
-- The schema rehearsal prepends the additive migration without its COMMIT.
set local role service_role;
set local statement_timeout='15s';
do $$
declare c uuid:=gen_random_uuid(); p uuid; request_id uuid:=gen_random_uuid(); other_request uuid:=gen_random_uuid();
 normal_plan uuid:=gen_random_uuid(); normal_run uuid:=gen_random_uuid(); shopping_run uuid:=gen_random_uuid();
 owner text:='commerce-rollback-fixture@example.invalid'; result jsonb; product jsonb; settings jsonb; brief jsonb; rev integer;
begin
 assert not has_table_privilege('anon','public.std_commerce_products','select');
 assert not has_table_privilege('authenticated','public.std_commerce_connections','select');
 assert not has_function_privilege('anon','public.std_commerce_video_admit()','execute');
 assert not has_function_privilege('authenticated','public.std_commerce_source_locations(text,uuid,uuid,bigint,text)','execute');
 assert has_function_privilege('service_role','public.std_commerce_product_save(text,uuid,bigint,jsonb,text)','execute');
 assert (select relrowsecurity from pg_class where oid='public.std_commerce_products'::regclass);
 insert into public.std_commerce_connections(id,owner_email,external_store_id,label,token_sha256,expires_at)
 values(c,owner,'rollback-store','ROLLBACK commerce fixture',repeat('a',64),now()+interval '1 day');
 product:=jsonb_build_object('contract','commerce_product/v1','external_id','rollback-product','name','ROLLBACK QA tee','brand','QA','category','상의','description','면 소재 티셔츠',
 'facts','[]'::jsonb,'variants','[{"id":"black-m","sku":"QA-BLACK-M","options":[{"name":"color","value":"BLACK"}],"stock":1,"price":"10","currency":"USD"}]'::jsonb,
 'assets',jsonb_build_array(jsonb_build_object('id','front-v1','url','https://shop.example.com/old.png','sha256',repeat('b',64),'mime_type','image/png','variant_ids',jsonb_build_array('black-m'),'role','front')));
 result:=public.std_commerce_product_save(owner,c,0,product,repeat('1',64));p:=(result->>'id')::uuid;assert result->>'revision'='1';
 result:=public.std_commerce_product_save(owner,c,0,product,repeat('1',64));assert result->>'id'=p::text and result->>'unchanged'='true';
 result:=public.std_commerce_product_save('other@example.invalid',c,1,product,repeat('2',64));assert result->>'error'='missing';
 result:=public.std_commerce_product_save(owner,c,0,product||'{"name":"stale edit"}'::jsonb,repeat('2',64));assert result->>'error'='stale';
 result:=public.std_commerce_product_save(owner,c,1,jsonb_set(product,'{assets,0,sha256}',to_jsonb(repeat('c',64))),repeat('2',64));assert result->>'error'='source';
 assert (select revision=1 from public.std_commerce_products where id=p);
 brief:=jsonb_build_object('contract','commerce_product_brief/v1','connection_id',c,'product_id',p,'product_revision',1,'variant_id','black-m','product',product);
 settings:=jsonb_build_object('script',jsonb_build_object('shopping',jsonb_build_object('contract','shopping_video_settings/v1','paid_voice_review',false,'product_source',brief)),
 'voice',jsonb_build_object('strategy','shopping_automatic'),'delivery',jsonb_build_object('target','render','visibility','private'));
 insert into public.std_ai_chat_production_plans(id,owner_email,contract,message,locale,settings,settings_sha256,status)
 values(request_id,owner,'ai_chat_full_production_settings/v1','ROLLBACK QA catalog request','ko',settings,repeat('d',64),'setup_confirmed');
 result:=public.std_commerce_video_enqueue('other@example.invalid',c,p,1,'black-m',request_id,request_id,repeat('d',64),repeat('e',64),repeat('f',64));assert result->>'error'='missing';
 result:=public.std_commerce_video_enqueue(owner,c,p,1,'wrong',request_id,request_id,repeat('d',64),repeat('e',64),repeat('f',64));assert result->>'error'='invalid';
 result:=public.std_commerce_video_enqueue(owner,c,p,1,'black-m',request_id,request_id,repeat('d',64),repeat('e',64),repeat('f',64));assert result->>'id'=request_id::text;
 result:=public.std_commerce_video_enqueue(owner,c,p,1,'black-m',request_id,request_id,repeat('d',64),repeat('e',64),repeat('f',64));assert result->>'reused'='true';
 result:=public.std_commerce_video_enqueue(owner,c,p,1,'black-m',request_id,request_id,repeat('d',64),repeat('0',64),repeat('f',64));assert result->>'error'='conflict';
 insert into public.std_ai_chat_production_plans(id,owner_email,contract,message,locale,settings,settings_sha256,status)
 values(other_request,owner,'ai_chat_full_production_settings/v1','ROLLBACK retry new id','ko',settings,repeat('d',64),'setup_confirmed');
 result:=public.std_commerce_video_enqueue(owner,c,p,1,'black-m',other_request,other_request,repeat('d',64),repeat('e',64),repeat('f',64));assert result->>'id'=request_id::text;
 assert (select count(*)=1 from public.std_commerce_video_requests where connection_id=c);
 -- A normal/longform run remains untouched and occupies the existing slot.
 insert into public.std_ai_chat_production_plans(id,owner_email,contract,message,locale,settings,settings_sha256,status)
 values(normal_plan,owner,'ai_chat_full_production_settings/v1','ROLLBACK longform preservation','ko','{}',repeat('0',64),'setup_confirmed');
 insert into public.std_ai_chat_production_runs(id,plan_id,owner_email,plan_sha256) values(normal_run,normal_plan,owner,repeat('0',64));
 result:=public.std_commerce_video_admit();assert result->>'admitted'='0';
 assert (select state='queued' and run_id is null from public.std_commerce_video_requests where id=request_id);
 assert (select state='queued' and not cancel_requested from public.std_ai_chat_production_runs where id=normal_run);
 delete from public.std_ai_chat_production_runs where id=normal_run;
 -- Lost-response recovery: a run already created for this exact plan is reused.
 insert into public.std_ai_chat_production_runs(id,plan_id,owner_email,plan_sha256) values(shopping_run,request_id,owner,repeat('d',64));
 result:=public.std_commerce_video_admit();assert result->>'admitted'='1';
 assert (select state='dispatched' and run_id=shopping_run from public.std_commerce_video_requests where id=request_id);
 result:=public.std_commerce_video_admit();assert result->>'admitted'='0';
 result:=public.std_commerce_video_control(owner,c,request_id,1,null,'cancel');assert result->>'error'='stale';
 select revision into rev from public.std_ai_chat_production_runs where id=shopping_run;
 result:=public.std_commerce_video_control(owner,c,request_id,2,rev,'cancel');assert not result ? 'error';
 assert (select state='cancelled' from public.std_commerce_video_requests where id=request_id);
 assert (select cancel_requested from public.std_ai_chat_production_runs where id=shopping_run);
 -- Source locator refresh never rewrites the frozen revision or source bytes.
 product:=jsonb_set(product,'{assets,0,url}','"https://shop.example.com/refreshed.png"'::jsonb);
 result:=public.std_commerce_product_save(owner,c,1,product,repeat('2',64));assert result->>'revision'='2';
 result:=public.std_commerce_source_locations(owner,c,p,1,'black-m');assert result#>>'{0,url}'='https://shop.example.com/refreshed.png';
 result:=public.std_commerce_source_locations('other@example.invalid',c,p,1,'black-m');assert result='[]'::jsonb;
 result:=public.std_commerce_source_locations(owner,c,p,1,'other');assert result='[]'::jsonb;
 assert (select snapshot#>>'{assets,0,url}'='https://shop.example.com/old.png' from public.std_commerce_product_versions where product_id=p and revision=1);
 result:=public.std_commerce_video_enqueue(owner,c,p,1,'black-m',other_request,other_request,repeat('d',64),repeat('e',64),repeat('f',64));assert result->>'id'=request_id::text and result->>'reused'='true';
 result:=public.std_commerce_video_enqueue(owner,c,p,1,'black-m',gen_random_uuid(),other_request,repeat('d',64),repeat('e',64),repeat('f',64));assert result->>'error'='stale';
 -- A new, queued request can be cancelled before the worker ever sees it.
 brief:=jsonb_set(brief,'{product_revision}','2'::jsonb);brief:=jsonb_set(brief,'{product}',product);
 settings:=jsonb_set(settings,'{script,shopping,product_source}',brief);
 other_request:=gen_random_uuid();
 insert into public.std_ai_chat_production_plans(id,owner_email,contract,message,locale,settings,settings_sha256,status)
 values(other_request,owner,'ai_chat_full_production_settings/v1','ROLLBACK new product revision','ko',settings,repeat('d',64),'setup_confirmed');
 result:=public.std_commerce_video_enqueue(owner,c,p,2,'black-m',other_request,other_request,repeat('d',64),repeat('e',64),repeat('f',64));assert result->>'id'=other_request::text;
 result:=public.std_commerce_revoke(owner,c);assert result->>'success'='true';
 assert (select state='cancelled' and run_id is null from public.std_commerce_video_requests where id=other_request);
 result:=public.std_commerce_product_save(owner,c,2,product,repeat('3',64));assert result->>'error'='revoked';
end $$;
select 'commerce schema, owner isolation, revisions, deduplication, admission, cancellation, source refresh and longform preservation passed' as result;
