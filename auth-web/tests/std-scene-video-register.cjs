const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),crypto=require('node:crypto')
const bytes=Buffer.from('source-fixture'),sha=crypto.createHash('sha256').update(bytes).digest('hex'),jobId='00000000-0000-4000-8000-000000000007'
function fixture(){
 const job={id:jobId,project_id:'project',scene_number:2,metadata:{state:'processing',worker_token:'lease',owner_email:'owner',input:{scene_revision:'revision',source:{bucket:'source-bucket',path:'source.png',sha256:sha},aspect:'16:9'}}}
 const scene={id:'scene',scene_number:2,updated_at:'revision'},state={inserts:[],job,scene,source:true,size:100,auth:'worker-test-secret'}
 const query=table=>{const result=()=>({data:table==='std_projects'?{id:'project'}:table==='std_project_scenes'?scene:job});return{
  select(){return this},eq(){return this},in(){return this},or(){return this},order(){return this},limit(){return this},maybeSingle:async()=>result(),
  upsert(asset){state.inserts.push(asset);return Promise.resolve({})},update(){return this},then(resolve,reject){return Promise.resolve(table==='std_project_assets'?{data:[]}:{}).then(resolve,reject)}
 }}
 const modules={
        '@/lib/stdSceneVideoSource': {sceneVideoSourceProject:p=>p,withSceneVideoSourceReviews:p=>p},
  'next/server':{NextResponse:Response},'@/lib/supabaseAdmin':{supabaseAdmin:{from:query,rpc:async(_name,args)=>{assert.equal(args.p_owner,'owner');return{data:{id:'project',status:'in_progress'}}}}},
  '@/lib/stdScenePanelSource':{scenePanelSource:()=>state.source?{image:{}}:null},'@/lib/stdSceneMedia':{storageSourceForAsset:()=>({gcsBucket:'source-bucket',gcsPath:'source.png'})},
  '@/lib/gcsStorage':{downloadGcsObjectViaSignedUrl:async()=>({buffer:bytes}),getGcsObjectMetadata:async()=>({size:state.size,contentType:'video/mp4'})},
  '@/lib/stdWuxiaClips':{WUXIA_CLIP:'wuxia_state_clip/v1',validWuxiaClip:()=>true,canEditWuxiaClip:()=>true},
  '@/lib/stdSceneVideoRequests':{generationMime:'application/vnd.air.scene-video-generation+json'},
 }
 const exports={};new Function('exports','require',ts.transpile(fs.readFileSync('app/api/worker/scene-video/route.ts','utf8'),{module:1,target:9}))(exports,name=>modules[name]||require(name))
 const body={job_id:jobId,worker_token:'lease',video:{path:`std-scene-video/${jobId}/clip.mp4`,bucket:'output',size:100,width:1280,height:720,duration:5,sha256:'b'.repeat(64)},review:{passed:true,anatomy_passed:true,action_passed:true,identity_passed:true,source_sha256:sha,output_sha256:'b'.repeat(64)}}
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
