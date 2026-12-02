const test=require('node:test'),assert=require('node:assert/strict'),esbuild=require('esbuild')
const code=esbuild.buildSync({stdin:{contents:"export {scenePanelSource} from './lib/stdScenePanelSource';export {withWuxiaStateClips,wuxiaClipStates} from './lib/stdWuxiaClips';export {sceneVideoSourceProject,withSceneVideoSourceReviews} from './lib/stdSceneVideoSource'",resolveDir:process.cwd()},platform:'node',format:'cjs',bundle:true,write:false}).outputFiles[0].text
const moduleValue={exports:{}};new Function('module','exports','require',code)(moduleValue,moduleValue.exports,require);const api=moduleValue.exports
function fixture(){
 const sha='a'.repeat(64),asset={sha256:sha,gcs_bucket:'fixture',gcs_path:'cut.png'}
 const cut={scene_number:25,cut_id:'C25',metadata:{cowork_image_asset:asset,pixel_review_status:'reviewed',source_review_sha256:sha}}
 const project={id:'p',project_payload:{structure:{image_style:'wuxia_webtoon',scenes:[cut]}}}
 const review={contract:'wuxia_anatomy_review/v1',passed:true,decision:'passed',scene_id:'C25',source_sha256:sha,gcs_bucket:'fixture',gcs_path:'cut.png',
  pixel_evidence:{source_sha256:sha,observations:['Actual visible joints inspected']},checks:Object.fromEntries(['head_neck','torso','shoulders_arms','wrists_hands_digits','pelvis_legs_knees','ankles_feet','left_right','prop_axis'].map(key=>[key,true]))}
 const scene={scene_number:25,metadata:{video_source_anatomy_review:review}}
 return{project,scene,review,cut,asset}
}
test('legacy storage is resolved only with source-bound explicit actual-pixel approval',()=>{
 const f=fixture();assert.equal(api.scenePanelSource(f.project,{scene_number:25,metadata:{}},[]),null)
 const source=api.scenePanelSource(f.project,f.scene,[]);assert(source);assert.equal(source.image.metadata.reviewed_source_sha256||source.image.metadata.sha256,'a'.repeat(64))
 assert.match(source.url,/bucket=fixture/)
 assert.equal(f.cut.source_image_sha256,undefined)
 for(const change of [f=>f.review.source_sha256='b'.repeat(64),f=>f.review.checks.left_right=false,f=>f.cut.image_use_status='excluded',f=>f.review.scene_id='other',f=>f.review.gcs_path='other.png']){
  const f=fixture();change(f);assert.equal(api.scenePanelSource(f.project,f.scene,[]),null)
 }
})
test('verified review receipts travel with project assets without crossing project ownership',()=>{
 const f=fixture(),receipt={id:'review',project_id:'p',scene_number:25,status:'assigned',metadata:{kind:'scene_video_source_review',review:f.review}}
 const adapted=api.withWuxiaStateClips(f.project,[receipt]);assert.equal(api.wuxiaClipStates(adapted,25).length,1)
 assert.equal(api.wuxiaClipStates(api.withWuxiaStateClips(f.project,[{...receipt,project_id:'other'}]),25).length,0)
})
