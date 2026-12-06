const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{NextRequest}=require('next/server'),load=require('./load-ts-module.cjs'),{centralFixture}=require('./std-air-motion-central-support.cjs')
const policy=load('lib/airMotionPilot.ts');process.env.AIR_MOTION_CENTRAL_ENABLED='1'
let kit
test.before(async()=>{const root=path.join(process.env.AIR_MOTION_BRIDGE_TEST_OUTPUT||os.tmpdir(),'pilot-'+process.pid);fs.mkdirSync(root,{recursive:true});kit=await centralFixture(root)})
const setting=()=>kit.db.state.global_settings[0]
const request=(action,extra={})=>kit.native.POST(new Request('http://127.0.0.1/api/std/projects/'+kit.fixture.project.id+'/air-motion',{method:'POST',headers:{Authorization:'Bearer bridge-owner-test','Content-Type':'application/json',Cookie:'air_motion_pilot_session='+kit.pilotProof,...extra.headers},body:JSON.stringify({action,scene:8,...extra.body})}),{params:{projectId:kit.fixture.project.id}})
test('pilot configuration has no wildcard, duplicate, automatic administrator or multi-account grant',()=>{
 assert.equal(policy.MOTION_PILOT_EMAIL,'ejsh0519@naver.com');assert.deepEqual(policy.parseMotionPilot(JSON.stringify(kit.pilot)),kit.pilot)
 for(const change of [{enabled:'true'},{accounts:[...kit.pilot.accounts,...kit.pilot.accounts]},{accounts:[{...kit.pilot.accounts[0],project_ids:['*']}]},{worker_ids:['*']},{worker_ids:['bridge-worker','bridge-worker']},{enabled:true,worker_ids:[]},{unexpected:true}])assert.throws(()=>policy.parseMotionPilot(JSON.stringify({...kit.pilot,...change})))
})
test('missing, malformed, disabled and failed settings lookup deny rather than enable',async()=>{
 const original=setting().value,from=kit.db.from
 try{for(const v of ['',JSON.stringify({...kit.pilot,enabled:false}),'{}']){setting().value=v;assert.equal((await request('prepare')).status,403)}
 setting().value=original;kit.db.from=function(table){if(table==='global_settings')return {select(){return this},eq(){return this},maybeSingle:async()=>({error:{message:'offline'}})};return from.call(this,table)}
 assert.equal((await request('render')).status,403);assert.equal(kit.db.state.remote_render_queue.length,0)
 }finally{setting().value=original;kit.db.from=from}
})
test('ordinary members and other administrators cannot prepare, queue, read, apply or cancel',async()=>{
 try{for(const admin of [false,true]){kit.setRequester({email:'another@example.test',user:{id:'c1111111-1111-4111-a111-111111111111'},profile:{is_admin:admin,is_superadmin:admin}})
 for(const action of ['options','prepare','render','retry','status','result','apply','cancel'])assert.equal((await request(action)).status,403,action)
 }assert.equal(kit.db.state.remote_render_queue.length,0)
 }finally{kit.setRequester({email:kit.owner.email,user:{id:kit.owner.id},profile:kit.owner})}
})
test('matching email cannot substitute another authenticated user ID or impersonation header',async()=>{
 try{kit.setRequester({email:kit.owner.email,user:{id:'c1111111-1111-4111-a111-111111111111'}});assert.equal((await request('render')).status,403)}finally{kit.setRequester({email:kit.owner.email,user:{id:kit.owner.id},profile:kit.owner})}
 assert.equal((await request('render',{headers:{'x-impersonate-email':kit.owner.email}})).status,403)
 assert.equal((await request('render',{body:{email:kit.owner.email,air_motion_pilot:kit.pilot}})).status,400)
})
test('approved account requires an explicitly scoped project and current owner/profile',async()=>{
 const value=setting().value,email=kit.db.state.std_projects[0].employee_email
 try{setting().value=JSON.stringify({...kit.pilot,accounts:[{...kit.pilot.accounts[0],project_ids:['d1111111-1111-4111-a111-111111111111']}]});assert.equal((await request('prepare')).status,403)
 setting().value=value;kit.db.state.std_projects[0].employee_email='another@example.test';assert.equal((await request('prepare')).status,404)
 kit.db.state.std_projects[0].employee_email=email;kit.db.state.profiles[0].is_approved=false;assert.equal((await request('render')).status,403)
 }finally{setting().value=value;kit.db.state.std_projects[0].employee_email=email;kit.db.state.profiles[0].is_approved=true}
})
test('approved options and render reuse existing Plan, scoped project assets and one queue',async()=>{
 let r=await request('options');assert.equal(r.status,200);assert.equal((await r.json()).enabled,true)
 for(let i=0;i<2;i++){r=await request('render');assert.equal(r.status,200,JSON.stringify(await r.json()))}
 assert.equal(kit.db.state.remote_render_queue.length,1)
 const row=kit.db.state.remote_render_queue[0],expected={contract:'air_motion_pilot/v1',user_id:kit.owner.id,project_id:kit.fixture.project.id}
 assert.deepEqual(row.metadata.air_motion_pilot,expected)
 assert.deepEqual(kit.db.state.std_project_assets.find(a=>a.metadata?.kind==='air_motion_scene_job').metadata.air_motion_pilot,expected)
 assert.equal(row.metadata.air_motion.contract,'air_motion_job/v1');assert.equal(row.metadata.air_motion_expected.frame_count,203)
 assert.ok(row.metadata.air_motion.bundle.storage_path.startsWith('std-projects/'+kit.fixture.project.id+'/'))
})
const claim=()=>kit.claims.POST(new NextRequest('http://127.0.0.1/claim',{method:'POST',headers:{Authorization:'Bearer '+kit.raw},body:JSON.stringify({worker_instance_id:'pilot-instance',capabilities:{air_motion:kit.capability},requested_job_types:['render_air_motion']})}))
test('unapproved Worker cannot claim Native even with valid token and self-reported capability',async()=>{
 const original=setting().value;try{setting().value=JSON.stringify({...kit.pilot,worker_ids:['different-worker']});assert.equal((await claim()).status,200);assert.equal((await(await claim()).json()).job,null);assert.equal(kit.db.state.remote_render_queue[0].status,'pending');assert.equal(kit.rpcCalls.length,0)}finally{setting().value=original}
})
test('pilot claim retains server approval scope and the 0.0.8.8 payload contract',async()=>{
 const r=await claim(),body=await r.json();assert.equal(r.status,200);assert.equal(body.job_type,'render_air_motion');assert.equal(body.payload.metadata.air_motion.contract,'air_motion_job/v1');assert.equal(body.payload.metadata.air_motion.bundle.storage_bucket,'content-assets');assert.ok(body.lease_id)
})
test('revocation blocks leased transfers, progress, renew and outcome before RPC/storage writes',async()=>{
 const row=kit.db.state.remote_render_queue[0],original=setting().value,calls=kit.rpcCalls.length,objects=kit.objects.size
 try{setting().value=JSON.stringify({...kit.pilot,enabled:false})
 for(const action of ['renew','progress','motion-transfer']){const route=kit.evaluate(`app/api/worker-central/jobs/[jobId]/${action}/route.ts`),r=await route.POST(new NextRequest('http://127.0.0.1/'+action,{method:'POST',headers:{Authorization:'Bearer '+kit.raw},body:JSON.stringify({action:'download',lease_id:row.lease_id,worker_instance_id:'pilot-instance',worker_status:'RENDERING',progress:20})}),{params:{jobId:row.id}});assert.equal(r.status,action==='motion-transfer'?400:409)}
 const transfer=kit.evaluate('app/api/worker-central/jobs/[jobId]/motion-transfer/route.ts');assert.equal((await transfer.POST(new NextRequest('http://127.0.0.1/transfer',{method:'POST',headers:{Authorization:'Bearer '+kit.raw},body:JSON.stringify({action:'download',lease_id:row.lease_id,worker_instance_id:'pilot-instance'})}),{params:{jobId:row.id}})).status,409)
 const r=await kit.auth.reportJobOutcome(new NextRequest('http://127.0.0.1/fail',{method:'POST',headers:{Authorization:'Bearer '+kit.raw,'Idempotency-Key':'revoked'},body:JSON.stringify({lease_id:row.lease_id,worker_instance_id:'pilot-instance',output_ref:'forged',result_payload:{contract:'air_motion_output/v1'}})}),row.id,true);assert.equal(r.status,409);assert.equal(kit.rpcCalls.length,calls);assert.equal(kit.objects.size,objects)
 }finally{setting().value=original}
})
test('turning the environment master flag off cannot bypass Native lease guards',async()=>{
 const row=kit.db.state.remote_render_queue[0],before=process.env.AIR_MOTION_CENTRAL_ENABLED,calls=kit.rpcCalls.length
 try{delete process.env.AIR_MOTION_CENTRAL_ENABLED;for(const action of ['renew','progress']){const route=kit.evaluate(`app/api/worker-central/jobs/[jobId]/${action}/route.ts`);const r=await route.POST(new NextRequest('http://127.0.0.1/'+action,{method:'POST',headers:{Authorization:'Bearer '+kit.raw},body:JSON.stringify({lease_id:row.lease_id,worker_instance_id:'pilot-instance',worker_status:'RENDERING',progress:20})}),{params:{jobId:row.id}});assert.equal(r.status,409)}assert.equal(kit.rpcCalls.length,calls)}finally{process.env.AIR_MOTION_CENTRAL_ENABLED=before}
})
test('tampered queue approval, user ID, email and project bindings cannot sign assets',async()=>{
 const row=kit.db.state.remote_render_queue[0],copy=structuredClone(row),central=kit.evaluate('lib/stdAirMotionCentral.ts'),signs=kit.signs.size
 for(const mutate of [r=>delete r.metadata.air_motion_pilot,r=>r.metadata.air_motion_pilot.user_id='c1111111-1111-4111-a111-111111111111',r=>r.email='another@example.test',r=>r.metadata.std_web_project_id='another']){const modified=structuredClone(copy);mutate(modified);await assert.rejects(()=>central.centralMotionTransfer(kit.db,modified,'download'));assert.equal(kit.signs.size,signs)}
})
test('policy read failures and disabled pilot preserve the existing AE claim path',async()=>{
 const original=setting().value,from=kit.db.from,token=kit.db.state.worker_tokens[0],before=kit.rpcCalls.length
 try{
  for(const failure of ['disabled','error','throw']){
   setting().value=JSON.stringify({...kit.pilot,enabled:false})
   if(failure!=='disabled')kit.db.from=function(table){if(table==='global_settings'){if(failure==='throw')throw Error('Policy transport unavailable');return {select(){return this},eq(){return this},maybeSingle:async()=>({error:{message:'offline'}})}}return from.call(this,table)}
   const r=await kit.claims.POST(new NextRequest('http://127.0.0.1/claim',{method:'POST',headers:{Authorization:'Bearer '+kit.raw},body:JSON.stringify({worker_instance_id:'ae-instance',capabilities:{air_motion:kit.capability},requested_job_types:['render_video','render_air_motion']})}));assert.equal(r.status,200)
   assert.deepEqual(kit.rpcCalls.at(-1).args.p_allowed_job_types,['render_video']);kit.db.from=from
  }
  assert.equal(kit.rpcCalls.length,before+3);assert.ok(token.allowed_job_types.includes('render_video'))
 }finally{setting().value=original;kit.db.from=from}
})
test('existing administrator settings endpoint authenticates and validates the entire pilot policy before writes',async()=>{
 const ts=require('typescript'),source=fs.readFileSync('app/api/admin/settings/global/route.ts','utf8'),js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
 let approved=false,writes=0,cacheClears=0
 const exports={},imports=id=>id==='../../_auth'?{requireSuperAdmin:async()=>approved?{}:new Response('',{status:403}),isAuthResponse:x=>x instanceof Response}:id==='@supabase/supabase-js'?{createClient:()=>({from:()=>({upsert:async row=>{writes++;assert.equal(row.key,'air_motion_pilot');return {}}})})}:id==='@/lib/airMotionPilot'?policy:id==='@/lib/server-cache'?{deleteServerCache:async()=>{cacheClears++}}:require(id)
 new Function('exports','require',js)(exports,imports)
 const request=value=>new Request('http://127.0.0.1/admin/settings',{method:'POST',body:JSON.stringify({air_motion_pilot:value})})
 assert.equal((await exports.POST(request(JSON.stringify(kit.pilot)))).status,403);assert.equal(writes,0)
 approved=true;assert.equal((await exports.POST(request(JSON.stringify({...kit.pilot,accounts:[]})))).status,400);assert.equal(writes,0)
 assert.equal((await exports.POST(request(JSON.stringify({...kit.pilot,enabled:false})))).status,200);assert.equal(writes,1);assert.equal(cacheClears,1)
})
test('legacy loopback Native leases still work without the central storage transport',async()=>{
 const row=kit.db.state.remote_render_queue[0],token=kit.db.state.worker_tokens[0],metadata=structuredClone(row.metadata),capabilities=token.capabilities,env={...process.env}
 try{
  delete process.env.AIR_MOTION_CENTRAL_ENABLED;process.env.AIR_MOTION_ISOLATED_TEST='1';process.env.NODE_ENV='test'
  row.metadata.air_motion.bundle={local_path:'owned-local-input.zip'};token.capabilities={air_motion:load('lib/airMotionWorker.ts').airMotionCapability()}
  for(const action of ['renew','progress']){const route=kit.evaluate(`app/api/worker-central/jobs/[jobId]/${action}/route.ts`),r=await route.POST(new NextRequest('http://127.0.0.1/'+action,{method:'POST',headers:{Authorization:'Bearer '+kit.raw},body:JSON.stringify({lease_id:row.lease_id,worker_instance_id:'pilot-instance',worker_status:'RENDERING',progress:20})}),{params:{jobId:row.id}});assert.equal(r.status,200)}
 }finally{row.metadata=metadata;token.capabilities=capabilities;for(const k of ['AIR_MOTION_CENTRAL_ENABLED','AIR_MOTION_ISOLATED_TEST','NODE_ENV'])if(env[k]===undefined)delete process.env[k];else process.env[k]=env[k]}
})
