const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const {sceneToolSourceProject,assertSceneToolArtwork}=load('lib/stdSceneToolSource.ts')
const {defaultMotionDraft,motionScene}=load('lib/stdMotionStudio.ts')
const {sceneToolMotionOutput}=load('lib/stdSceneToolSource.ts')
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
test('AE consumes only this request actual applied Native output while preserving the editable toon input',()=>{
 const request={id:'r',attempt:2,attempt_id:'attempt'},binding={asset_id:'native',job_asset_id:'job',sha256:'out',plan_sha256:'plan',transport:'central',isolated_only:false};
 const audio={project_id:'p',metadata:{sha256:'audio'}},frozen={audio,motion:{fps:24},ordered:[{number:1,start:0,end:2,source:{id:'image'},video_toon:{preserved:true},prepared_direction:{source:'image'}}]},scene=[{scene_number:1,metadata:{air_motion_result:binding}}],assets=[{id:'native',project_id:'p',scene_number:1,status:'uploaded',metadata:{kind:'air_motion_scene_video',scene_applied:true,output_verified:true,job_asset_id:'job',sha256:'out',plan_sha256:'plan',receipt:{frame_count:48}}},{id:'job',project_id:'p',scene_number:1,status:'uploaded',created_at:'2026-12-12',metadata:{kind:'air_motion_scene_job',state:'complete',output_verified:true,scene_tool_request:request,audio_sha256:'audio',input:{plan_sha256:'plan'},result:{sha256:'out'}}}];
 const out=sceneToolMotionOutput(frozen,scene,assets,[1],request);assert.equal(out.ordered[0].source.id,'native');assert.equal(out.ordered[0].source_kind,'video');assert.equal(out.ordered[0].video_toon,undefined);assert.deepEqual(frozen.ordered[0].video_toon,{preserved:true});assert.throws(()=>sceneToolMotionOutput(frozen,scene,assets,[1],{...request,attempt_id:'stale'}),/확인하지 못/);assets[1].metadata.audio_sha256='changed';assert.throws(()=>sceneToolMotionOutput(frozen,scene,assets,[1],request),/확인하지 못/)
})
