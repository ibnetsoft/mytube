const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const {validateCast,bindLines,speakerFor}=load('lib/stdBlenderCast.ts')
const cast=[{role:'은영',model:'mei_casual'},{role:'석현',model:'kenji_formal'}]
test('The scan stays pinned, opts into the full rig, and rejects unverified motion',()=>{
 const {performanceMode,captureVerified}=load('lib/stdBlenderCast.ts')
 const actor={role:'진행',model:'jun_scan'}
 assert.deepEqual(performanceMode({},[actor],48),{cinema:true,duel:false,physical:true,capture:true})
 assert.deepEqual(performanceMode({capture:true},cast,48),{cinema:false,duel:false})
 assert.throws(()=>validateCast([actor,{role:'다른 사람',model:'james_formal'}],[]))
 assert.throws(()=>validateCast([actor],[{...actor,model:'james_formal'}]))
 const settings={duel:true,cast:[actor,cast[0]]}
 const p={exchanges:[{move:'Kick',clip:'144_05.bvh',source_sample:360}],capture:{contract:'capture/v1',frames:48,motion_frames:48,
  actors:settings.cast.map(a=>({role:a.role,channels:48,registered:a.model==='jun_scan'?419:0})),credits:'CC BY 3.0'}}
 assert.equal(captureVerified(settings,p,48),true)
 for(const patch of [{motion_frames:47},{actors:[]},{credits:''},{frames:96}])
  assert.equal(captureVerified(settings,{...p,capture:{...p.capture,...patch}},48),false)
 assert.equal(captureVerified(settings,{...p,exchanges:[{move:'Kick'}]},48),false)
})
test('Paired stunt requires two actors and enough frames, legacy requests retain normal lighting',()=>{
 const {performanceMode}=load('lib/stdBlenderCast.ts')
 assert.deepEqual(performanceMode({},cast,100),{cinema:false,duel:false})
 assert.deepEqual(performanceMode({duel:true},cast,24),{cinema:true,duel:true})
 assert.deepEqual(performanceMode({duel:true,physical:true},cast,24),{cinema:true,duel:true,physical:true})
 assert.deepEqual(performanceMode({physical:true},cast,24),{cinema:false,duel:false})
 assert.throws(()=>performanceMode({duel:true},cast,23))
 assert.throws(()=>performanceMode({duel:true},cast.slice(0,1),48))
})
test('Project actors cannot change identities by injecting a web model or a file path',()=>{
 assert.deepEqual(validateCast(cast,cast),cast)
 for(const bad of [[cast[0],cast[0]],[{...cast[1],model:cast[0].model}],[{role:'a',model:'../../model.glb'}],[]])
     assert.throws(()=>validateCast(bad,cast))
})
test('Speaker edits are respected. Thoughts and offscreen narration stay silent',()=>{
 const speaker=speakerFor({text:'확인',editor_speaker:{text:'확인',name:'석현'},dialogue_speaker:'은영'})
 const lines=[{speaker,kind:'dialogue'},{speaker:'',kind:'thought'},{speaker:'',kind:'narration'}]
 assert.deepEqual(bindLines(lines,cast,false).map(l=>l.actor),['석현','',''])
 assert.deepEqual(bindLines(lines,cast,true).map(l=>l.actor),['석현','','은영'])
 assert.throws(()=>bindLines([{speaker:'unknown',kind:'dialogue'}],cast,false))
 assert.throws(()=>bindLines([{speaker:'',kind:'dialogue'}],cast,false))
})
test('Final speech binding rejects changed recording, speaker, selection and unreviewed assets',()=>{
 const {blenderSpeechIdentity,verifiedActorSpeech}=load('lib/stdBlenderSpeech.ts')
 const project={id:'p',project_payload:{subtitles:[{scene_number:1,dialogue_speaker:'은영',text:'안녕'}]}}
 const scene={id:'s',scene_number:1,metadata:{video_asset_id:'v'}}
 const audio={id:'a',metadata:{sha256:'b'.repeat(64),subtitle_timeline:[{start:0,end:1}]}}
 const sha='c'.repeat(64)
 const asset={id:'v',scene_id:'s',project_id:'p',asset_type:'video',status:'uploaded',metadata:{
    kind:'blender_scene_video',visual_review:'owner_reviewed',generation_job_id:'v',full_decode_passed:true,storage_roundtrip_verified:true,
    owner_visual_review:{output_sha256:sha},sha256:sha,review_sha256:sha,gcs_path:'std-projects/p/blender/v/'+sha+'.mp4',
    performance:{contract:'blender_cast/v1',phonetic:true,audio_id:'a',audio_sha256:audio.metadata.sha256,speech_id:blenderSpeechIdentity(project,audio,1)}}}
 const valid=()=>verifiedActorSpeech(project,scene,audio,asset)
 assert.ok(valid())
 for (const [target,key] of [[audio.metadata,'sha256'],[project.project_payload.subtitles[0],'dialogue_speaker'],[scene.metadata,'video_asset_id'],[asset.metadata,'visual_review']]){
    const old=target[key];target[key]='changed';assert.ok(!valid());target[key]=old
 }
})
