const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path')
const load=require('./load-ts.cjs'),{aeSceneHash}=load(path.join(__dirname,'../lib/stdAeScenePreparation.ts'))
const {aeSceneRenderReviewMatches,aeSceneReviewSampleTimes,AE_RENDER_CHECKS}=load(path.join(__dirname,'../lib/stdAeSceneReview.ts'))

test('acting output cannot pass without matching actor cues and before/on/after rendered evidence',()=>{
 const sha='a'.repeat(64),tracks=[{actor:'지우',variants:[{layer_id:'base'},{layer_id:'surprise',quote:'내일 약속인데',phase:'end'}]}]
 const plan={camera:[{t:0},{t:1}],layers:[],transition:{in:'cut',out:'cut',fraction:0},dialogue_acting_plan:{contract:'dialogue_acting/v1',tracks}}
 const scene={start:10,end:15,ae_scene:{metadata:{result:{plan,plan_sha256:aeSceneHash(plan),source_sha256:sha,files:[{role:'source_preview',sha256:sha}]}}}}
 const review={passed:true,version:1,method:'sampled_actual_frames_and_decoded_final_audio',render_sha256:sha,source_sha256:sha,plan_sha256:aeSceneHash(plan),source_preview_sha256:sha,
  audio:{source_audio_id:'voice',final_audio_sha256:sha,method:'decoded_pcm_integrity_not_audio_audition',sample_rate:8000,scene_start_seconds:10,scene_end_seconds:15,correlation:1,rms_ratio:1,source_samples:40000,output_samples:40000},
  video:{fps:24,frames:120,duration:5,width:1920,height:1080},batches:[]}
 const setFrames=seconds=>{review.batches=[{seconds,frames:seconds.map(seconds=>({seconds,sha256:sha})),review:{passed:true,critical_issues:[],checks:AE_RENDER_CHECKS.map(id=>({id,passed:true,evidence:'Labeled output frame'}))}}]}
 const ordinary=aeSceneReviewSampleTimes(plan,5),audio={id:'voice',metadata:{sha256:sha}}
 setFrames(ordinary)
 assert.equal(aeSceneRenderReviewMatches(scene,audio,review,sha),false)
 review.dialogue_acting={tracks,timing_status:'bound_to_recorded_subtitles',bound_cues:[{actor:'지우',quote:'내일 약속인데',phase:'end',subtitle_start:11,subtitle_end:12,frame:48}]}
 assert.equal(aeSceneRenderReviewMatches(scene,audio,review,sha),false)
 setFrames([...ordinary,47/24,48/24,49/24])
 assert.equal(aeSceneRenderReviewMatches(scene,audio,review,sha),true)
 review.dialogue_acting.bound_cues[0].actor='민준'
 assert.equal(aeSceneRenderReviewMatches(scene,audio,review,sha),false)
 const cue=review.dialogue_acting.bound_cues[0],state=tracks[0].variants[1]
 state.offset_frames=-4;state.beat='prepare';plan.dialogue_acting_plan.style='expressive_stationary'
 scene.ae_scene.metadata.result.plan_sha256=review.plan_sha256=aeSceneHash(plan)
 Object.assign(review.dialogue_acting,{style:'expressive_stationary'})
 Object.assign(cue,{actor:'지우',offset_frames:-4,beat:'prepare',frame:44})
 assert.equal(aeSceneRenderReviewMatches(scene,audio,review,sha),false)
 setFrames([...ordinary,43/24,44/24,45/24])
 assert.equal(aeSceneRenderReviewMatches(scene,audio,review,sha),true)
 cue.offset_frames=-3
 assert.equal(aeSceneRenderReviewMatches(scene,audio,review,sha),false)
})
