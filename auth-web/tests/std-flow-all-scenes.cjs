const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript')
function load(name,mocks={}){
 const file=path.resolve('lib',name+'.ts'),out={}
 new Function('exports','require',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText)(out,id=>{
  if(id in mocks)return mocks[id]
  if(id.endsWith('.json'))return JSON.parse(fs.readFileSync(path.resolve('lib',id),'utf8'))
  if(id.startsWith('./'))return load(id.slice(2),mocks)
  return require(id)
 });return out
}
const mode=load('stdFlowAllScenes'),settings=load('stdAiChatProduction')
test('explicit mode derives whole-scene settings without modifying defaults',()=>{
 const original={...settings.scriptDefaults(),title:'Test',category:'Test'}
 const flow=mode.flowModeSettings({...original,production_mode:'flow_all_scenes',parallax_mode:'all_scenes',character_state_count:3})
 assert.equal(settings.validatedScriptSettings(flow).production_mode,'flow_all_scenes')
 assert.equal(flow.required_video_scene_count,0);assert.equal(flow.character_state_count,0)
 assert.equal(original.production_mode,'standard')
 assert.throws(()=>settings.validatedScriptSettings({...flow,required_video_scene_count:18}))
})
test('every actual scene remains required after render settings or shorts metadata',()=>{
 const policy=load('stdPolicy',{'./stdNonverbal':{isNonverbalProject:()=>false},'./stdComic':{isComicProject:()=>false},'./stdMotionStudio':{motionForProject:()=>({enabled:true})},'./stdShortsProduction':{shortsSelectedVideoScenes:()=>[1]}})
 const project={project_payload:{image_first_optional_video:true,required_video_scene_count:0,structure:{production_mode:'flow_all_scenes',scenes:Array.from({length:27},()=>({}))}}}
 assert.equal(policy.stdRequiredVideoSceneCount(project),27)
 assert.equal(policy.isStdRequiredClipScene(27,project),true);assert.equal(policy.isStdRequiredClipScene(28,project),false)
 assert.equal(policy.isStdImageFirstProject(project),false)
})
test('Flow duration preserves short intervals and rejects unsupported long clips',()=>{
 assert.equal(mode.flowSceneDuration(3,1),5);assert.equal(mode.flowSceneDuration(6.2,1),8)
 for(const value of [0,9,NaN])assert.throws(()=>mode.flowSceneDuration(value,2))
})
function fixture(){
 const scenes=[1,2].map(n=>({scene_number:n,updated_at:'scene-'+n,scene_text:'unchanged',metadata:{}}))
 const assets=[],submitted=[],imageRequests=[]
 const db={from(table){let filters=[];const q={select(){return q},eq(k,v){filters.push([k,v]);return q},gte(){return q},in(){return q},order(){return q},limit(){return q},then(resolve){return Promise.resolve({data:table==='std_project_scenes'?scenes:table==='std_ai_chat_requests'?imageRequests:assets.filter(a=>filters.every(([k,v])=>a[k]===v))}).then(resolve)}};return q}}
 const api=load('stdFlowProduction',{'./supabaseAdmin':{supabaseAdmin:db},'./stdRecordedSceneClock':{lipSyncSceneStarts:()=>[0,6],recordedSceneClockEnd:()=>12},'./stdScenePanelSource':{scenePanelSource:()=>({url:'source'})},'./stdContentIdentity':{assetMatchesContentRevision:()=>true},'./stdShortsProduction':{shortsSelectedVideoScenes:()=>[1],shortsVideoPromptForScene:()=> 'Small open-palm gesture.'},'./stdSceneVideoRequests':{generationMimeFor:()=> 'flow',submitPromptRequest:async(req,ctx,generate,prepared)=>{submitted.push({body:await req.json(),generate,prepared});return Response.json({job:{id:'queued',batch_id:prepared.batchId}})}}})
 const run={id:'run',owner_email:'owner',scene_count:2,plan:{settings:{script:{production_mode:'flow_all_scenes'}}}},project={id:'project',user_id:'user'}
 function completed(n){const id='job-'+n,clip='clip-'+n,sha='a'.repeat(64);assets.push({id,project_id:project.id,scene_number:n,mime_type:'flow',metadata:{production_run_id:'run',state:'ready',input:{scene_revision:'scene-'+n,scene_duration:6},clip_id:clip,registration_readback:{sha256:sha}}},{id:clip,project_id:project.id,scene_number:n,asset_type:'video',metadata:{provider:'flow',generation_job_id:id,sha256:sha}})}
 return {api,run,project,scenes,assets,submitted,completed,imageRequests}
}
test('full production enqueues one Flow scene per durable step, bound to the run',async()=>{
 const f=fixture();assert.match(await f.api.advanceFlowClips(f.run,f.project,{}),/1\/2/)
 assert.equal(f.submitted.length,1);assert.equal(f.submitted[0].prepared.productionRun.id,'run')
 assert.equal(f.submitted[0].body.duration,8);assert.equal(f.submitted[0].body.scene_seconds,6)
 f.completed(1);assert.match(await f.api.advanceFlowClips(f.run,f.project,{}),/2\/2/)
 f.completed(2);assert.equal(await f.api.advanceFlowClips(f.run,f.project,{}),null)
 assert.equal(f.submitted.length,2)
})
test('pending, stale, failed and missing-file results cannot advance to render',async()=>{
 const f=fixture();f.completed(1);f.assets[0].metadata.state='processing'
 assert.match(await f.api.advanceFlowClips(f.run,f.project,{}),/1\/2/);assert.equal(f.submitted.length,0)
 f.assets[0].metadata.state='failed';await assert.rejects(f.api.advanceFlowClips(f.run,f.project,{}))
 f.assets[0].metadata.state='ready';f.assets.pop();await assert.rejects(f.api.advanceFlowClips(f.run,f.project,{}))
 f.scenes[0].updated_at='changed';await assert.rejects(f.api.advanceFlowClips(f.run,f.project,{}))
})

