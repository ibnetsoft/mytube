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
    lease_acquired_at TIMESTAMPTZ,lease_expires_at TIMESTAMPTZ,attempt_number INTEGER DEFAULT 0,metadata JSONB);
   CREATE TABLE public.worker_job_events(job_id UUID,worker_id TEXT,worker_instance_id TEXT,event_type TEXT,
    from_status TEXT,to_status TEXT,lease_id UUID,detail JSONB);
   GRANT USAGE ON SCHEMA public TO anon,authenticated,service_role;
   GRANT ALL ON public.global_settings,public.remote_render_queue TO PUBLIC,anon,authenticated;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon,authenticated;
   INSERT INTO public.global_settings VALUES('air_motion_pilot','synthetic policy only');
   INSERT INTO public.remote_render_queue(id,job_type,worker_group,status,priority) VALUES
    ('11111111-1111-4111-a111-111111111111','render_video','air-worker','pending',0),
    ('22222222-2222-4222-a222-222222222222','render_air_motion','air-worker','pending',-100),
    ('33333333-3333-4333-a333-333333333333','render_air_motion','air-worker','pending',-100);`)
  await db.exec(fs.readFileSync(path.join(root,'migrations/air_0235_render_queue_serial_claim_and_diagnostics.sql'),'utf8'))
  await db.exec(`CREATE FUNCTION public.claim_worker_render_job(text,text,text[],text,integer) RETURNS integer LANGUAGE SQL AS 'SELECT 1';
   CREATE FUNCTION public.renew_worker_render_job_lease(uuid,uuid,text,integer) RETURNS integer LANGUAGE SQL AS 'SELECT 1';
   CREATE FUNCTION public.report_worker_render_job_progress(uuid,uuid,text,text,integer,text) RETURNS integer LANGUAGE SQL AS 'SELECT 1';
   CREATE FUNCTION public.report_worker_render_job_outcome(uuid,uuid,text,text,boolean,text,text,text,text,text) RETURNS integer LANGUAGE SQL AS 'SELECT 1';`.replaceAll('\n+','\n'))
  const signatures=['public.claim_worker_render_job(text,text,text[],text,integer)','public.claim_worker_render_job(text,text,text[],text,integer,integer)','public.renew_worker_render_job_lease(uuid,uuid,text,integer)','public.report_worker_render_job_progress(uuid,uuid,text,text,integer,text)','public.report_worker_render_job_outcome(uuid,uuid,text,text,boolean,text,text,text,text,text)']
  const signature='public.claim_worker_render_job(text,text,text[],text,integer,integer)'
  assert.equal((await db.query('SELECT has_function_privilege($1,$2,$3) ok',['anon',signature,'EXECUTE'])).rows[0].ok,true)
  check('reproduced named-role default EXECUTE grant surviving PUBLIC-only revoke')
  const before=await db.query('SELECT id,job_type,status,priority FROM public.remote_render_queue ORDER BY id')
  const sql=fs.readFileSync(path.join(root,'supabase/migrations',migration),'utf8');await db.exec(sql);await db.exec(sql)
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
  await db.exec('RESET ROLE')
  fs.writeFileSync(path.join(out,'result.json'),JSON.stringify({passed:true,checks,migration,scope:'Real local PostgreSQL/WASM SQL and roles; single-connection serialized execution; not live Supabase/RLS/IAM or multi-backend load testing',operating_database_used:false},null,2))
  process.stdout.write(JSON.stringify({passed:true,checks:checks.length})+'\n')
 }finally{await db.close()}
})().catch(e=>{fs.writeFileSync(path.join(out,'failure.json'),JSON.stringify({error:String(e),code:e.code},null,2));process.stderr.write(String(e)+'\n');process.exitCode=1})
