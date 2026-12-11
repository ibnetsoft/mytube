// Technical state-machine fixtures, never production/media evidence.
const assert=require('node:assert/strict'),rt=require('../../scripts/std_web_runtime.cjs')
const {storyAnimationDefaults}=rt.load('stdStoryAnimation'),{validatedFullProductionSettings}=rt.load('stdAiChatFullProduction')
const {supervisionHash}=rt.load('stdStorySupervision'),{advanceProductionRun}=rt.load('stdAiChatProductionRuns')
const settings=storyAnimationDefaults('Fixture topic')
assert.equal(validatedFullProductionSettings(settings).voice.strategy,'codex_supervised')
for(const patch of [{required_video_scene_count:1},{production_mode:'moving_comic'},{duration_minutes:11},{image_layer_mode:'hybrid'}])assert.throws(()=>validatedFullProductionSettings({...settings,script:{...settings.script,...patch}}))
assert.throws(()=>validatedFullProductionSettings({...settings,voice:{strategy:'audition_select',notes:''}}))
assert.equal(supervisionHash({a:1,b:{x:2,y:3}}),supervisionHash({b:{y:3,x:2},a:1}))
assert.notEqual(supervisionHash({source:'old'}),supervisionHash({source:'edited'}))
;(async()=>{
 let completed,finished=0
 const run={id:'fixture',stage:'images',scene_cursor:1,scene_count:2,plan:{settings}}
 const ports={child:async()=>null,checkpoint:async p=>{completed=p},dispatch:async()=>{throw Error('Ordinary full-frame generation must not run')},finish:async r=>{finished++;assert.equal(r.stage,'images')}}
 await advanceProductionRun(run,ports);assert.equal(finished,1);assert.equal(completed,undefined)
 await advanceProductionRun({...run,cancel_requested:true},{...ports,cancelFinishPending:async()=>true});assert.equal(completed.state,undefined);assert.equal(finished,1)
 await advanceProductionRun({...run,cancel_requested:true},{...ports,cancelFinishPending:async()=>false});assert.equal(completed.state,'cancelled')
 console.log('PASS: confirmed story settings, unchanged generic dispatcher, native handoff, canonical source hash, no premature completion, owned cancellation fixture')
})().catch(e=>{console.error(e);process.exitCode=1})
