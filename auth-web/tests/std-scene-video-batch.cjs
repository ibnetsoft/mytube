const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto'),ts=require('typescript')
const load=require('./load-ts-module.cjs'),stateApi=load(require('node:path').resolve('lib/stdSceneVideoBatchState.ts'))
const projectId='00000000-0000-4000-8000-000000000101',batchId='00000000-0000-4000-8000-000000000202'
function fixture(){
 const project={id:projectId,employee_email:'owner@test',status:'in_progress'}
 const scenes=[7,8,9].map(n=>({id:'scene-'+n,project_id:projectId,scene_number:n,scene_title:'Scene '+n,scene_text:'Keep speech '+n,updated_at:'2026-12-02T01:00:00Z',metadata:{}}))
 const bytes=n=>Buffer.from('actual-fixture-'+n),sha=n=>crypto.createHash('sha256').update(bytes(n)).digest('hex')
 const images=[7,8].map(n=>({id:'image-'+n,project_id:projectId,scene_number:n,asset_type:'image',status:'assigned',metadata:{sha256:sha(n)}}))
 const state={assets:[...images],auth:true,email:'owner@test',rpcReads:0,writes:0,foreign:false,revisionChanged:false}
 let clock=0
 const from=table=>{
  let filters=[],mode='',value,limit=Infinity
  const rows=()=>{
   const source=table==='std_projects'?[project]:table==='std_project_scenes'?scenes:state.assets
   return source.filter(r=>filters.every(([k,v,op])=>{const a=k.startsWith('metadata->>')?r.metadata?.[k.slice(11)]:r[k];return op==='in'?v.includes(a):a===v})).slice(0,limit)
  }
  const execute=()=>{
   if(mode==='insert'){
    if(state.assets.some(a=>a.id===value.id))return{data:null,error:{code:'23505'}}
    const added={...value,created_at:new Date().toISOString(),updated_at:'version-'+(++clock)};state.assets.push(added);state.writes++;return{data:added,error:null}
   }
   const found=rows()
   if(mode==='update'){for(const r of found)Object.assign(r,value);state.writes++;return{data:found,error:null}}
   return{data:found,error:null}
  }
  const q={select:()=>q,eq:(k,v)=>{filters.push([k,v]);return q},in:(k,v)=>{filters.push([k,v,'in']);return q},or:()=>q,order:()=>q,limit:n=>{limit=n;return q},insert:v=>{mode='insert';value=v;return q},update:v=>{mode='update';value=v;return q},maybeSingle:async()=>{const r=execute();return{...r,data:Array.isArray(r.data)?r.data[0]||null:r.data}},single:async()=>execute(),then:(a,b)=>Promise.resolve(execute()).then(a,b)};return q
 }
 const modules={
  './shoppingMotionPreservation':require('./load-ts-module.cjs')('lib/shoppingMotionPreservation.ts'),
  'next/server':{NextResponse:{json:(v,o)=>Response.json(v,o)}},
  '@/lib/stdWeb':{requireStdUser:async()=>state.auth?{ok:true,requester:{email:state.email,user:{id:'owner'}}}:{ok:false,response:Response.json({}, {status:401})}},
  '@/lib/supabaseAdmin':{supabaseAdmin:{from,rpc:async(name,args)=>{state.rpcReads++;assert.equal(name,'std_scene_ae_project');return{data:args.p_owner===project.employee_email?project:null,error:null}}}},
  '@/lib/stdSceneVideoSource':{sceneVideoSourceProject:p=>p,withSceneVideoSourceReviews:p=>p},
  '@/lib/stdScenePanelSource':{scenePanelSource:(_p,scene,assets)=>assets[0]?{image:assets[0],url:`/api/std/assets/gcs-file?bucket=fixture&path=${scene.scene_number}.png`}:null},
  '@/lib/stdSceneMedia':{storageSourceForAsset:image=>({gcsBucket:'fixture',gcsPath:image.scene_number+'.png'})},
  '@/lib/gcsStorage':{getGcsObjectMetadata:async()=>({size:20,contentType:'image/png'}),downloadGcsObjectViaSignedUrl:async({objectPath})=>({buffer:bytes(Number(objectPath.split('.')[0]))})},
  '@/lib/stdContentIdentity':{assetContentIdentity:()=>({project_id:projectId})},
  '@/lib/stdWuxiaClips':{canEditWuxiaClip:status=>status==='in_progress',wuxiaClipStates:()=>[]},
  '@/lib/stdWuxiaPresentation':{isWuxiaMovingtoon:()=>false},
  '@/lib/stdShortsProduction':load('lib/stdShortsProduction.ts'),
  './stdFlowAllScenes':load('lib/stdFlowAllScenes.ts'),
 }
 function compile(file){const out={};new Function('exports','require',ts.transpile(fs.readFileSync(file,'utf8'),{module:1,target:9}))(out,id=>modules[id]||require(id));return out}
 modules['./shoppingProductVisuals']=load('lib/shoppingProductVisuals.ts')
 modules['./stdSceneVideoMimes']=load('lib/stdSceneVideoMimes.ts')
 modules['./stdWeb']=modules['@/lib/stdWeb'];modules['./supabaseAdmin']=modules['@/lib/supabaseAdmin']
 modules['./stdSceneVideoStatus']=compile('lib/stdSceneVideoStatus.ts')
 const requests=compile('lib/stdSceneVideoRequests.ts');modules['@/lib/stdSceneVideoRequests']=requests
 const batch=compile('lib/stdSceneVideoBatch.ts')
 const body={batch_id:batchId,common_instructions:'Keep camera fixed',duration:5,aspect:'16:9',camera:'fixed',scenes:scenes.map(s=>({scene_number:s.scene_number,instructions:'Action '+s.scene_number,image_url:`/api/std/assets/gcs-file?bucket=fixture&path=${s.scene_number}.png`,scene_seconds:4.61}))}
 const post=(data=body)=>batch.submitVideoBatch(new Request('https://fixture/api/std/projects/'+projectId+'/scene-video-batch',{method:'POST',body:JSON.stringify(data)}),projectId)
 return{state,project,scenes,body,post,requests,preview:()=>batch.previewVideoBatch(new Request('https://fixture/path?scenes=7,8,9'),projectId),sha}
}
test('batch preflight reads selected projection once and never queues generation',async()=>{
 const f=fixture();const r=await f.preview();assert.equal(r.status,200);const data=await r.json()
 assert.equal(data.scenes.length,3);assert.equal(data.scenes[0].image_url,'/api/std/assets/gcs-file?bucket=fixture&path=7.png');assert(data.scenes[2].error)
 assert.equal(f.state.rpcReads,1);assert.equal(f.state.writes,0)
})

