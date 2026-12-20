const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),crypto=require('node:crypto')
const bytes=Buffer.from('source-fixture'),videoBytes=Buffer.alloc(100,42),videoSha=crypto.createHash('sha256').update(videoBytes).digest('hex'),sha=crypto.createHash('sha256').update(bytes).digest('hex'),jobId='00000000-0000-4000-8000-000000000007'
function fixture(){
 const job={id:jobId,project_id:'project',scene_number:2,metadata:{state:'processing',worker_token:'lease',owner_email:'owner',input:{scene_revision:'revision',source:{bucket:'source-bucket',path:'source.png',sha256:sha},aspect:'16:9'}}}
 const scene={id:'scene',scene_number:2,updated_at:'revision'},state={inserts:[],job,scene,source:true,size:100,auth:'worker-test-secret'}
 const query=table=>{const result=()=>({data:table==='std_projects'?{id:'project'}:table==='std_project_scenes'?scene:job});return{
  select(){return this},eq(){return this},in(){return this},gt(){this.replacements=true;return this},or(){return this},order(){return this},limit(){return this},maybeSingle:async()=>result(),
  upsert(asset){state.inserts.push(asset);return Promise.resolve({})},update(){return this},then(resolve,reject){return Promise.resolve(table==='std_project_assets'?{data:this.replacements?(state.replacements||[]):[]}:{}).then(resolve,reject)}
 }}
 const modules={
        '@/lib/stdSceneVideoSource': {sceneVideoSourceProject:p=>p,withSceneVideoSourceReviews:p=>p},
  'next/server':{NextResponse:Response},'@/lib/supabaseAdmin':{supabaseAdmin:{from:query,rpc:async(_name,args)=>{assert.equal(args.p_owner,'owner');return{data:{id:'project',status:'in_progress'}}}}},
  '@/lib/stdScenePanelSource':{scenePanelSource:()=>state.source?{image:{}}:null},'@/lib/stdSceneMedia':{storageSourceForAsset:()=>({gcsBucket:'source-bucket',gcsPath:'source.png'})},
  '@/lib/gcsStorage':{downloadGcsObjectViaSignedUrl:async({objectPath})=>({buffer:objectPath.startsWith('std-scene-video/')?videoBytes:bytes}),getGcsObjectMetadata:async()=>({size:state.size,contentType:'video/mp4'})},
  '@/lib/stdWuxiaClips':{WUXIA_CLIP:'wuxia_state_clip/v1',validWuxiaClip:()=>true,canEditWuxiaClip:()=>true},
  '@/lib/stdSceneVideoRequests':{generationMime:'application/vnd.air.scene-video-generation-flow+json',legacyGenerationMime:'application/vnd.air.scene-video-generation+json'},
 }
 const exports={};new Function('exports','require',ts.transpile(fs.readFileSync('app/api/worker/scene-video/route.ts','utf8'),{module:1,target:9}))(exports,name=>modules[name]||require(name))
 const body={job_id:jobId,worker_token:'lease',video:{path:`std-scene-video/${jobId}/clip.mp4`,bucket:'output',size:100,width:1280,height:720,duration:5,sha256:videoSha},review:{passed:true,anatomy_passed:true,action_passed:true,identity_passed:true,source_sha256:sha,output_sha256:videoSha}}
 const request=()=>exports.POST(new Request('https://fixture/api/worker/scene-video',{method:'POST',headers:{authorization:'Bearer '+state.auth},body:JSON.stringify(body)}))
 return{state,body,request}
}
test('only current leased, source-bound, checked output becomes a clip',async()=>{
 const previous=process.env.SUPABASE_SERVICE_ROLE_KEY;process.env.SUPABASE_SERVICE_ROLE_KEY='worker-test-secret'
 try{const f=fixture();assert.equal((await f.request()).status,200);assert.equal(f.state.inserts.length,1);assert.equal(f.state.inserts[0].metadata.source_sha256,sha)
  for(const change of [f=>f.state.auth='wrong',f=>f.body.worker_token='old',f=>f.state.scene.updated_at='new',f=>f.state.source=false,f=>f.body.video.path='other.mp4',f=>f.body.review.anatomy_passed=false,f=>f.state.size=99,f=>f.body.review.output_sha256='wrong']){
   const f=fixture();change(f);assert((await f.request()).status>=400);assert.equal(f.state.inserts.length,0)
  }
 }finally{if(previous===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=previous}
})
test('a newer user clip is preserved; retrying the same generation remains idempotent',async()=>{
 const previous=process.env.SUPABASE_SERVICE_ROLE_KEY;process.env.SUPABASE_SERVICE_ROLE_KEY='worker-test-secret'
 try{for(const sameJob of [false,true]){
  const f=fixture();f.state.replacements=[{id:'new-clip',metadata:{generation_job_id:sameJob?jobId:'other-job'}}]
  assert.equal((await f.request()).status,sameJob?200:409);assert.equal(f.state.inserts.length,sameJob?1:0)
 }}finally{if(previous===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=previous}
})

test('apparel registration requires face and product checks even with ordinary quality notes',async()=>{
 const old=process.env.SUPABASE_SERVICE_ROLE_KEY;process.env.SUPABASE_SERVICE_ROLE_KEY='worker-test-secret'
 try{for(const check of [null,'face_geometry_passed','product_details_passed']){
  const f=fixture();f.state.job.metadata.input.shopping_motion_policy={contract:'shopping_motion_policy/v1'}
  Object.assign(f.body.review,{face_geometry_passed:true,product_details_passed:true})
  if(check)f.body.review[check]=false
  assert.equal((await f.request()).status,check?422:200)
  assert.equal(f.state.inserts.length,check?0:1)
 }}finally{if(old===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=old}
})

test('Flow ordinary deviations are preserved truthfully, while unsafe identity/anatomy never registers',async()=>{
 const old=process.env.SUPABASE_SERVICE_ROLE_KEY;process.env.SUPABASE_SERVICE_ROLE_KEY='worker-test-secret'
 try{
  for(const unsafe of [null,'anatomy_passed','identity_passed','missing_notes','wrong_file']){
   const f=fixture();Object.assign(f.state.job.metadata.input,{provider:'flow',quality_policy:'anatomy_identity_required_quality_notes_allowed/v1'})
   Object.assign(f.body.review,{passed:false,action_passed:false,disposition:'usable_with_quality_notes',notes:['요청10마리 대신8마리가 보임. 신체와 정체성은 유지됨.']})
   if(unsafe==='missing_notes')f.body.review.notes=[]
   else if(unsafe==='wrong_file'){f.body.video.sha256='c'.repeat(64);f.body.review.output_sha256='c'.repeat(64)}
   else if(unsafe)f.body.review[unsafe]=false
   const response=await f.request();assert.equal(response.status,unsafe?422:200)
   if(!unsafe){assert.equal(f.state.inserts[0].metadata.output_review.passed,false);assert.equal(f.state.inserts[0].metadata.quality_notes.length,1)}
   else assert.equal(f.state.inserts.length,0)
  }
 }finally{if(old===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=old}
})
