const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript')
function load(file,dependencies,globals={}){
 const out={},source=fs.readFileSync(path.resolve(__dirname,'..',file),'utf8')
 const code=ts.transpileModule(source,{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText
 new Function('exports','require',...Object.keys(globals),code)(out,id=>{if(!(id in dependencies))throw Error('Unexpected module load: '+id);const value=dependencies[id];if(value instanceof Error)throw value;return value},...Object.values(globals))
 return out
}
function database(tables={},rpc=async()=>({data:null,error:null})){
 const calls=[]
 return{calls,rpc,from(table){const call={table,filters:[]};calls.push(call);const q={}
  for(const method of ['select','eq','in','like','lte','order','limit','abortSignal'])q[method]=(...args)=>{call.filters.push([method,...args]);return q}
  q.update=values=>{call.update=values;return q};q.single=q.maybeSingle=()=>{call.single=true;return q};q.then=(resolve,reject)=>Promise.resolve().then(()=>typeof tables[table]==='function'?tables[table](call):({data:tables[table]??(call.single?null:[]),error:null})).then(resolve,reject)
  return q
 }}
}
const project='00000000-0000-4000-8000-000000000001',mimes={generationMimes:['video']}
function status(db,auth={ok:true,requester:{email:'owner@example.com'}}){return load('lib/stdSceneVideoStatus.ts',{'next/server':{NextResponse:{json:(data,init)=>({data,...init})}},'./stdWeb':{requireStdUser:async()=>auth},'./supabaseAdmin':{supabaseAdmin:db},'./stdSceneVideoMimes':mimes})}
function job(id,n,state='processing',revision='current'){return{id,scene_number:n,created_at:'2026-12-23',metadata:{state,phase:'render',input:{scene_revision:revision,instructions:'Keep current source',duration:5},result:{prompt:'approved'},clip_id:'clip',validation:{passed:false}}}}
test('video status keeps active/result/stale/cancelled semantics and reads only referenced revisions',async()=>{
 const jobs=[job('active',9),job('ready',12,'ready'),job('stale',99,'ready','old'),job('cancel',4,'cancelled','old')]
 const db=database({std_projects:{id:project},std_project_assets:c=>({data:c.filters.some(f=>f[0]==='eq'&&f[1]==='mime_type')?[]:jobs,error:null}),std_project_scenes:jobs.map(j=>({scene_number:j.scene_number,updated_at:'current'}))})
 const r=await status(db).readGenerationRequests({},project)
 assert.equal(r.status,200);assert.equal(r.headers['Cache-Control'],'private, no-store');assert.deepEqual(r.data.jobs.map(j=>j.state),['processing','ready','stale','cancelled']);assert.equal(r.data.jobs[1].clip_id,'clip');assert.equal(r.data.jobs[2].result,null);assert.equal(r.data.jobs[3].result,null)
 assert.deepEqual(db.calls.find(c=>c.table==='std_project_scenes').filters.find(f=>f[0]==='in'),['in','scene_number',[9,12,99,4]])
})
test('empty video status skips scene reads; expired and other-owner sessions never read assets',async()=>{
 let db=database({std_projects:{id:project}});assert.deepEqual((await status(db).readGenerationRequests({},project)).data,{jobs:[],batches:[]});assert(!db.calls.some(c=>c.table==='std_project_scenes'))
 db=database();const response={status:401};assert.equal(await status(db,{ok:false,response}).readGenerationRequests({},project),response);assert.equal(db.calls.length,0)
 assert.equal((await status(db).readGenerationRequests({},project)).status,404);assert(!db.calls.some(c=>c.table==='std_project_assets'));assert(db.calls[0].filters.some(f=>f[0]==='eq'&&f[1]==='employee_email'&&f[2]==='owner@example.com'))
})
test('known batch jobs avoid duplicate reads; missing linked jobs retain existing bounded union',async()=>{
 for(const missing of [false,true]){
  const batch={id:'batch',metadata:{kind:'scene_video_batch',results:[{job_id:'a'},{job_id:missing?'b':'a'}],public:{state:'running'}}}
  const db=database({std_projects:{id:project},std_project_assets:c=>({data:c.filters.some(f=>f[0]==='eq'&&f[1]==='mime_type')?[batch]:c.filters.some(f=>f[0]==='in'&&f[1]==='id')?[job('a',1),job('b',2)]:[job('a',1)],error:null}),std_project_scenes:[{scene_number:1,updated_at:'current'},{scene_number:2,updated_at:'current'}]})
  const r=await status(db).readGenerationRequests({},project);assert.equal(r.data.jobs.length,missing?2:1);assert.equal(db.calls.filter(c=>c.table==='std_project_assets').length,missing?3:2);assert.equal(r.data.batches[0].state,'running')
 }
})
function cron(db,deps={}){return load('lib/stdCronQueues.ts',{'./supabaseAdmin':{supabaseAdmin:db},'./stdCommerceQueue':{admitCommerceVideos:async()=>({admitted:0})},...deps})}
test('empty cron queues keep engines unloaded, existing limits and due schedule bounds',async()=>{
 const db=database(),c=cron(db)
 for(const name of ['runCommerceAutopilot','runDomesticMarkets','runDomesticSync','runCommerceOrders','runDailyFortunes','runSocialPublishing','runChatProduction'])assert.deepEqual((await c[name]()).processed,[])
 assert(db.calls.every(c=>c.filters.some(f=>f[0]==='abortSignal')))
 const due=db.calls.find(c=>c.filters.some(f=>f[0]==='like'&&f[2]==='air_fortune_schedule_v1:%'))
 assert(due.filters.some(f=>f[0]==='lte'&&/^air_fortune_schedule_v1:\d{12}:~$/.test(f[2])));assert(due.filters.some(f=>f[0]==='limit'&&f[1]===3))
})
test('queued cron work reuses exact selected rows and defers downstream watch/queue reads until after processing',async()=>{
 const row={key:'fixture',value:{lease:'preserve'},updated_at:'revision'},db=database({global_settings:[row]}),seen=[]
 const c=cron(db,{'./domesticSyncService':{processDomesticSyncQueue:async s=>{seen.push(s);return{processed:['sync']}}},'./dailyFortuneService':{processDailyFortunes:async(_,s)=>{seen.push(s);return{processed:['fortune']}}},'./socialPublishingEvents':{consumeFinalPublication:async r=>{assert.equal(r,row);seen.push('event')}},'./socialPublishingService':{processSocialPublishingQueue:async(...args)=>{assert.equal(seen.at(-1),'event');assert.equal(args.length,0);return{processed:['social']}}}})
 await c.runDomesticSync();assert.equal(seen[0]['domestic_sync_queue_v1:'][0],row);assert(!('domestic_sync_watch_v1:'in seen[0]))
 await c.runDailyFortunes();assert.equal(seen[1].schedules[0],row);assert.equal(seen[1].queue,undefined);assert.equal(db.calls.length,2)
 await c.runSocialPublishing()
})
test('cron queue failures propagate rather than silently reporting success',async()=>{
 const db=database({global_settings:()=>({data:null,error:{message:'unavailable'}})});await assert.rejects(cron(db).runCommerceOrders(),/대기열 조회 실패/)
})
test('production admission precedes authoritative claim; claimed lease passed intact once',async()=>{
 const calls=[],run={id:'run',lease_token:'held-lease'},db=database({},async(name,args)=>{calls.push(name);assert.deepEqual(args,{p_id:null});return{data:run,error:null}})
 const c=cron(db,{'./stdCommerceQueue':{admitCommerceVideos:async()=>{calls.push('admission');return{admitted:1}}},'./stdAiChatProductionRuns':{processProductionRunBatch:async(id,interactive,held)=>{assert.equal(id,undefined);assert.equal(interactive,false);assert.equal(held,run);calls.push('process');return{processed:['run']}}}})
 assert.deepEqual(await c.runChatProduction(),{processed:['run'],commerce:{admitted:1}});assert.deepEqual(calls,['admission','std_ai_chat_production_claim','process'])
})
test('failed production module import releases only claimed lease and fails for retry',async()=>{
 const calls=[],run={id:'run',lease_token:'exact'},db=database({},async(name,args)=>{calls.push({name,args});return{data:name.endsWith('_claim')?run:null,error:null}})
 await assert.rejects(cron(db,{'./stdAiChatProductionRuns':new Error('module unavailable')}).runChatProduction(),/module unavailable/)
 assert.equal(calls[1].name,'std_ai_chat_production_checkpoint');assert.equal(calls[1].args.p_id,'run');assert.equal(calls[1].args.p_lease,'exact');assert(!('state'in calls[1].args.p_patch))
})
test('empty TTS claim does not load media engine and cancelled jobs retain guard before import',async()=>{
 const deps={'crypto':require('crypto'),'./stdNarrationBatch':{BACKGROUND_NARRATION_BATCH_SIZE:10},'./stdAiChatTtsGuard':{assertChatTtsActive:async()=>{throw Error('cancelled')}}}
 const empty=load('lib/stdTtsJobs.ts',{...deps,'./supabaseAdmin':{supabaseAdmin:database()}})
 assert.deepEqual(await empty.processTtsJobs(),{idle:true})
 const db=database({std_ai_chat_production_runs:{cancel_requested:true},std_tts_jobs:{id:'tts'}},async()=>({data:[{id:'tts',lease_token:'held',production_run_id:'run',owner_email:'owner@example.com',project_id:project,request:{}}],error:null}))
 assert.deepEqual(await load('lib/stdTtsJobs.ts',{...deps,'./supabaseAdmin':{supabaseAdmin:db}}).processTtsJobs(),{cancelled:'tts'})
 const write=db.calls.find(c=>c.update);assert.equal(write.update.status,'cancelled');assert(write.filters.some(f=>f[0]==='eq'&&f[1]==='lease_token'&&f[2]==='held'))
})
test('video request and batch hints coalesce, while active polling and owner cleanup remain intact',()=>{
 const effects=[],listeners=new Map(),timers=new Map();let next=0,refreshes=0,stopped=0,initialInterval
 const react={useState:value=>[value,()=>{}],useRef:value=>({current:value}),useCallback:f=>f,useEffect:f=>effects.push(f)}
 const poll=()=>{stopped++};poll.refresh=()=>refreshes++
 const component=load('components/StdSceneVideoTasks.tsx',{'react':react,'react/jsx-runtime':{},'lucide-react':{},'@/lib/stdVisiblePolling':{pollingSessionAllowed:()=>true,startVisiblePolling:(_fn,interval)=>{initialInterval=interval;return poll}},'@/lib/stdSceneEffectUi':{createSceneEffectUi:()=>s=>s},'./StdSceneVideoBatchProgress':{}},
  {window:{addEventListener:(key,f)=>listeners.set(key,f),removeEventListener:key=>listeners.delete(key)},setTimeout:(fn,ms)=>{timers.set(++next,{fn,ms});return next},clearTimeout:id=>timers.delete(id)})
 component.default({projectId:project,headers:{authorization:'fixture'},locale:'ko',onRefresh:async()=>true});const cleanups=effects.map(f=>f())
 assert.equal(initialInterval,3000)
 const hint={detail:{projectId:project,job:{id:'job',state:'queued'}}};listeners.get('air:scene-video-requested')(hint);listeners.get('air:scene-video-requested')(hint);listeners.get('air:scene-video-batch-requested')({detail:{projectId:project,batch:{id:'batch'}}})
 assert.equal(timers.size,1);const [id,timer]=[...timers][0];assert.equal(timer.ms,120);timers.delete(id);timer.fn();assert.equal(refreshes,1)
 listeners.get('air:scene-video-requested')(hint);for(const cleanup of cleanups)cleanup?.();assert.equal(timers.size,0);assert.equal(listeners.size,0);assert.equal(stopped,1)
})
