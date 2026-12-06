/* Local PostgreSQL/WASM verification. The dev-only module path is explicit;
 * no remote connection string, operating SQL, or product dependency is used. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {PGlite}=require(path.resolve(process.argv[2])),root=path.resolve(__dirname,'..'),out=path.resolve(process.argv[3])
const migration=fs.readdirSync(path.join(root,'supabase/migrations')).find(n=>n.endsWith('_secure_motion_pilot_control_tables.sql'))
assert.ok(migration);assert.equal(fs.existsSync(out),false);fs.mkdirSync(out,{recursive:true})
;(async()=>{
 const db=new PGlite(),checks=[]
 const check=(name,detail)=>checks.push({name,passed:true,...detail})
 try{
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
   CREATE TABLE public.global_settings(key TEXT PRIMARY KEY,value TEXT);
   CREATE TABLE public.remote_render_queue(id UUID PRIMARY KEY,job_type TEXT,worker_group TEXT,
    status TEXT,worker_status TEXT,priority INTEGER,created_at TIMESTAMPTZ DEFAULT now(),updated_at TIMESTAMPTZ DEFAULT now(),
    claimed_at TIMESTAMPTZ,heartbeat_at TIMESTAMPTZ,worker_id TEXT,worker_instance_id TEXT,lease_id UUID,
    lease_acquired_at TIMESTAMPTZ,lease_expires_at TIMESTAMPTZ,attempt_number INTEGER DEFAULT 0,metadata JSONB,
    progress INTEGER,message TEXT,result_reference TEXT,result_file_id TEXT,error_code TEXT,error_message TEXT,completed_at TIMESTAMPTZ);
   CREATE TABLE public.worker_job_events(job_id UUID,worker_id TEXT,worker_instance_id TEXT,event_type TEXT,
    from_status TEXT,to_status TEXT,lease_id UUID,detail JSONB);
   CREATE TABLE public.worker_idempotency_keys(job_id UUID,idempotency_key TEXT,request_hash TEXT,response_snapshot JSON,PRIMARY KEY(job_id,idempotency_key));
   GRANT USAGE ON SCHEMA public TO anon,authenticated,service_role;
   GRANT SELECT,INSERT,UPDATE,DELETE ON public.worker_job_events,public.worker_idempotency_keys TO service_role;
   GRANT ALL ON public.global_settings,public.remote_render_queue TO PUBLIC,anon,authenticated;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon,authenticated;
   INSERT INTO public.global_settings VALUES('air_motion_pilot','synthetic policy only');
   INSERT INTO public.remote_render_queue(id,job_type,worker_group,status,priority) VALUES
    ('11111111-1111-4111-a111-111111111111','render_video','air-worker','pending',0),
    ('22222222-2222-4222-a222-222222222222','render_air_motion','air-worker','pending',-100),
    ('33333333-3333-4333-a333-333333333333','render_air_motion','air-worker','pending',-100);`)
  await db.exec(fs.readFileSync(path.join(root,'migrations/air_0235_render_queue_serial_claim_and_diagnostics.sql'),'utf8'))
  await db.exec("CREATE FUNCTION public.claim_worker_render_job(text,text,text[],text,integer) RETURNS integer LANGUAGE SQL AS 'SELECT 1'")
  const original=fs.readFileSync(path.join(root,'migrations/air_0227d_worker_central_protocol.sql'),'utf8')
  for(const name of ['renew_worker_render_job_lease','report_worker_render_job_progress','report_worker_render_job_outcome']){
   const sql=original.match(new RegExp('CREATE OR REPLACE FUNCTION public\\.'+name+'\\([\\s\\S]*?\\$\\$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = \'\';'))?.[0]
   assert.ok(sql);await db.exec(sql)
  }
  const probe='44444444-4444-4444-a444-444444444444',probeLease='55555555-5555-4555-a555-555555555555'
  await db.query("INSERT INTO public.remote_render_queue(id,job_type,worker_group,status,worker_status,worker_id,worker_instance_id,lease_id,lease_expires_at) VALUES($1,'render_video','air-worker','rendering','RENDERING','approved','original',$2,NOW()-INTERVAL '1 minute')",[probe,probeLease])
  assert.equal((await db.query("SELECT * FROM public.renew_worker_render_job_lease($1,$2,'foreign',300)",[probe,probeLease])).rows.length,1)
  check('reproduced old renewal returning an unrenewed expired/foreign-instance row')
  const bad=(await db.query("SELECT public.report_worker_render_job_outcome($1,$2,'foreign','foreign',true,'legacy-probe','hash','unverified-reference',NULL,NULL) result",[probe,probeLease])).rows[0].result
  assert.equal(bad.http_status,200);check('reproduced old outcome accepting an expired foreign Worker lease')
  await db.query('DELETE FROM public.worker_job_events WHERE job_id=$1',[probe]);await db.query('DELETE FROM public.worker_idempotency_keys WHERE job_id=$1',[probe]);await db.query('DELETE FROM public.remote_render_queue WHERE id=$1',[probe])
  const signatures=['public.claim_worker_render_job(text,text,text[],text,integer)','public.claim_worker_render_job(text,text,text[],text,integer,integer)','public.renew_worker_render_job_lease(uuid,uuid,text,integer)','public.report_worker_render_job_progress(uuid,uuid,text,text,integer,text)','public.report_worker_render_job_outcome(uuid,uuid,text,text,boolean,text,text,text,text,text)']
  const signature='public.claim_worker_render_job(text,text,text[],text,integer,integer)'
  assert.equal((await db.query('SELECT has_function_privilege($1,$2,$3) ok',['anon',signature,'EXECUTE'])).rows[0].ok,true)
  check('reproduced named-role default EXECUTE grant surviving PUBLIC-only revoke')
  const before=await db.query('SELECT id,job_type,status,priority FROM public.remote_render_queue ORDER BY id')
  const sql=fs.readFileSync(path.join(root,'supabase/migrations',migration),'utf8');await db.exec(sql);await db.exec(sql)
  const leaseMigration=fs.readdirSync(path.join(root,'supabase/migrations')).find(n=>n.endsWith('_harden_render_lease_transitions.sql'));assert.ok(leaseMigration)
  const leaseSql=fs.readFileSync(path.join(root,'supabase/migrations',leaseMigration),'utf8');await db.exec(leaseSql);await db.exec(leaseSql)
  assert.deepEqual((await db.query('SELECT id,job_type,status,priority FROM public.remote_render_queue ORDER BY id')).rows,before.rows)
  check('migration is idempotent and preserves existing AE/Native/settings rows')
  for(const role of ['anon','authenticated']){
   for(const table of ['global_settings','remote_render_queue']){
    for(const query of [`SELECT * FROM public.${table}`,`INSERT INTO public.${table} DEFAULT VALUES`,`UPDATE public.${table} SET ${table==='global_settings'?"value='forged'":"status='completed'"}`,`DELETE FROM public.${table}`]){
     await db.exec('SET ROLE '+role)
     try{await assert.rejects(()=>db.query(query),e=>e.code==='42501')}finally{await db.exec('RESET ROLE')}
    }
    check(role+' cannot read/write '+table)
   }
   for(const signature of signatures)assert.equal((await db.query('SELECT has_function_privilege($1,$2,$3) ok',[role,signature,'EXECUTE'])).rows[0].ok,false)
   await db.exec('SET ROLE '+role)
   try{await assert.rejects(()=>db.query("SELECT * FROM public.claim_worker_render_job('attacker','fake',ARRAY['render_air_motion'],'air-worker',300,999)"),e=>e.code==='42501')}finally{await db.exec('RESET ROLE')}
   check(role+' cannot directly claim via Worker RPC')
  }
  await db.exec('SET ROLE service_role')
  assert.equal((await db.query('SELECT count(*)::int n FROM public.global_settings')).rows[0].n,1)
  await db.query("UPDATE public.global_settings SET value='disabled synthetic policy'")
  const ae=await db.query("SELECT * FROM public.claim_worker_render_job('approved','instance',ARRAY['render_video','render_air_motion'],'air-worker',300,1)")
  assert.equal(ae.rows[0].job_type,'render_video');check('existing AE job wins before lower-priority Native work')
  await db.query("UPDATE public.remote_render_queue SET status='completed' WHERE job_type='render_video'")
  const [first,second]=await Promise.all([
   db.query("SELECT * FROM public.claim_worker_render_job('approved','first',ARRAY['render_air_motion'],'air-worker',300,1)"),
   db.query("SELECT * FROM public.claim_worker_render_job('approved','second',ARRAY['render_air_motion'],'air-worker',300,1)")])
  assert.equal(first.rows.length+second.rows.length,1)
  assert.equal((await db.query("SELECT count(*)::int n FROM public.remote_render_queue WHERE job_type='render_air_motion' AND status='rendering'")).rows[0].n,1)
  check('existing Native max-one SQL gate denies a second claim')
  const active=first.rows[0]||second.rows[0],wrong='66666666-6666-4666-a666-666666666666'
  const renew=instance=>db.query('SELECT * FROM public.renew_worker_render_job_lease($1,$2,$3,300)',[active.id,active.lease_id,instance])
  assert.equal((await renew('foreign')).rows.length,0);assert.equal((await renew(active.worker_instance_id)).rows.length,1)
  await db.query("UPDATE public.remote_render_queue SET lease_expires_at=NOW()-INTERVAL '1 minute' WHERE id=$1",[active.id]);assert.equal((await renew(active.worker_instance_id)).rows.length,0)
  check('renewal returns a row only for the exact active nonexpired instance')
  const progress=(instance,state)=>db.query('SELECT * FROM public.report_worker_render_job_progress($1,$2,$3,$4,10,$5)',[active.id,active.lease_id,instance,state,'synthetic progress'])
  assert.equal((await progress(active.worker_instance_id,'PREPARING')).rows.length,0)
  await db.query("UPDATE public.remote_render_queue SET lease_expires_at=NOW()+INTERVAL '5 minutes' WHERE id=$1",[active.id])
  assert.equal((await progress('foreign','PREPARING')).rows.length,0);assert.equal((await progress(active.worker_instance_id,'UPLOADING')).rows.length,0)
  assert.equal((await progress(active.worker_instance_id,'PREPARING')).rows.length,1);assert.equal((await progress(active.worker_instance_id,'RENDERING')).rows.length,1)
  check('real progress RPC preserves ownership, expiry and transition guards')
  const outcome=async(worker,instance,key,hash,lease=active.lease_id)=>(await db.query('SELECT public.report_worker_render_job_outcome($1,$2,$3,$4,true,$5,$6,$7,NULL,NULL) result',[active.id,lease,instance,worker,key,hash,'synthetic-verified-reference'])).rows[0].result
  for(const args of [['foreign',active.worker_instance_id,'x','h'],['approved','foreign','x','h'],['approved',active.worker_instance_id,'x','h',wrong]])assert.equal((await outcome(...args)).http_status,409)
  await db.query("UPDATE public.remote_render_queue SET lease_expires_at=NOW()-INTERVAL '1 minute' WHERE id=$1",[active.id]);assert.equal((await outcome('approved',active.worker_instance_id,'x','h')).http_status,409)
  check('real outcome RPC rejects foreign Worker/instance/lease and expired completion')
  await db.query("UPDATE public.remote_render_queue SET lease_expires_at=NOW()+INTERVAL '5 minutes' WHERE id=$1",[active.id])
  const complete=await Promise.all([outcome('approved',active.worker_instance_id,'same','hash'),outcome('approved',active.worker_instance_id,'same','hash')]);assert.ok(complete.every(v=>v.http_status===200))
  assert.equal((await db.query("SELECT count(*)::int n FROM public.worker_job_events WHERE job_id=$1 AND event_type='complete'",[active.id])).rows[0].n,1)
  assert.equal((await db.query('SELECT count(*)::int n FROM public.worker_idempotency_keys WHERE job_id=$1',[active.id])).rows[0].n,1)
  assert.equal((await outcome('approved',active.worker_instance_id,'same','changed')).http_status,409);assert.equal((await outcome('foreign',active.worker_instance_id,'same','hash')).http_status,409)
  check('serialized duplicate completion replays once; changed hashes and foreign replay conflict')
  await db.query("UPDATE public.remote_render_queue SET status='canceled' WHERE id=$1",[active.id]);assert.equal((await renew(active.worker_instance_id)).rows.length,0)
  assert.equal((await progress(active.worker_instance_id,'RENDERING')).rows.length,0);assert.equal((await outcome('approved',active.worker_instance_id,'late','hash')).http_status,409)
  check('canceled rows cannot renew, report progress or register a late new completion')
  await db.exec('RESET ROLE')
  const policy={contract:'air_motion_pilot/v1',enabled:true,accounts:[{user_id:'11111111-1111-4111-a111-111111111111',project_ids:['22222222-2222-4222-a222-222222222222']}],worker_ids:['approved']}
  await db.query("UPDATE public.global_settings SET value=$1 WHERE key='air_motion_pilot'",[JSON.stringify(policy)])
  const beforeRollback=(await db.query('SELECT * FROM public.remote_render_queue ORDER BY id')).rows
  const rollback=fs.readFileSync(path.join(root,'supabase/diagnostics/motion_pilot_safe_rollback.sql'),'utf8')
  await db.exec(rollback);await db.exec(rollback)
  assert.deepEqual(JSON.parse((await db.query("SELECT value FROM public.global_settings WHERE key='air_motion_pilot'")).rows[0].value),{...policy,enabled:false})
  assert.deepEqual((await db.query('SELECT * FROM public.remote_render_queue ORDER BY id')).rows,beforeRollback)
  for(const role of ['anon','authenticated']){
   assert.equal((await db.query("SELECT has_table_privilege($1,'public.global_settings','UPDATE') ok",[role])).rows[0].ok,false)
   for(const signature of signatures)assert.equal((await db.query('SELECT has_function_privilege($1,$2,$3) ok',[role,signature,'EXECUTE'])).rows[0].ok,false)
  }
  check('safe rollback is idempotent, preserves scope/jobs and does not reopen browser privileges')
  await db.query("UPDATE public.global_settings SET value='invalid policy JSON' WHERE key='air_motion_pilot'")
  try{await assert.rejects(()=>db.exec(rollback),e=>e.code==='22P02')}finally{await db.exec('ROLLBACK')}
  assert.equal((await db.query("SELECT value FROM public.global_settings WHERE key='air_motion_pilot'")).rows[0].value,'invalid policy JSON')
  check('malformed policy rollback fails closed without inventing an enabled cohort')
  fs.writeFileSync(path.join(out,'result.json'),JSON.stringify({passed:true,checks,migrations:[migration,leaseMigration],scope:'Real local PostgreSQL/WASM SQL and roles; single-connection serialized execution; not live Supabase/RLS/IAM or multi-backend load testing',operating_database_used:false},null,2))
  process.stdout.write(JSON.stringify({passed:true,checks:checks.length})+'\n')
 }finally{await db.close()}
})().catch(e=>{fs.writeFileSync(path.join(out,'failure.json'),JSON.stringify({error:String(e),code:e.code},null,2));process.stderr.write(String(e)+'\n');process.exitCode=1})
