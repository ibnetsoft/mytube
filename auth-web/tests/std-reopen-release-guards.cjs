const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), ts = require('typescript'), load = require('./load-ts-module.cjs')
const readiness = load('lib/stdRenderReadiness.ts'), policy = load('lib/stdProductionEnginePolicy.ts')

function fixture({status='review_requested', method='ae', active=false, foreign=false, fresh=false}={}) {
 const effects=[], project={id:'p',status,employee_email:'owner@test',project_payload:{render_settings:{motion:{enabled:true,automation:true,production_method:method}}},progress_payload:{script_changed_requires_audio_regeneration:fresh}}
 const db={from(table){const filters=[];const q={select(){return q},eq(k,v){filters.push([k,v]);return q},async maybeSingle(){assert.equal(table,'std_projects');assert.deepEqual(filters,[['id','p'],['employee_email','owner@test']]);return {data:foreign?null:project}},async order(){return {data:[{scene_number:1}]}}};return q}}
 const mocks={
  'next/server':{NextResponse:{json:(body,opt)=>({body,status:opt?.status||200})}},
  '@/lib/supabaseAdmin':{supabaseAdmin:db},'@/lib/stdWeb':{requireStdUser:async()=>({ok:true,requester:{email:'owner@test',user:{id:'owner'}}})},
  '@/lib/stdRenderReadiness':{needsFreshNarration:readiness.needsFreshNarration,activeStdRenderJobs:async()=>{effects.push('active');return new Map(active?[['p','existing-job']]:[])}},
  '@/lib/stdProductionEnginePolicy':policy,
  '@/lib/stdMotionAutomation':{motionAutomationEnabled:()=>true,registerMotionAutomation:async()=>{effects.push('register');return {job_id:'new-job'}}},
  '@/lib/stdProjectAssets':{loadStdProjectAssets:async()=>({data:[]})},
  '@/lib/stdRenderQueue':{getStdProjectRenderHistory:async()=>[],ensureStdGeneratedSceneAssetsArchived:async()=>[],enqueueStdProjectRender:()=>assert.fail('unexpected final render')},
  '@/lib/stdAeMouth':{aeMouthApplicable:()=>assert.fail('unexpected legacy mouth')},
  '@/lib/stdAeMouthQueue':{ensureAeMouthJob:()=>assert.fail('unexpected mouth job')},
  '@/lib/stdAeScenePreparation':{hasAeSceneIntent:()=>false},
 }
 const out={},code=ts.transpileModule(fs.readFileSync('app/api/std/projects/[projectId]/reopen/route.ts','utf8'),{compilerOptions:{module:1,target:9}}).outputText
 new Function('exports','require',code)(out,id=>{assert(id in mocks,'Unexpected dependency '+id);return mocks[id]})
 return {effects,run:()=>out.POST({}, {params:{projectId:'p'}})}
}
for(const status of ['approved','canceled']) test(`reopen rejects ${status} projects before even reusing an active job`,async()=>{
 const f=fixture({status,active:true}),r=await f.run();assert.equal(r.status,409);assert.equal(r.body.error,'Project is closed');assert.deepEqual(f.effects,[])
})
for(const method of ['effectcraft','filmcraft','motion_studio']) test(`reopen preserves the existing disabled ${method} policy`,async()=>{
 const f=fixture({method}),r=await f.run();assert.equal(r.status,409);assert.equal(r.body.code,'alternative_engine_disabled');assert.deepEqual(f.effects,[])
})
test('authorized current project can register the existing motion path',async()=>{const f=fixture(),r=await f.run();assert.equal(r.status,202);assert.equal(r.body.job_id,'new-job');assert.deepEqual(f.effects,['active','register'])})
test('an active owned job is returned without duplicate registration',async()=>{const f=fixture({active:true}),r=await f.run();assert.equal(r.status,202);assert.equal(r.body.job_id,'existing-job');assert.deepEqual(f.effects,['active'])})
test('foreign project is rejected before any render lookup',async()=>{const f=fixture({foreign:true}),r=await f.run();assert.equal(r.status,404);assert.deepEqual(f.effects,[])})
test('changed narration cannot reuse an old render or queue a new one',async()=>{const f=fixture({fresh:true,active:true}),r=await f.run();assert.equal(r.status,409);assert.deepEqual(f.effects,[])})