test('UGC retries a source-bound rejected output with its actual feedback, but retains transient downloads',async()=>{
 const f=fixture();f.run.plan.settings.script.shopping={contract:'shopping_video_settings/v1',format:'ugc_review'}
 const sha='a'.repeat(64),m={production_run_id:'run',state:'failed',input:{scene_revision:'scene-1',source:{sha256:sha}},
 provider_receipt:{job_id:'rejected',source_sha256:sha,state:'generated'},output_review:{disposition:'rejected',source_sha256:sha,output_sha256:'b'.repeat(64),anatomy_passed:false,notes:['실제 손끝 잘림']}}
 f.assets.push({id:'rejected',project_id:'project',scene_number:1,mime_type:'flow',metadata:m})
 await f.api.advanceFlowClips(f.run,f.project,{})
 assert.equal(f.submitted[0].body.retry_of,'rejected');assert.match(f.submitted[0].body.existing_prompt,/실제 손끝 잘림/)
 delete m.output_review;f.submitted.length=0
 await assert.rejects(f.api.advanceFlowClips(f.run,f.project,{}),/기존 접수/);assert.equal(f.submitted.length,0)
})

test('UGC uses a repaired current source while retaining rejected previous source versions',async()=>{
 const f=fixture();f.run.plan.settings.script.shopping={contract:'shopping_video_settings/v1',format:'ugc_review'}
 f.assets.push({id:'old',project_id:'project',scene_number:1,mime_type:'flow',metadata:{production_run_id:'run',state:'failed',input:{scene_revision:'previous-source'}}})
 await f.api.advanceFlowClips(f.run,f.project,{})
 assert.equal(f.submitted.length,1);assert.equal(f.assets.length,1)
})

test('UGC defers video submission while an owned source repair or unselected newer candidate exists',async()=>{
 const f=fixture();f.run.plan.settings.script.shopping={contract:'shopping_video_settings/v1',format:'ugc_review'}
 f.imageRequests.push({id:'repair',state:'working',context:{scene_number:1}})
 assert.match(await f.api.advanceFlowClips(f.run,f.project,{}),/원화 보정/);assert.equal(f.submitted.length,0)
 f.imageRequests[0].state='completed';f.imageRequests[0].created_at='2026-12-21T06:20:00Z';f.scenes[0].updated_at='2026-12-21T06:19:00Z'
 assert.match(await f.api.advanceFlowClips(f.run,f.project,{}),/선택·등록/);assert.equal(f.submitted.length,0)
 f.scenes[0].metadata.ai_chat_image_selection={request_id:'repair'}
 await f.api.advanceFlowClips(f.run,f.project,{});assert.equal(f.submitted.length,1)
})
