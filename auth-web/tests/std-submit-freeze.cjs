const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),load=require('./load-ts-module.cjs');
// Submission now freezes one manifest in register_std_pipeline, rather than
// separate project/submission/legacy-mouth writes. Execute that real wrapper.
function fixture({rpcError=false}={}) {
 const events=[],project={id:'p',employee_email:'owner@test',status:'in_progress',submitted_at:null,updated_at:'old',project_payload:{},progress_payload:{}};
 const scenes=[{scene_number:19}],assets=[{id:'image',asset_type:'image',scene_number:19,status:'assigned',metadata:{gcs_path:'image.png'}},{id:'audio',asset_type:'audio',status:'assigned',metadata:{gcs_path:'audio.mp3'}},{id:'thumb',asset_type:'thumbnail',status:'assigned',metadata:{gcs_path:'thumb.png'}}];
 let frozen=null;
 const db={from(table){let patch=null;const q={select:()=>q,eq:()=>q,order:()=>q,update:v=>{patch=v;return q},maybeSingle:async()=>{if(patch){Object.assign(project,patch);events.push('payload')}return {data:project,error:null}},then(resolve){resolve({data:table==='std_project_scenes'?scenes:[],error:null})}};return q},async rpc(name,args){
  assert.equal(name,'register_std_pipeline');assert.equal(args.p_project_id,'p');assert.equal(args.p_user_id,'user');assert.equal(args.p_updated_at,project.updated_at);
  assert.equal(args.p_manifest.version,2);assert.equal(args.p_manifest.project.project_payload.ae_mouth.enabled,true);assert.equal(args.p_hash,require('crypto').createHash('sha256').update(JSON.stringify(args.p_manifest)).digest('hex'));
  assert.equal(project.submitted_at,null,'no partial submission before atomic RPC');
  if(rpcError)return {error:new Error('Project changed; save and submit again')};
  frozen=args.p_manifest;project.submitted_at='2026-12-05T00:00:00Z';project.status='review_requested';events.push('atomic-freeze');return {data:{job_id:args.p_job_id,run_id:args.p_run_id,submitted_at:project.submitted_at}};
 }};
 const pipeline={};new Function('exports','require',ts.transpile(fs.readFileSync('lib/stdSubmissionPipeline.ts','utf8'),{module:1,target:9}))(pipeline,id=>{
  if(id==='crypto')return require('crypto');if(id.includes('supabaseAdmin'))return {supabaseAdmin:db};
  if(id.includes('stdAeMouth'))return {aeMouthInput:()=>({input:{scenes:[]},fingerprint:'finger'}),currentAeMouthJob:()=>null};
  return load('lib/'+id.split('/').pop()+'.ts');
 });
 const out={};new Function('exports','require',ts.transpile(fs.readFileSync('app/api/std/projects/[projectId]/submit/route.ts','utf8'),{module:1,target:9}))(out,id=>{
  if(id==='next/server')return {NextResponse:{json:(body,opt)=>({body,status:opt?.status||200})}};
  if(id.includes('supabaseAdmin'))return {supabaseAdmin:db};
  if(id.includes('stdWeb'))return {requireStdUser:async()=>({ok:true,requester:{email:'owner@test',user:{id:'user'}}})};
  if(id.includes('stdProjectAssets'))return {loadStdProjectAssets:async()=>({data:assets,error:null})};
  if(id.includes('stdRenderQueue'))return {ensureStdGeneratedSceneAssetsArchived:async(p,s,a)=>a,enqueueStdProjectRender:()=>assert.fail('unfrozen final render')};
  if(id.includes('stdLegacySync'))return {};
  if(id.includes('stdThumbnailRender'))return {editableThumbnailError:()=>null};
  if(id.includes('stdPolicy'))return {isStdVideoPromptScene:()=>false};
  if(id.includes('stdSubmissionPipeline'))return pipeline;
  if(id.includes('stdAeMouth'))return {aeMouthApplicable:()=>true};
  if(id.includes('stdMotionAutomation'))return {motionAutomationEnabled:()=>false};
  return load('lib/'+id.split('/').pop()+'.ts');
 });
 return {events,project,assets,get frozen(){return frozen},run:()=>out.POST({}, {params:{projectId:'p'}})};
}
test('first submission is frozen atomically before asynchronous AE work is accepted',async()=>{
 const f=fixture(),r=await f.run();assert.equal(r.status,202,JSON.stringify(r.body));assert.equal(r.body.pipeline_version,2);assert.ok(r.body.submitted_at);assert.ok(r.body.job_id);assert.equal(f.project.status,'review_requested');assert.deepEqual(f.events,['payload','atomic-freeze']);
 assert.deepEqual(f.frozen.assets.map(a=>a.id),['image','audio','thumb']);f.assets[0].metadata.gcs_path='changed';assert.equal(f.frozen.assets[0].metadata.gcs_path,'image.png');
});
test('atomic submission failure never reports accepted or leaves a submission timestamp',async()=>{const f=fixture({rpcError:true}),r=await f.run();assert.equal(r.status,409);assert.match(r.body.error,/Project changed/);assert.equal(f.project.submitted_at,null);assert.equal(f.frozen,null);assert.deepEqual(f.events,['payload']);});
