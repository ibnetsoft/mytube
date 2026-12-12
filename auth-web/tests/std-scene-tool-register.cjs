const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto')
const {registerScene}=require('../../worker/flow_scene_register.cjs'),sha=b=>crypto.createHash('sha256').update(b).digest('hex')
function fixture(t){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'air-scene-tool-register-'))
 t.after(()=>{assert(path.resolve(directory).startsWith(path.resolve(os.tmpdir())+path.sep));assert(path.basename(directory).startsWith('air-scene-tool-register-'));fs.rmSync(directory,{recursive:true,force:true})})
 const file=path.join(directory,'technical-fixture.mp4'),bytes=Buffer.from('protocol fixture, not actual media or production review');fs.writeFileSync(file,bytes)
 const plan={contract:'scene_ae_finish/v1',project_id:'owned-project',owner_email:'owner@example.invalid',scene_number:1,direction_revision:'source-revision',producer_job_id:'own-ae-job',
  request:{id:'own-request',attempt:2,attempt_id:'attempt-2',lease_token:'private-test-lease'},source_prior_asset_id:'old-video',source_prior_sha256:'b'.repeat(64),source_image_sha256:'c'.repeat(64),scene_source_image_sha256:null,
  clock:{width:1920,height:1080,fps:24,frames:48},review_notes:'Technical fixture receipt; not artistic/media approval',source_review:{actual_frames_reviewed:true,actual_audio_reviewed:true}}
 const state={uploads:0,project:{id:plan.project_id,employee_email:plan.owner_email,status:'in_progress'},
  request:{...plan.request,owner_email:plan.owner_email,state:'working',lease_expires_at:new Date(Date.now()+60000).toISOString(),cancel_requested:false,context:{project_id:plan.project_id,scene_number:1},receipt:{draft_revision:plan.direction_revision,direction:'original user instruction'}},
  scene:{id:'scene',scene_number:1,scene_text:'unchanged words',updated_at:'scene-1',project_id:plan.project_id,metadata:{keep:'preserved',image_asset_id:'artwork',source_image_sha256:plan.source_image_sha256,video_asset_id:'old-video',director_visual_preview:{asset_id:'old-video',sha256:plan.source_prior_sha256}}},assets:[]}
 const producer={id:plan.producer_job_id,project_id:plan.project_id,scene_number:1,status:'uploaded',metadata:{kind:'wuxia_scene_ae',state:'ready',direction:state.request.receipt.direction,fingerprint:'d'.repeat(64),
  input:{motion:{fps:24},scenes:[{number:1,start:0,end:2,source:{id:'artwork',metadata:{sha256:plan.source_image_sha256}}}],scene_tool_request:{id:plan.request.id,attempt:2,attempt_id:'attempt-2',source_draft_revision:plan.direction_revision}},result:{sha256:sha(bytes)}}}
 state.assets.push(producer)
 function value(row,key){return key.replaceAll('->>','.').replaceAll('->','.').split('.').reduce((v,k)=>v?.[k],row)}
 class Q{
  constructor(table){this.table=table;this.filters=[]}select(){return this}eq(k,v){this.filters.push(r=>value(r,k)===v);return this}is(k,v){this.filters.push(r=>(value(r,k)??null)===v);return this}in(k,vs){this.filters.push(r=>vs.includes(value(r,k)));return this}
  order(){return this}limit(){return this}single(){this.one=true;return this}maybeSingle(){this.one=true;return this}update(v){this.patch=v;return this}insert(v){this.inserted=v;return this}
  async abortSignal(){let rows=this.table==='std_projects'?[state.project]:this.table==='std_ai_chat_requests'?[state.request]:this.table==='std_project_scenes'?[state.scene]:state.assets
   rows=rows.filter(r=>this.filters.every(f=>f(r)))
   if(this.inserted){state.assets.push(this.inserted);rows=[this.inserted]}
   if(this.patch)rows.forEach(r=>Object.assign(r,this.patch))
   return {data:JSON.parse(JSON.stringify(this.one?rows[0]||null:rows)),error:null}
  }
 }
 const db={from:table=>new Q(table)},gcs={uploadGcsBuffer:async()=>{state.uploads++;state.onUpload?.()},downloadGcsObject:async()=>bytes}
 const planFile=path.join(directory,'plan.json'),receiptFile=path.join(directory,'receipt.json')
 function write(){fs.writeFileSync(planFile,JSON.stringify(plan));fs.writeFileSync(receiptFile,JSON.stringify({contract:plan.contract,plan_file_sha256:sha(fs.readFileSync(planFile)),clock:plan.clock,file,sha256:sha(bytes),input_sha256:producer.metadata.fingerprint,full_decode_passed:true}))}
 write();return {state,plan,producer,write,run:()=>registerScene(planFile,receiptFile,{db,gcs})}
}
test('a completed owned AE producer proves consumed draft and registers only that new output',async t=>{
 const f=fixture(t),result=await f.run()
 assert(result.db_readback_verified&&result.storage_roundtrip_verified);assert.notEqual(result.asset_id,'old-video')
 assert.equal(f.state.scene.metadata.video_asset_id,result.asset_id);assert.equal(f.state.scene.metadata.keep,'preserved')
 assert.equal(f.state.scene.metadata.scene_ae_draft,undefined)
 assert.equal(f.state.scene.metadata.director_visual_preview.ai_chat_request_id,f.plan.request.id)
 assert.equal(f.state.scene.metadata.director_visual_preview.producer_job_id,f.plan.producer_job_id)
 const output=f.state.assets.find(a=>a.id===result.asset_id);assert.equal(output.metadata.origin,'authorized_scene_tool_ae_render');assert.equal(output.metadata.ai_chat_attempt_id,'attempt-2')
})
test('AE can preserve the selected video as its frozen source',async t=>{
 const f=fixture(t),scene=f.producer.metadata.input.scenes[0];scene.source_kind='video';scene.source={id:f.plan.source_prior_asset_id,metadata:{sha256:f.plan.source_prior_sha256}}
 assert((await f.run()).db_readback_verified)
})
test('first AE delivery uses a null source CAS and preserves the editable scene fields',async t=>{
 const f=fixture(t);delete f.state.scene.metadata.video_asset_id;delete f.state.scene.metadata.director_visual_preview;f.plan.source_prior_asset_id=null;f.plan.source_prior_sha256=null;f.write();const result=await f.run();assert.equal(f.state.scene.metadata.video_asset_id,result.asset_id);assert.equal(f.state.scene.metadata.scene_video_version_history.length,1);assert.equal(f.state.scene.metadata.keep,'preserved')
})
test('AE over a verified Native output distinguishes render input from the replaced selection',async t=>{
 const f=fixture(t),s=f.producer.metadata.input.scenes[0];f.plan.source_render_asset_id='native';f.plan.source_render_sha256='e'.repeat(64);s.source_kind='video';s.source={id:'native',metadata:{sha256:f.plan.source_render_sha256}};s.native_source_provenance={asset_id:'native',sha256:f.plan.source_render_sha256};f.state.scene.metadata.air_motion_result={asset_id:'native',sha256:f.plan.source_render_sha256};f.write();assert((await f.run()).db_readback_verified)
})
test('changed Native binding cannot register an older composited output',async t=>{
 const f=fixture(t),s=f.producer.metadata.input.scenes[0];f.plan.source_render_asset_id='native';f.plan.source_render_sha256='e'.repeat(64);s.source_kind='video';s.source={id:'native',metadata:{sha256:f.plan.source_render_sha256}};s.native_source_provenance={asset_id:'native',sha256:f.plan.source_render_sha256};f.state.scene.metadata.air_motion_result={asset_id:'new-native',sha256:f.plan.source_render_sha256};f.write();await assert.rejects(f.run,/Native source changed/);assert.equal(f.state.uploads,0)
})
for(const [name,mutate] of Object.entries({
 'foreign attempt':f=>f.producer.metadata.input.scene_tool_request.attempt_id='other',
 'foreign producer revision':f=>f.producer.metadata.input.scene_tool_request.source_draft_revision='new-revision',
 'old local preview instead of actual job output':f=>f.producer.metadata.result.sha256='e'.repeat(64),
 'unfinished producer':f=>f.producer.metadata.state='queued',
 'new user draft':f=>f.state.scene.metadata.scene_ae_draft={revision:'new-revision'},
 'cancelled execution':f=>f.state.request.cancel_requested=true,
 'changed source':f=>f.state.scene.metadata.video_asset_id='other',
 'changed artwork selection':f=>f.state.scene.metadata.image_asset_id='other-artwork',
 'changed artwork SHA':f=>f.state.scene.metadata.source_image_sha256='e'.repeat(64),
 'missing actual review':f=>{f.plan.source_review.actual_frames_reviewed=false;f.write()},
}))test('AE registration preserves work when '+name,async t=>{const f=fixture(t);mutate(f);await assert.rejects(f.run);assert.equal(f.state.uploads,0)})
test('scene edit while storage is verified cannot replace selected media',async t=>{
 const f=fixture(t);f.state.onUpload=()=>{f.state.scene.updated_at='new-user-edit'}
 await assert.rejects(f.run,/Concurrent scene edit/);assert.equal(f.state.scene.metadata.video_asset_id,'old-video')
})
