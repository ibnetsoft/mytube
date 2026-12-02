const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript')
const load=require('./load-ts-module.cjs'),{scenePanelSource}=load('lib/stdScenePanelSource.ts'),{sceneVideoSourceProject}=load('lib/stdSceneVideoSource.ts')
const id='00000000-0000-4000-8000-000000000001',sha='a'.repeat(64)
function fixture(){
 const cut={scene_number:1,cut_id:'C1',metadata:{cowork_image_asset:{sha256:sha,gcs_bucket:'fixture',gcs_path:'one.png'}}}
 const project={id,project_payload:{structure:{image_style:'wuxia_webtoon',scenes:[cut]}}},scene={id:'scene',project_id:id,scene_number:1,metadata:{}}
 const review={contract:'wuxia_anatomy_review/v1',passed:true,decision:'passed',scene_id:'C1',source_sha256:sha,gcs_bucket:'fixture',gcs_path:'one.png',
  pixel_evidence:{source_sha256:sha,observations:['Visible shoulders, wrists and hand continuity checked in source pixels']},
  checks:Object.fromEntries(['head_neck','torso','shoulders_arms','wrists_hands_digits','pelvis_legs_knees','ankles_feet','left_right','prop_axis'].map(k=>[k,true]))}
 const receipt={id:'receipt',project_id:id,scene_number:1,asset_type:'other',mime_type:'application/vnd.air.scene-video-source-review+json',status:'assigned',metadata:{kind:'scene_video_source_review',review}}
 let writes=0
 const from=table=>{
  let rows=table==='std_project_scenes'?[scene]:[receipt]
  const q={select:()=>q,eq:(k,v)=>{rows=rows.filter(r=>r[k]===v);return q},in:(k,v)=>{rows=rows.filter(r=>v.includes(r[k]));return q},
   or:value=>{assert.equal(value,'asset_type.eq.image,mime_type.eq.application/vnd.air.scene-video-source-review+json');rows=rows.filter(r=>r.asset_type==='image'||r.mime_type===receipt.mime_type);return q},
   order:()=>q,limit:()=>q,maybeSingle:async()=>({data:rows[0]||null}),then:(a,b)=>Promise.resolve({data:rows}).then(a,b),insert:()=>{writes++;throw Error('Unexpected mutation')}}
  return q
 }
 const modules={'next/server':{NextResponse:{json:(v,o)=>Response.json(v,o)}},'@/lib/stdWeb':{requireStdUser:async()=>({ok:true,requester:{email:'owner'}})},
  '@/lib/supabaseAdmin':{supabaseAdmin:{from,rpc:async(_n,args)=>{assert.equal(args.p_owner,'owner');assert.deepEqual(args.p_numbers,[1]);return{data:project}}}},
  '@/lib/stdScenePanelSource':{scenePanelSource},'@/lib/stdSceneVideoSource':{sceneVideoSourceProject}}
 const route={};new Function('exports','require',ts.transpile(fs.readFileSync('app/api/std/projects/[projectId]/video-source/route.ts','utf8'),{module:1,target:9}))(route,name=>modules[name]||require(name))
 return{cut,review,receipt,get:()=>route.GET(new Request('https://fixture/video-source?scene=1'),{params:{projectId:id}}),writes:()=>writes}
}
test('video source reads a stored pixel-review receipt without a scene metadata copy or generation',async()=>{
 const f=fixture(),response=await f.get();assert.equal(response.status,200);assert.match((await response.json()).image_url,/path=one.png/);assert.equal(f.writes(),0)
})
test('stored receipts cannot approve changed, excluded, uncertain or foreign source artwork',async()=>{
 for(const change of [f=>f.review.source_sha256='b'.repeat(64),f=>f.cut.image_use_status='excluded',f=>f.review.checks.left_right=false,f=>f.receipt.project_id='other']){
  const f=fixture();change(f);assert.equal((await f.get()).status,422);assert.equal(f.writes(),0)
 }
})
