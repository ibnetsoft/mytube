const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const {sceneToolSourceProject,assertSceneToolArtwork}=load('lib/stdSceneToolSource.ts')
const {defaultMotionDraft,motionScene}=load('lib/stdMotionStudio.ts')
test('artwork recomposition changes only frozen selected scene source and preserves editor state',()=>{
 const p={project_payload:{subtitles:['preserved'],render_settings:{other:1,motion:{...defaultMotionDraft(),enabled:true,scenes:{1:{...motionScene(),direction:'preserved'},2:{...motionScene(),source:'video'}}}}}}
 const before=JSON.stringify(p),next=sceneToolSourceProject(p,[1],'scene_image')
 assert.equal(JSON.stringify(p),before);assert.equal(next.project_payload.render_settings.motion.scenes[1].source,'image')
 assert.equal(next.project_payload.render_settings.motion.scenes[1].direction,'preserved');assert.equal(next.project_payload.render_settings.motion.scenes[2].source,'video')
 assert.equal(sceneToolSourceProject(p,[1]),p)
 assert.equal(sceneToolSourceProject({project_payload:{}},[1],'scene_image').project_payload.render_settings.motion.scenes[1].source,'image')
})
test('recomposition refuses a different image or unbound SHA instead of silently taking a candidate',()=>{
 const scene=[{scene_number:1,metadata:{image_asset_id:'reviewed',source_image_sha256:'approved-sha'}}]
 const output=[{number:1,source_kind:'image',source:{id:'reviewed',metadata:{sha256:'approved-sha'}}}]
 assert.doesNotThrow(()=>assertSceneToolArtwork(output,scene,[1],'scene_image'))
 output[0].source.id='other';assert.throws(()=>assertSceneToolArtwork(output,scene,[1],'scene_image'))
 output[0].source.id='reviewed';output[0].source.metadata.sha256='other';assert.throws(()=>assertSceneToolArtwork(output,scene,[1],'scene_image'))
})
