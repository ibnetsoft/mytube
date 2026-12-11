const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript')
const real=require('./load-ts-module.cjs'),projectId='11111111-1111-4111-a111-111111111111',requestId='22222222-2222-4222-a222-222222222222'
function fixture(){
 const execution={id:requestId,worker_id:'owned-worker',lease_token:'private-lease',attempt:2}
 const state={writes:[],queries:[],row:{...execution,owner_email:'owner@example.invalid',mode:'scene_edit',state:'working',attempt_id:'attempt-2',cancel_requested:false,lease_expires_at:new Date(Date.now()+60000).toISOString(),context:{project_id:projectId,scene_number:18},receipt:{draft_revision:'revision',direction:'사용자의 실제 지시'}},
  project:{id:projectId,employee_email:'owner@example.invalid',status:'editing',updated_at:'project-1',scene_ae_editing:true,project_payload:{subtitles:[{scene_number:18,text:'원문',start:0,end:2}],render_settings:{}}},
  scene:{id:'scene-id',project_id:projectId,scene_number:18,scene_text:'대화의 실제 사건',metadata:{scene_ae_draft:{revision:'revision',direction:'사용자의 실제 지시'}},updated_at:'scene-1'},assets:[]}
 class Q{
  constructor(table){this.table=table;this.filters=[];this.one=false}
  select(){return this} eq(k,v){this.filters.push([k,v]);return this} in(){return this} or(){return this} order(){return this} limit(){return this}
  single(){this.one=true;return this} maybeSingle(){this.one=true;return this}
  async abortSignal(){
   state.queries.push({table:this.table,filters:this.filters})
   let rows=this.table==='std_ai_chat_requests'?[state.row]:this.table==='std_ai_chat_worker_owners'?[{worker_id:'owned-worker',owner_email:'owner@example.invalid',enabled:true}]:this.table==='std_projects'?[state.project]:this.table==='std_project_scenes'?[state.scene]:this.table==='std_project_assets'?state.assets:[]
   // Metadata conditions are asserted below; they represent fixed producer links.
   for(const [k,v]of this.filters)if(!k.includes('->'))rows=rows.filter(r=>r[k]===v)
   if(this.table==='std_project_assets')rows=rows.map(r=>({...r,kind:r.metadata?.kind,state:r.metadata?.state,result:r.metadata?.result,binding:r.metadata?.input?.scene_tool_request}))
   return {data:this.one?rows[0]||null:rows,error:null}
  }
 }
 const db={from:t=>new Q(t),rpc:(name,args)=>({abortSignal:async()=>{
  if(name==='std_scene_ae_project')return {data:state.project}
  if(name==='std_scene_tool_commit'){
   state.writes.push({name,args});state.scene.updated_at='scene-2';state.project.updated_at='project-2'
   return {data:{success:true}}
  }
  throw Error('Unexpected RPC '+name)
 }})}
 const code=ts.transpileModule(fs.readFileSync('lib/stdSceneToolServer.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,out={}
 new Function('exports','require',code)(out,id=>id==='./supabaseAdmin'?{supabaseAdmin:db}:id.startsWith('./')?real(path.resolve('lib',id+'.ts')):require(id))
 return {state,execution,call:(action,args={})=>out.sceneToolRequest(execution,action,args)}
}
test('bound scene context stays small, owner-scoped and uses actual target rather than model overrides',async()=>{
 const f=fixture(),ctx=await f.call('context',{project_id:'other',scene:99})
 assert.equal(ctx.project_id,projectId);assert.equal(ctx.scene_number,18);assert.equal(ctx.clock.frames,48)
 assert.equal(ctx.source_review,'pending_actual_pixels_and_audio');assert.equal(ctx.native_motion.delegated_session,false)
 assert(f.state.queries.some(q=>q.table==='std_projects'&&q.filters.some(([k,v])=>k==='employee_email'&&v==='owner@example.invalid')))
 assert(!JSON.stringify(ctx).includes('private-lease'))
})
test('cancelled, expired and foreign execution leases cannot even discover target tools',async()=>{
 for(const patch of [{cancel_requested:true},{attempt:3},{worker_id:'other'},{lease_token:'other'},{lease_expires_at:'2000-01-01'},{state:'completed'}]){
  const f=fixture();Object.assign(f.state.row,patch)
  await assert.rejects(()=>f.call('catalog'),/소유권/);assert.equal(f.state.writes.length,0)
 }
})
test('stale source cannot write effects; valid effect uses the atomic request and exact project/scene version fence',async()=>{
 const f=fixture(),ctx=await f.call('context'),choice={kind:'direction',id:'local_glow',x:.4,y:.3,at:.6,note:'실제 등잔의 짧은 밝기 변화'}
 await assert.rejects(()=>f.call('execute',{tool:'ae_effect',expected:'old',inputs:{choice}}),/변경/)
 assert.equal(f.state.writes.length,0)
 const result=await f.call('execute',{tool:'ae_effect',expected:ctx.revision,inputs:{choice},operation_id:'light'})
 assert.equal(result.state,'complete');assert.notEqual(result.context.revision,ctx.revision)
 const args=f.state.writes[0].args
 assert.equal(args.p_request,requestId);assert.equal(args.p_lease,'private-lease');assert.equal(args.p_attempt,2)
 assert.equal(args.p_scene_updated_at,'scene-1');assert.equal(args.p_project_updated_at,'project-1')
 assert.equal(args.p_value.id,'local_glow');assert.equal(args.p_value.note,choice.note)
})
test('AE lost acknowledgement recovers only exact request/attempt/step queue and never resubmits',async()=>{
 const f=fixture();f.state.assets.push({id:'job-id',project_id:projectId,scene_number:18,metadata:{kind:'wuxia_scene_ae',state:'ready',result:{sha256:'a'.repeat(64),gcs_path:'actual/result.mp4'}}})
 const result=await f.call('poll',{tool:'ae_render',expected:'prior-source-version',operation_id:'render',previous:null})
 assert.equal(result.state,'complete');assert.equal(result.result.job_id,'job-id');assert.equal(result.context_changed,true)
 assert.equal(result.context,undefined);assert.equal(f.state.writes.length,0)
 const recovered=f.state.queries.find(q=>q.table==='std_project_assets'&&q.filters.some(([k])=>k==='metadata->input->scene_tool_request->>id'))
 assert(recovered.filters.some(([k,v])=>k.endsWith('attempt_id')&&v==='attempt-2'))
 assert(recovered.filters.some(([k,v])=>k.endsWith('operation_id')&&v==='render'))
})
test('a worker cannot infer an immutable Native pilot identity from the owner email',async()=>{
 const f=fixture(),ctx=await f.call('context')
 await assert.rejects(()=>f.call('execute',{tool:'motion_render',expected:ctx.revision,inputs:{}}),/인증된 시험 세션/)
 assert.equal(f.state.writes.length,0)
})
test('render download metadata requires this exact producer/attempt and project storage scope',async()=>{
 const f=fixture(),job={id:'job',project_id:projectId,scene_number:18,metadata:{kind:'wuxia_scene_ae',state:'ready',input:{scene_tool_request:{id:requestId,attempt_id:'attempt-2'}},result:{sha256:'c'.repeat(64),gcs_bucket:'fixture-bucket',gcs_path:`std-projects/${projectId}/scene-ae/job/c.mp4`}}}
 f.state.assets.push(job)
 const ref=await f.call('media',{tool:'ae_render',previous:{job_id:'job'}})
 assert.equal(ref.sha256,'c'.repeat(64));assert(!('lease_token' in ref))
 job.metadata.input.scene_tool_request.attempt_id='foreign'
 await assert.rejects(()=>f.call('media',{tool:'ae_render',previous:{job_id:'job'}}),/현재 요청/)
 job.metadata.input.scene_tool_request.attempt_id='attempt-2';job.metadata.result.gcs_path='std-projects/other/private.mp4'
 await assert.rejects(()=>f.call('media',{tool:'ae_render',previous:{job_id:'job'}}),/프로젝트/)
})
