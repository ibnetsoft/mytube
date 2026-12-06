const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),ts=require('typescript'),{NextRequest}=require('next/server'),load=require('./load-ts-module.cjs'),{centralFixture}=require('./std-air-motion-central-support.cjs')
const policy=load('lib/airMotionPilot.ts'),session=load('lib/airMotionPilotSession.ts')
const id='b1111111-1111-4111-a111-111111111111',other='c1111111-1111-4111-a111-111111111111',email='ejsh0519@naver.com',primary='synthetic-primary-only',secret='synthetic-pilot-signing-key-at-least-32-bytes'
test('Native proof binds immutable ID, primary session, email, expiry and strong server secret',()=>{
 const old=process.env.DESKTOP_SESSION_SECRET;process.env.DESKTOP_SESSION_SECRET=secret
 try{
  const now=Date.now(),proof=session.issueMotionPilotSession(id,email,primary,now)
  assert.deepEqual(session.verifyMotionPilotSession(proof,primary,now),{id,email})
  for(const candidate of [proof+'x',proof.replace(/.$/,'!'),'malformed',''])assert.equal(session.verifyMotionPilotSession(candidate,primary,now),null)
  assert.equal(session.verifyMotionPilotSession(proof,'another-primary',now),null);assert.equal(session.verifyMotionPilotSession(proof,primary,now+8*3600*1000),null);assert.equal(session.verifyMotionPilotSession(proof,primary,now-61000),null)
  assert.equal(session.issueMotionPilotSession(id,'other@example.test',primary),null);assert.equal(session.issueMotionPilotSession('invalid',email,primary),null)
  process.env.DESKTOP_SESSION_SECRET='short';assert.equal(session.issueMotionPilotSession(id,email,primary),null);assert.equal(session.verifyMotionPilotSession(proof,primary),null)
 }finally{if(old===undefined)delete process.env.DESKTOP_SESSION_SECRET;else process.env.DESKTOP_SESSION_SECRET=old}
})
test('verified GoTrue immutable ID cannot be replaced with a matching-email profile ID',async()=>{
 let user={id:other,email};const source=fs.readFileSync('lib/airMotionPilotSession.ts','utf8'),out={},js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
 new Function('exports','require',js)(out,n=>n==='@supabase/supabase-js'?{createClient:()=>({auth:{getUser:async()=>({data:{user},error:null})}})}:n==='./airMotionPilot'?policy:require(n))
 const req=new Request('https://example.test/',{headers:{Authorization:'Bearer synthetic'}})
 await assert.rejects(()=>out.requireMotionPilotSession(req,{user:{id},email}),/사용자 ID/)
 user={id,email};assert.deepEqual(await out.requireMotionPilotSession(req,{user:{id},email}),{id,email})
 user=null;await assert.rejects(()=>out.requireMotionPilotSession(req,{user:{id},email}))
})
test('existing login issues a private UID proof only after matching PIN and the same profile ID',async()=>{
 const old=process.env.DESKTOP_SESSION_SECRET;process.env.DESKTOP_SESSION_SECRET=secret
 let pinId=id,snapshotId=id,loginEmail=email
 const response={},source=fs.readFileSync('app/api/desktop-login/route.ts','utf8'),js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
 const db={from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:{id:pinId,pin_code:'test-pin'}})})}
 new Function('exports','require',js)(response,n=>n==='@/lib/supabaseAdmin'?{supabaseAdmin:db}:n==='@/lib/desktopSession'?{signDesktopSessionToken:()=>primary,fetchDesktopProfileSnapshot:async()=>({isApproved:true,profile:{id:snapshotId}})}:n==='@/lib/airMotionPilotSession'?session:n==='@/lib/walletStage1'?{ensureStage1WalletForUser:async()=>null,publicStage1Wallet:()=>null}:require(n))
 const req=pin=>new Request('https://example.test/api/desktop-login',{method:'POST',body:JSON.stringify({email:loginEmail,password:pin})})
 try{
  let r=await response.POST(req('wrong'));assert.equal(r.status,401);assert.equal(r.headers.get('set-cookie'),null)
  r=await response.POST(req('test-pin'));assert.equal(r.status,200);const cookie=r.headers.get('set-cookie');assert.match(cookie,/HttpOnly/);assert.match(cookie,/Secure/);assert.match(cookie,/SameSite=strict/i);assert.equal((await r.json()).session_token,primary)
  snapshotId=other;r=await response.POST(req('test-pin'));assert.equal(r.headers.get('set-cookie'),null)
  snapshotId=id;loginEmail='other@example.test';r=await response.POST(req('test-pin'));assert.equal(r.status,200);assert.equal(r.headers.get('set-cookie'),null)
 }finally{if(old===undefined)delete process.env.DESKTOP_SESSION_SECRET;else process.env.DESKTOP_SESSION_SECRET=old}
})
test('initial pilot refuses 60 seconds plus one frame without trimming approved media',()=>{policy.assertMotionPilotFrames(1440);for(const n of [1441,0,-1,NaN,Infinity,1.5])assert.throws(()=>policy.assertMotionPilotFrames(n),/60초/)})
let kit
test.before(async()=>{process.env.AIR_MOTION_CENTRAL_ENABLED='1';const root=path.join(process.env.AIR_MOTION_BRIDGE_TEST_OUTPUT||os.tmpdir(),'release-'+process.pid);fs.mkdirSync(root,{recursive:true});kit=await centralFixture(root)})
test('direct Native API rejects an email-only legacy session even if its profile looks approved',async()=>{
 const req=new Request(`http://127.0.0.1/api/std/projects/${kit.fixture.project.id}/air-motion`,{method:'POST',headers:{Authorization:'Bearer bridge-owner-test'},body:JSON.stringify({action:'render',scene:8})})
 assert.equal((await kit.native.POST(req,{params:{projectId:kit.fixture.project.id}})).status,401);assert.equal(kit.db.state.remote_render_queue.length,0)
})
test('pilot duration check occurs before any queue submission and hostile queued duration cannot claim assets',async()=>{
 assert.equal((await kit.scene('render')).status,200);const row=kit.db.state.remote_render_queue[0],saved=row.metadata.air_motion_expected.frame_count;row.metadata.air_motion_expected.frame_count=1441
 try{const before=kit.signs.size;await assert.rejects(()=>kit.evaluate('lib/stdAirMotionCentral.ts').centralMotionTransfer(kit.db,row,'download'),/60초/);assert.equal(kit.signs.size,before)}finally{row.metadata.air_motion_expected.frame_count=saved}
 assert.equal(row.priority,-100)
})
test('Native claim forces existing atomic RPC concurrency to one and yields to waiting AE jobs',async()=>{
 const request=()=>new NextRequest('http://127.0.0.1/claim',{method:'POST',headers:{Authorization:'Bearer '+kit.raw},body:JSON.stringify({worker_instance_id:'release-instance',requested_job_types:['render_air_motion'],capabilities:{air_motion:kit.capability},p_max_concurrent_jobs:999})})
 const ae={id:'legacy-ae',job_type:'render_video',status:'pending',worker_group:'air-worker'};kit.db.state.remote_render_queue.push(ae)
 let r=await kit.claims.POST(request());assert.equal((await r.json()).job,null);assert.equal(kit.rpcCalls.length,0)
 kit.db.state.remote_render_queue.pop();r=await kit.claims.POST(request());assert.equal(r.status,200);assert.ok((await r.json()).job_id);assert.equal(kit.rpcCalls.at(-1).args.p_max_concurrent_jobs,1)
 const again=await kit.claims.POST(request());assert.equal((await again.json()).job,null)
})
test('disabled pilot denies new output but allows exact-owned cancellation without reactivation',async()=>{
 const row=kit.db.state.remote_render_queue[0],old=kit.db.state.global_settings[0].value,flag=process.env.AIR_MOTION_CENTRAL_ENABLED
 try{kit.db.state.global_settings[0].value=JSON.stringify({...kit.pilot,enabled:false});delete process.env.AIR_MOTION_CENTRAL_ENABLED
  assert.equal((await kit.scene('render')).status,409)
  let r=await kit.scene('cancel');assert.equal(r.status,200,JSON.stringify(await r.clone().json()));assert.equal(row.status,'canceled');assert.equal(kit.db.state.std_project_assets.filter(a=>a.metadata?.kind==='air_motion_scene_video').length,0)
 }finally{kit.db.state.global_settings[0].value=old;process.env.AIR_MOTION_CENTRAL_ENABLED=flag}
})
test('disabled pilot can acknowledge a claimed failure while refusing completion and unsigned scope',async()=>{
 const row=kit.db.state.remote_render_queue[0],old=kit.db.state.global_settings[0].value;row.status='rendering'
 try{kit.db.state.global_settings[0].value=JSON.stringify({...kit.pilot,enabled:false})
  const req=new NextRequest('http://127.0.0.1/fail',{method:'POST',headers:{Authorization:'Bearer '+kit.raw,'Idempotency-Key':'disabled-failure'},body:JSON.stringify({lease_id:row.lease_id,worker_instance_id:'release-instance',error_code:'CANCELLED'})})
  const r=await kit.auth.reportJobOutcome(req,row.id,false);assert.equal(r.status,200);assert.equal(row.status,'failed');assert.equal(row.metadata.air_motion_output,undefined)
 }finally{kit.db.state.global_settings[0].value=old}
})
