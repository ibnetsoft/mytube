const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),load=require('./load-ts-module.cjs')
test('silent preparation requires an action or direction and never fabricates a line',()=>{
 const f=fixture(),input=direction=>f.api.toonPreparationInput(f.ctx,1,direction)
 f.ctx.project.project_payload.subtitles=[]
 assert.throws(()=>input('  '),/동작/)
 assert.equal(input('소인을 찍는다').scene_action,'소인을 찍는다')
 f.ctx.scenes[0].metadata={visual_action:'손을 뗀다',duration_seconds:7}
 assert.deepEqual(input('').rows,[])
 assert.equal(input('').scene_action,'손을 뗀다')
 assert.equal(input('').scene_duration_seconds,7)
})
function fixture(){
 const lib=load('lib/stdVideoToon.ts'),assets=['background','pose'].map((role,i)=>({id:i?'base':'bg',project_id:'p',asset_type:'other',status:'uploaded',created_at:'1',metadata:{kind:'video_toon_library',role,character:i?'서연':'',view:'front',expression:'neutral',width:640,height:720,has_transparency:Boolean(i),gcs_bucket:'private',gcs_path:role+'.png',sha256:'a'.repeat(64),review:{passed:true,sha256:'a'.repeat(64),observations:'Actual synthetic source pixels'}}})),scene={kind:'stage',title:'테스트',background_asset_id:'bg',actors:[{id:'a',speaker:'서연',pose_asset_id:'base',rect:[0,0,1,1],cues:[]}],messages:[]}
 const ctx={project:{id:'p',employee_email:'owner@test',status:'in_progress',updated_at:'v1',project_payload:{subtitles:[{scene_number:1,text:'원문',start:0,end:2,dialogue_speaker:'서연'}],render_settings:{video_toon:{contract:'video_toon/v1',enabled:true,scenes:{1:scene}}}}},scenes:[{id:'s',scene_number:1,scene_text:'관찰한 연기',updated_at:'s1'}],assets},state={writes:[],race:false,save:null},out={}
 const db={from(table){const filters=[],q={select(){return q},eq(k,v){filters.push([k,v]);return q},is(k,v){filters.push([k,v]);return q},update(value){state.writes.push({table,value,filters});q.updateValue=value;return q},async insert(row){state.writes.push({table,value:row});ctx.assets.push({...row,updated_at:'j1'});return {error:null}},async maybeSingle(){if(state.race)return {data:null};if(q.updateValue)return {data:{id:'p'}};const id=filters.find(([k])=>k==='id')?.[1];return {data:ctx.assets.find(a=>a.id===id)}}};return q}}
 const code=ts.transpileModule(fs.readFileSync('lib/stdVideoToonPreparation.ts','utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText
 new Function('exports','require',code)(out,id=>{if(id==='node:crypto')return require(id);if(id==='./supabaseAdmin')return {supabaseAdmin:db};if(id==='./stdVideoToon')return lib;if(id==='./stdWuxiaPresentation')return load('lib/stdWuxiaPresentation.ts');if(id==='./stdVideoToonServer')return {assertToonEditable(p,e){if(p.updated_at!==e||p.submitted_at)throw Error('changed')},toonContext:async(id,owner)=>{assert.equal(owner,'owner@test');return ctx},saveVideoToon:async(c,d,e,a)=>{state.save={draft:d,expected:e,adoption:a};return {updated_at:'v2',draft:d}}};throw Error(id)})
 return {lib,ctx,state,api:out}
}
test('automatic preparation freezes actual source/version/context and deduplicates without a second generation request',async()=>{
 const f=fixture(),r=await f.api.queueToonPreparation(f.ctx,1,'듣는 반응','v1','owner');assert.ok(r.id);assert.equal(f.state.writes.length,1)
 const m=f.ctx.assets.at(-1).metadata,input=JSON.parse(m.input_json);assert.equal(input.rows[0].index,0);assert.equal(input.assets.length,2);assert.equal(input.neighbors[0].scene_text,'관찰한 연기')
 const again=await f.api.queueToonPreparation(f.ctx,1,'듣는 반응','v1','owner');assert.equal(again.id,r.id);assert.equal(f.state.writes.length,1)
 await assert.rejects(f.api.queueToonPreparation(f.ctx,1,'다른 연기','v1','owner'),/준비하고/)
 await assert.rejects(f.api.queueToonPreparation(f.ctx,1,'','old','owner'),/changed/)
})
test('reviewed generated assets do not invalidate their own source fingerprint; adoption changes only the target scene',async()=>{
 const f=fixture(),r=await f.api.queueToonPreparation(f.ctx,1,'반응','v1','owner'),job=f.ctx.assets.at(-1),next=structuredClone(f.ctx.project.project_payload.render_settings.video_toon.scenes[1]);next.actors[0].cues=[{subtitle_index:0,pose_asset_id:'new',phase:'end',offset_seconds:-.2}]
 f.ctx.assets.push({...structuredClone(f.ctx.assets[1]),id:'new',created_at:'2',metadata:{...f.ctx.assets[1].metadata,preparation:{job_id:r.id}}})
 Object.assign(job.metadata,{state:'prepared',worker_token:'lease',result:{contract:f.api.TOON_PREPARATION,scene:next,asset_ids:['new']}})
 await f.api.applyPreparedToon(r.id,'lease');assert.equal(f.state.save.adoption.job_id,r.id);assert.equal(f.state.save.expected,'v1');assert.equal(f.state.save.draft.scenes[1].actors[0].cues[0].phase,'end')
 f.ctx.scenes[0].scene_text='웹에서 새로 수정한 원문';f.state.save=null;await assert.rejects(f.api.applyPreparedToon(r.id,'lease'),/바뀌어/);assert.equal(f.state.save,null)
 await assert.rejects(f.api.applyPreparedToon(r.id,'wrong'),/소유권/)
})
test('cancel invalidates project CAS before disabling the job; a concurrent apply cannot be overwritten',async()=>{
 const f=fixture(),r=await f.api.queueToonPreparation(f.ctx,1,'','v1','owner');f.state.writes=[];await f.api.cancelToonPreparation(f.ctx,r.id)
 assert.equal(f.state.writes[0].table,'std_projects');assert.ok(f.state.writes[0].filters.some(([k,v])=>k==='employee_email'&&v==='owner@test'));assert.ok(f.state.writes[0].filters.some(([k,v])=>k==='updated_at'&&v==='v1'));assert.equal(f.state.writes[1].value.metadata.state,'canceled')
 const g=fixture(),q=await g.api.queueToonPreparation(g.ctx,1,'','v1','owner');g.state.writes=[];g.state.race=true;await assert.rejects(g.api.cancelToonPreparation(g.ctx,q.id),/최신 상태/);assert.equal(g.state.writes.length,1)
})
test('worker handoff authenticates existing credential and lease, never accepts public approval flags',async()=>{
 const previous=process.env.SUPABASE_SERVICE_ROLE_KEY,previousReview=process.env.WEBTOON_REVIEW_WORKER_TOKEN;delete process.env.WEBTOON_REVIEW_WORKER_TOKEN;process.env.SUPABASE_SERVICE_ROLE_KEY='technical-worker-credential';let calls=0;const route={}
 try{
  const code=ts.transpileModule(fs.readFileSync('app/api/worker/video-toon-preparation/route.ts','utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText
  new Function('exports','require',code)(route,id=>{if(id==='node:crypto'||id==='next/server')return require(id);if(id==='@/lib/stdVideoToonPreparation')return {applyPreparedToon:async(job,lease)=>{calls++;assert.equal(job,'12345678-1234-5234-a234-123456789abc');assert.equal(lease,'a'.repeat(32));return {updated_at:'v2'}}};throw Error(id)})
  const request=(token,body)=>new Request('http://local/api/worker/video-toon-preparation',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)})
  assert.equal((await route.POST(request('owner-session',{passed:true}))).status,401);assert.equal(calls,0)
  assert.equal((await route.POST(request('technical-worker-credential',{job_id:'foreign',worker_token:'x'}))).status,400);assert.equal(calls,0)
  const valid=await route.POST(request('technical-worker-credential',{job_id:'12345678-1234-5234-a234-123456789abc',worker_token:'a'.repeat(32),review:{passed:true}}));assert.equal(valid.status,200);assert.deepEqual(await valid.json(),{applied:true,updated_at:'v2'});assert.equal(calls,1)
  process.env.WEBTOON_REVIEW_WORKER_TOKEN='existing-review-worker';assert.equal((await route.POST(request('technical-worker-credential',{}))).status,401);assert.equal((await route.POST(request('existing-review-worker',{job_id:'foreign',worker_token:'x'}))).status,400);assert.equal(calls,1)
 }finally{if(previous===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=previous;if(previousReview===undefined)delete process.env.WEBTOON_REVIEW_WORKER_TOKEN;else process.env.WEBTOON_REVIEW_WORKER_TOKEN=previousReview}
})
