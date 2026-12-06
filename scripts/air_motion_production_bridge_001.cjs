/* Real STD API -> existing central route/RPC contracts -> real Worker -> real MP4.
 * Auth identity/DB/storage are owned local adapters; no STD server or live cloud. */
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),{spawn}=require('node:child_process'),{once}=require('node:events')
const ROOT=path.resolve(__dirname,'..');process.chdir(path.join(ROOT,'auth-web'))
const {centralFixture}=require('../auth-web/tests/std-air-motion-central-support.cjs'),load=require('../auth-web/tests/load-ts-module.cjs'),{NextRequest}=require('../auth-web/node_modules/next/server')
const OUT=path.resolve(process.argv[2]),mode=process.argv[3]||'nvenc'
const INSTALL=process.env.AIR_MOTION_BRIDGE_INSTALL
const DISABLE_CANCEL=process.env.AIR_MOTION_BRIDGE_DISABLE_CANCEL==='1'
const RECOVER=!!INSTALL&&process.env.AIR_MOTION_BRIDGE_RECOVERY==='1',OUTBOX_RESTART=!!INSTALL&&process.env.AIR_MOTION_BRIDGE_OUTBOX_RESTART==='1'
if(!path.isAbsolute(process.argv[2])||!['nvenc','cpu','cancel'].includes(mode)||fs.existsSync(OUT))throw Error('Fresh absolute owned output directory and known mode required')
fs.mkdirSync(OUT,{recursive:true});process.env.AIR_MOTION_CENTRAL_ENABLED='1';process.env.NODE_ENV='production'
const save=(name,v)=>fs.writeFileSync(path.join(OUT,name),JSON.stringify(v,null,2))
;(async()=>{
 const kit=await centralFixture(OUT,INSTALL?'isolatedTest':undefined,INSTALL?'base64url':'hex'),traffic=[],errors=[];let server,storageServer,child,installed,canceled=false,drop=mode!=='cancel'
 if(INSTALL)kit.db.state.worker_tokens[0].allowed_job_types=['render_air_motion'] // Existing admin-issued scope, restricted to this test's job family.
 try{
  let r=await kit.scene('prepare'),data=await r.json();assert.equal(r.status,200,JSON.stringify(data));save('server-plan.json',data)
  for(let i=0;i<2;i++){r=await kit.scene('render');assert.equal(r.status,200,JSON.stringify(await r.json()))}
  assert.equal(kit.db.state.remote_render_queue.length,1)
  server=http.createServer(async(req,res)=>{try{
   const pathname=new URL(req.url,'http://127.0.0.1').pathname
   if(pathname==='/'&&req.method==='GET'){res.writeHead(200,{'Content-Type':'text/html'});return res.end('<html><body></body></html>')}
   if(pathname.startsWith('/storage/')){
    const signed=kit.signs.get(pathname.slice(9));if(!signed||signed.method!==req.method){res.writeHead(403);return res.end()}
    if(req.headers.authorization)throw Error('Worker credential leaked to asset transport')
    if(req.method==='GET'){const bytes=kit.objects.get(signed.key);if(!bytes){res.writeHead(404);return res.end()}res.writeHead(200,{'Content-Length':bytes.length,'Content-Type':signed.key.endsWith('.mp4')?'video/mp4':'application/zip','Access-Control-Allow-Origin':'*'});return res.end(bytes)}
    const chunks=[];for await(const b of req)chunks.push(b);if(kit.objects.has(signed.key)){res.writeHead(409);return res.end()};kit.objects.set(signed.key,Buffer.concat(chunks));res.writeHead(200,{'Content-Type':'application/json'});return res.end('{}')
   }
   const body=[];for await(const b of req)body.push(b);const bytes=Buffer.concat(body),url='http://127.0.0.1:'+server.address().port+req.url
   if(pathname.endsWith('/air-motion')&&req.method==='GET'){const response=await kit.native.GET(new Request(url,{headers:req.headers}),{params:{projectId:kit.fixture.project.id}});res.writeHead(response.status,Object.fromEntries(response.headers));return res.end(Buffer.from(await response.arrayBuffer()))}
   const request=new NextRequest(url,{method:'POST',headers:req.headers,body:bytes}),match=pathname.match(/^\/api\/worker-central\/jobs\/([^/]+)\/(progress|renew|complete|fail|motion-transfer)$/)
   let response
   if(pathname==='/api/worker-central/jobs/claim')response=await kit.claims.POST(request)
   else if(pathname==='/api/worker-central/register')response=await kit.evaluate('app/api/worker-central/register/route.ts').POST(request)
   else if(match){const [,jobId,action]=match
    if(action==='complete'||action==='fail')response=await kit.evaluate(`app/api/worker-central/jobs/[jobId]/${action}/route.ts`).POST(request,{params:{jobId}})
    else response=await kit.evaluate(`app/api/worker-central/jobs/[jobId]/${action}/route.ts`).POST(request,{params:{jobId}})
    if(mode==='cancel'&&!DISABLE_CANCEL&&action==='progress'&&!canceled&&JSON.parse(bytes).worker_status==='RENDERING'){canceled=true;assert.equal((await kit.scene('cancel')).status,200)}
    if(action==='complete'&&response.status===200&&drop){if(!OUTBOX_RESTART)drop=false;res.writeHead(503,{'Content-Type':'application/json'});return res.end('{"error":"owned_test_lost_completion_reply"}')}
   }else{res.writeHead(404,{'Content-Type':'application/json'});return res.end('{}')}
   traffic.push({path:pathname,code:response.status});res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()))
  }catch(e){errors.push(String(e));res.writeHead(500,{'Content-Type':'application/json'});res.end('{"error":"owned_test_adapter_failure"}')}})
  server.listen(INSTALL?43029:0,'127.0.0.1');await once(server,'listening');const origin='http://127.0.0.1:'+server.address().port
  storageServer=http.createServer(server.listeners('request')[0]);storageServer.listen(INSTALL?43030:0,'127.0.0.1');await once(storageServer,'listening');const storageOrigin='http://127.0.0.1:'+storageServer.address().port;kit.setOrigin(storageOrigin)
  const home=path.join(OUT,'worker-home'),env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/(TOKEN|SECRET|PASSWORD|API_KEY|SUPABASE|DATABASE_URL|GOOGLE_APPLICATION_CREDENTIALS|CENTRAL_SERVER_URL)/i.test(k)))
  Object.assign(env,{AIRWORKER_HOME:home,AIRWORKER_PROJECT_ROOT:ROOT,AIR_WORKER_SCRATCH_DIR:path.join(home,'scratch'),AIR_WORKER_TEMP_DIR:path.join(home,'temp'),AIR_WORKER_OUTPUT_DIR:path.join(home,'output'),AIR_WORKER_LOG_DIR:path.join(home,'logs'),AIRWORKER_ID:'bridge-worker',AIRWORKER_INSTANCE_ID:'bridge-attempt-'+mode,AIRWORKER_TOKEN:kit.raw,AIRWORKER_CENTRAL_SERVER_URL:origin,AIRWORKER_STORAGE_ORIGIN:storageOrigin,AIR_MOTION_ISOLATED_TEST:'1',AIR_MOTION_CENTRAL_ENABLED:'1',AIR_MOTION_FFPROBE:process.env.AIR_MOTION_FFPROBE||'',AIR_MOTION_BRIDGE_EXPECT:mode,PYTHONUTF8:'1',NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:9',SUPABASE_SERVICE_ROLE_KEY:'local-test-only',NEXT_PUBLIC_SUPABASE_ANON_KEY:'local-test-only',...(mode==='cpu'?{AIR_MOTION_TEST_NVENC_DEVICE:'999'}:{})})
  let attempt
  if(INSTALL){installed=await require('./air_motion_installed_bridge.cjs').start(path.resolve(INSTALL),OUT,kit.raw,origin,storageOrigin,mode,env)
   if(DISABLE_CANCEL){const frames=await installed.afterFrames(kit.db.state.remote_render_queue[0].id);save('revocation-after-frames.json',frames);kit.db.state.global_settings[0].value=JSON.stringify({...kit.pilot,enabled:false});delete process.env.AIR_MOTION_CENTRAL_ENABLED;assert.equal((await kit.scene('cancel')).status,200);canceled=true}
   if(RECOVER){save('remote-crash-failure.json',await installed.failAfterFrame(kit.db.state.remote_render_queue[0].id));assert.equal(kit.db.state.remote_render_queue[0].status,'failed');assert.equal(kit.db.state.remote_render_queue[0].metadata.air_motion_output,undefined);assert.equal((await kit.scene('status','GET')).status,200);const retry=await kit.scene('retry');assert.equal(retry.status,200,JSON.stringify(await retry.json()));assert.equal(kit.db.state.remote_render_queue.length,2)}
   attempt=await installed.wait(kit.db.state.remote_render_queue.at(-1).id,OUTBOX_RESTART?()=>{drop=false}:undefined);save('installed-attempt.json',attempt)}
  else{const log=fs.openSync(path.join(OUT,'worker.log'),'wx');child=spawn('python',['-X','utf8',path.join(ROOT,'scripts/air_motion_production_bridge_001.py')],{cwd:ROOT,env,windowsHide:true,stdio:['ignore',log,log]});const [code]=await once(child,'exit');fs.closeSync(log);assert.equal(code,0,fs.readFileSync(path.join(OUT,'worker.log'),'utf8').slice(-2500));attempt=JSON.parse(fs.readFileSync(path.join(home,'attempt-proof.json')))}
  assert.equal(errors.length,0,errors.join('\n'))
  if(INSTALL){assert.equal(kit.db.state.workers?.length,1);assert.ok(kit.db.state.workers[0].capabilities.air_motion.transports.includes('supabase-scoped/v1'));save('installed-worker-registry.json',{worker_count:1,capabilities:kit.db.state.workers[0].capabilities,approved_token_capabilities_unchanged:JSON.stringify(kit.db.state.worker_tokens[0].capabilities.air_motion)===JSON.stringify(kit.capability)})}
  const row=kit.db.state.remote_render_queue.at(-1)
  if(mode==='cancel'){assert.equal(row.status,'canceled');assert.equal(canceled,true);assert.equal(row.metadata.air_motion_output,undefined);save('verification.json',{mode,passed:true,attempt,traffic,production_db:false,std_authenticated_ui:'NOT_RUN'});console.log('PASS actual central cancellation');return}
  assert.equal(row.status,'completed');assert.equal(kit.completions.size,RECOVER?2:1);if(!INSTALL)assert.equal(attempt.ack_before_flush,'pending');assert.equal(attempt.remote_ack_status,'acked')
  const receipt=row.metadata.air_motion_output;assert.equal(receipt.decode.full_video_decode,true);assert.equal(receipt.frame_count,203);assert.equal(receipt.decode.sync_offset_samples,0);if(mode==='cpu')assert.equal(receipt.encoder,'libx264');else assert.equal(receipt.encoder,'h264_nvenc')
  assert.equal((await kit.scene('status','GET')).status,200);assert.equal((await kit.scene('apply')).status,200)
  const applied=load('lib/stdSceneMedia.ts').resolveSceneMedia(kit.db.state.std_projects[0],kit.db.state.std_project_scenes[0],kit.db.state.std_project_assets);assert.equal(applied.metadata.transport,'central');assert.equal(applied.metadata.isolated_only,false)
  r=await kit.scene('result','GET');assert.equal(r.status,307);const playback=await fetch(r.headers.get('location'),{redirect:'error'}),video=Buffer.from(await playback.arrayBuffer());assert.equal(playback.status,200);assert.equal(kit.sha(video),receipt.mp4_sha256);fs.writeFileSync(path.join(OUT,'scene8-central-native-24fps.mp4'),video)
  const storage=load('lib/stdSceneMedia.ts').storageSourceForAsset(applied);assert.equal(storage.provider,'gcs');assert.equal(kit.sha(kit.gcsObjects.get(storage.gcsPath)),receipt.mp4_sha256)
  let browserPlayback=null
  if(process.env.AIR_MOTION_UAT_INSTALL){const {chromium}=require('../auth-web/node_modules/@playwright/test'),install=process.env.AIR_MOTION_UAT_INSTALL,runtime=JSON.parse(fs.readFileSync(path.join(install,'runtime/motion-runtime.json'))),browser=await chromium.launch({executablePath:path.join(install,runtime.tools.chromium.path),headless:true});try{const context=await browser.newContext();await context.addCookies([{name:'air_motion_pilot_session',value:kit.pilotProof,url:origin,httpOnly:true,sameSite:'Strict'}]);const page=await context.newPage();await page.goto(origin+'/');await page.evaluate(async url=>{const response=await fetch(url,{headers:{Authorization:'Bearer bridge-owner-test'}});if(!response.ok)throw Error('Private video fetch failed');const video=document.createElement('video');video.src=URL.createObjectURL(await response.blob());video.muted=true;video.controls=true;document.body.append(video);await video.play()},origin+`/api/std/projects/${kit.fixture.project.id}/air-motion?action=result&scene=8`);await page.waitForFunction(()=>document.querySelector('video')?.currentTime>.2);browserPlayback=await page.locator('video').evaluate(v=>({width:v.videoWidth,height:v.videoHeight,duration:v.duration,time:v.currentTime,decoded_frames:v.getVideoPlaybackQuality().totalVideoFrames}));assert.equal(browserPlayback.width,1920);assert.equal(browserPlayback.height,1080);await page.screenshot({path:path.join(OUT,'private-result-playback.png')})}finally{await browser.close()}}
  save('verification.json',{mode,passed:true,receipt,attempt,queue_count:kit.db.state.remote_render_queue.length,completion_count:kit.db.state.remote_render_queue.filter(r=>r.status==='completed').length,terminal_outcome_count:kit.completions.size,owner_retry_after_real_worker_crash:RECOVER,explicit_scene_apply:true,production_selector:true,gcs_final_assembly_reference_verified:true,private_cross_origin_playback:browserPlayback,mp4_bytes:video.length,mp4_sha256:kit.sha(video),traffic,production_db:false,postgres_rpc:'owned in-memory adapter conforming to existing RPC contract; real PostgreSQL NOT_RUN',storage:'owned signed-object adapter; real Supabase Storage NOT_RUN',std_authenticated_ui:'BLOCKED/NOT_RUN',user_quality_approved:false})
  console.log('PASS actual central API/Worker MP4 '+mode)
 }finally{if(installed)await installed.stop();if(child&&child.exitCode===null)child.kill();for(const s of [storageServer,server])if(s){s.closeAllConnections();await new Promise(resolve=>s.close(resolve))}}
})().catch(e=>{save('failed.json',{error:String(e),stack:e.stack});console.error(e);process.exitCode=1})