test('manual portrait shorts preserve the selected cut prompt in the actual frozen generation request',async()=>{
 const f=fixture(),prompt='Fixed camera, identical model and black garment. One small gaze return; no speech, captions, music or audio.'
 f.project.project_payload={structure:{manual_workflow_contract:'script_manual_workflow/v1',render_settings:{output_format:{version:1,mode:'shorts',aspect_ratio:'9:16'}},scenes:[{scene_id:'payoff',scene_number:7}],manual_image_prompts:{cuts:[{cut_id:'end',scene_id:'payoff'}]},manual_video_directions:{selections:[{cut_id:'end',selected:true,video_prompt:prompt}]}}}
 f.body.aspect='9:16';f.body.scenes=f.body.scenes.slice(0,1)
 assert.equal((await f.post()).status,202)
 const job=f.state.assets.find(a=>a.metadata?.kind==='scene_video_generation')
 assert.equal(job.metadata.input.aspect,'9:16');assert.equal(job.metadata.input.existing_prompt,prompt)
})
test('one batch freezes each exact source, isolates failure, and repeated acceptance is idempotent',async()=>{
 const f=fixture(),before=JSON.stringify(f.scenes);assert.equal((await f.post()).status,202)
 const jobs=f.state.assets.filter(a=>a.metadata?.kind==='scene_video_generation');assert.equal(jobs.length,2)
 assert.deepEqual(jobs.map(j=>j.scene_number),[7,8]);for(const j of jobs){assert.equal(j.metadata.input.source.sha256,f.sha(j.scene_number));assert.equal(j.metadata.batch_id,batchId);assert.match(j.metadata.input.instructions,new RegExp('Action '+j.scene_number));assert.equal(j.metadata.clip_id,undefined)}
 const batch=f.state.assets.find(a=>a.id===batchId);assert.equal(batch.metadata.public.phase,'submitted');assert(batch.metadata.results[2].error)
 const writes=f.state.writes;assert.equal((await f.post()).status,200);assert.equal(f.state.writes,writes);assert.equal(JSON.stringify(f.scenes),before)
 assert.equal(f.state.rpcReads,2)
})
test('batch rejects foreign ownership, duplicate scenes and excessive selection before any write',async()=>{
 for(const change of [f=>f.state.auth=false,f=>f.state.email='other@test',f=>f.body.scenes.push(f.body.scenes[0]),f=>f.body.scenes=Array.from({length:51},(_,i)=>({...f.body.scenes[0],scene_number:i+1})),f=>f.body.camera='invalid']){
  const f=fixture();change(f);assert((await f.post()).status>=400);assert.equal(f.state.writes,0)
 }
})
test('changed displayed source cannot enqueue the wrong scene and active jobs are reused',async()=>{
 const f=fixture();f.body.scenes[0].image_url=f.body.scenes[1].image_url
 await f.post();assert.equal(f.state.assets.filter(a=>a.metadata?.kind==='scene_video_generation').length,1)
 assert(f.state.assets.find(a=>a.id===batchId).metadata.results[0].error)
 f.body.batch_id='00000000-0000-4000-8000-000000000203';f.body.common_instructions='Different direction';await f.post()
 assert.equal(f.state.assets.filter(a=>a.metadata?.kind==='scene_video_generation').length,1)
})
test('cancel invalidates the worker lease; current and linked batch jobs remain visible',async()=>{
 const f=fixture();await f.post();const job=f.state.assets.find(a=>a.metadata?.kind==='scene_video_generation');job.metadata.state='processing';job.metadata.worker_token='lease'
 const request=()=>new Request('https://fixture/path',{method:'PATCH',body:JSON.stringify({job_id:job.id})})
 assert.equal((await f.requests.cancelGenerationRequest(request(),projectId)).status,200);assert.equal(job.metadata.state,'cancelled');assert.equal(job.metadata.worker_token,null);assert.equal(job.status,'assigned')
 const r=await f.requests.readGenerationRequests(new Request('https://fixture/path'),projectId);assert.equal(r.status,200);const d=await r.json();assert.equal(d.batches.length,1);assert.equal(d.jobs.find(j=>j.id===job.id).state,'cancelled')
 f.state.email='other@test';assert.equal((await f.requests.cancelGenerationRequest(request(),projectId)).status,404)
})
test('counts keep partial failure, cancellation and interrupted acceptance distinct',()=>{
 const batch={id:'b',created_at:new Date(Date.now()-400000).toISOString(),input:{scenes:[1,2,3,4].map(scene_number=>({scene_number}))},results:[{scene_number:1,job_id:'a'},{scene_number:2,error:'source'},{scene_number:3,job_id:'c'}]}
 const jobs=[{id:'a',state:'ready'},{id:'c',state:'cancelled'}]
 assert.deepEqual(stateApi.batchVideoCounts(batch,jobs),{total:4,ready:1,processing:0,queued:0,failed:2,cancelled:1,done:true})
})
