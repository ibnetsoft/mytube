const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('../node_modules/typescript')
const {NextRequest}=require('next/server')
function harness(type,{defer=true,status='completed',outcome=200}={}){
 const calls={reads:0,inserts:[],updates:[]},payload={topic_queue_id:'owned-topic',topic:'existing-topic',ai_model_override:{script_model:'existing-approved-model'},defer_ready_until_quality_gate:defer,existing_result_replacement:true}
 const job={job_type:type,status,worker_id:'owned-worker',worker_instance_id:'owned-instance',category_id:'original-category',payload,result_payload:{structure:{scenes:[]},script:'기존 대본을 보존한다.',publish_metadata:{titles:['기존 제목']},script_quality_report:{verdict:'pass',score:90,critical_issues:[]}}}
 const db={from(table){calls.reads++;let selection='';const q={upsert(){return this},single(){return Promise.resolve({data:null,error:null})},select(v){selection=v;return this},eq(){return this},update(v){calls.updates.push({table,value:v});return this},insert(v){calls.inserts.push({table,value:v});return Promise.resolve({error:null})},maybeSingle(){return Promise.resolve({data:table==='remote_hermes_queue'?job:selection==='progress_payload'?{progress_payload:{prepared_topic_ready:true,original_result:'preserve'}}:null,error:null})},then(resolve,reject){return Promise.resolve({error:null,data:null}).then(resolve,reject)}};return q}}
 const mocks={'next/server':require('next/server'),'@/lib/workerAuth':{reportJobOutcome:async()=>new Response('',{status:outcome})},'@/lib/supabaseAdmin':{supabaseAdmin:db},'@/lib/musicHermesTrigger':{enqueueMusicPromptPackFromTrendJob:async()=>{}},'@/lib/notionLearningSync':{syncContentFeedbackToNotion:async()=>{}}}
 const file='app/api/worker-central/jobs/[jobId]/complete/route.ts',code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,exports={}
 new Function('exports','require',code)(exports,id=>{if(!(id in mocks))throw Error('Unexpected dependency '+id);return mocks[id]})
 return {calls,payload,run:()=>exports.POST(new NextRequest('http://localhost/isolated-test',{method:'POST'}),{params:{jobId:'owned-job'}})}
}
for(const [type,next]of[['script_plan_generate','script_generate'],['script_generate','publish_metadata_generate']]){
 test(type+' keeps scoped controls and preserves current result before quality gate',async()=>{
  const h=harness(type);assert.equal((await h.run()).status,200)
  const chained=h.calls.inserts.find(v=>v.value.job_type===next).value
  assert.deepEqual(chained.payload.ai_model_override,h.payload.ai_model_override)
  assert.equal(chained.payload.defer_ready_until_quality_gate,true)
  assert.equal(chained.payload.existing_result_replacement,true)
  assert.equal(chained.target_worker_id,'owned-worker');assert.equal(chained.category_id,'original-category')
  assert.equal(h.calls.updates.filter(v=>v.table==='topics_queue').length,0)
 })
 test(type+' preserves existing non-deferred ready behaviour',async()=>{
  const h=harness(type,{defer:false});await h.run();assert(h.calls.updates.some(v=>v.table==='topics_queue'))
  assert.equal(h.calls.inserts.find(v=>v.value.job_type===next).value.payload.defer_ready_until_quality_gate,false)
 })
}
test('validated final metadata completion publishes ready state for deferred chain',async()=>{
 const h=harness('publish_metadata_generate');await h.run()
 assert(h.calls.updates.some(v=>v.table==='topics_queue'&&v.value.progress_payload?.prepared_topic_ready===true))
})
test('failed outcomes and unrelated native jobs cannot trigger Hermes ready writes',async()=>{
 const rejected=harness('script_plan_generate',{outcome:409});assert.equal((await rejected.run()).status,409);assert.equal(rejected.calls.reads,0)
 for(const h of[harness('script_generate',{status:'failed'}),harness('render_air_motion')]){await h.run();assert.equal(h.calls.inserts.length,0);assert.equal(h.calls.updates.length,0)}
})
