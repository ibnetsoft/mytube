// Generate a bounded cleanup transaction for this task's exact disposable IDs.
// Does not execute SQL. Refuses active work or non-QA data in the database.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..'),dir=path.join(root,'.runtime/commerce-qa')
const audits=fs.readdirSync(dir).filter(n=>/^http-.*\.json$/.test(n)).map(n=>JSON.parse(fs.readFileSync(path.join(dir,n),'utf8')))
const collect=key=>[...new Set(audits.flatMap(a=>a[key]||[]))]
const values=items=>{assert(items.every(id=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)));return items.length?'array['+items.map(id=>"'"+id+"'::uuid").join(',')+']':"'{}'::uuid[]"}
const connections=values(collect('connections')),plans=values(collect('plans'))
const sql=`begin;
set local statement_timeout='10s';
set local lock_timeout='3s';
do $$
declare cs uuid[]:=${connections};ps uuid[]:=${plans};
begin
 if exists(select 1 from public.std_commerce_connections where id=any(cs) and (label<>'QA commerce integration - disposable' or external_store_id not like 'QA-COMMERCE-%' or revoked_at is null)) then raise exception 'Non-disposable or active connection; preserve it';end if;
 if exists(select 1 from public.std_commerce_video_requests where connection_id=any(cs) and (run_id is not null or state<>'cancelled')) then raise exception 'Production may exist; preserve all records';end if;
 if exists(select 1 from public.std_ai_chat_production_runs where plan_id=any(ps)) then raise exception 'Actual production exists; preserve it';end if;
 if exists(select 1 from public.std_ai_chat_production_plans where id=any(ps) and (settings#>>'{script,shopping,product_source,connection_id}'=any(select x::text from unnest(cs) x)) is not true) then raise exception 'Plan is not a fixture';end if;
 delete from public.std_commerce_request_receipts where connection_id=any(cs);
 delete from public.std_commerce_video_requests where connection_id=any(cs);
 delete from public.std_commerce_product_versions where product_id in(select id from public.std_commerce_products where connection_id=any(cs));
 delete from public.std_commerce_products where connection_id=any(cs);
 delete from public.std_commerce_source_identities where connection_id=any(cs);
 delete from public.std_commerce_connections where id=any(cs);
 delete from public.std_ai_chat_production_plans where id=any(ps);
end $$;
select 'Only exact revoked QA connections, catalogue fixtures and unused plans removed; no media/project/run touched' as result;
commit;`
fs.writeFileSync(path.join(dir,'cleanup.sql'),sql)
console.log(JSON.stringify({cleanup_sql_written:true,fixture_connections:collect('connections').length,unused_plans:collect('plans').length,executed:false}))
