const assert=require('node:assert/strict')
const rt=require('../../scripts/std_web_runtime.cjs')
const {storyNarrationClock,actionTiming}=rt.load('stdStoryNarrationClock')
const times=[6,7,6,7,6,7,7,7,7],nums=[1,2,3,3,5,6,6,7,9,9]
const rows=nums.map(scene_number=>({scene_number,text:'fixture'}))
const project={project_payload:{structure:{script_style:'story_animation_2d',scenes:times.map((s,i)=>({scene_number:i+1,visual_action:'reaction '+i,target_duration_seconds:s}))},subtitles:rows}}
const c=storyNarrationClock(project)
const ds=rows.map((_,i)=>1+i*.1)
const plan=actionTiming(c,ds,.17)
assert.deepEqual(plan.starts.map(v=>Math.round(v)),[0,6,13,19,26,32,39,46,53])
assert(Math.abs(plan.duration-60)<1e-6)
for(const i of [3,6,9])assert(Math.abs(plan.onsets[i]-plan.onsets[i-1]-ds[i-1]-.17)<1e-6)
assert.throws(()=>actionTiming(c,[1],.17))
const extra=[...ds];extra[0]=8
const long=actionTiming(c,extra,.17)
assert(long.starts[1]>8&&Math.abs(long.duration-60)<1e-6)
assert(actionTiming(c,ds.map(()=>8),.17).duration>80)
const replies=structuredClone(project)
replies.project_payload.subtitles=rows.map((r,i)=>({...r,dialogue_kind:'dialogue',dialogue_speaker:i%2?'A':'B'}))
const conversation=actionTiming(storyNarrationClock(replies),ds,.17)
for(const i of [1,2,3,5,6,7,9])assert(Math.abs(conversation.onsets[i]-conversation.onsets[i-1]-ds[i-1]-.17)<1e-6)
for(const i of [0,3,4,7,8])assert(Math.abs(conversation.starts[i]-plan.starts[i])<1e-6)
for(const [i,n] of nums.entries()){
 assert(conversation.onsets[i]>=conversation.starts[n-1])
 assert(conversation.onsets[i]+ds[i]<=(conversation.starts[n]??conversation.duration))
}
assert(Math.abs(conversation.duration-60)<1e-6)
delete project.project_payload.structure.scenes[3].visual_action
assert.equal(storyNarrationClock(project).actionSeconds,undefined)
console.log('PASS scene actions, 60s timing, silent cuts, spoken gaps, natural overflow, old contracts')
