// Actual audio clock test using synthetic tones; no voice/model/media production.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process')
const rt=require('../../scripts/std_web_runtime.cjs'),ffmpeg=process.env.FFMPEG_PATH||require('ffmpeg-static')
const {joinWithSpokenGap}=rt.load('stdSpokenGap'),{storyNarrationClock,storySceneStarts}=rt.load('stdStoryNarrationClock')
const dir=path.join(rt.root,'.codex-temp/story-clock-fixture');fs.mkdirSync(dir,{recursive:true})
const pcm=Buffer.alloc(Math.round(44100*1.4)*2)
for(let i=0;i<pcm.length/2;i++){const t=i/44100;if(t>=.2&&t<.6||t>=.68&&t<1.0)pcm.writeInt16LE(Math.round(Math.sin(2*Math.PI*440*t)*8000),i*2)}
fs.writeFileSync(path.join(dir,'tone.pcm'),pcm)
execFileSync(ffmpeg,['-v','error','-y','-f','s16le','-ar','44100','-ac','1','-i',path.join(dir,'tone.pcm'),'-c:a','libmp3lame',path.join(dir,'tone.mp3')])
const clip=fs.readFileSync(path.join(dir,'tone.mp3'))
;(async()=>{
 const normal=await joinWithSpokenGap([clip,clip],.17)
 assert(Math.abs(normal.speechTimeline[1].start-normal.speechTimeline[0].end-.17)<1/44100)
 const project={project_payload:{structure:{script_style:'story_animation_2d',scenes:[1,2,3,4,5].map(scene_number=>({scene_number,target_duration_seconds:scene_number===3?2:1}))},subtitles:[{scene_number:2,text:'technical fixture'},{scene_number:4,text:'technical fixture'}]}}
 const clock=storyNarrationClock(project),joined=await joinWithSpokenGap([clip,clip],.17,clock)
 const timeline=joined.speechTimeline,starts=storySceneStarts(clock,timeline,joined.durationSeconds)
 assert(Math.abs(timeline[0].start-1)<1/44100)
 assert(Math.abs(timeline[1].start-timeline[0].end-2)<1/44100)
 assert(Math.abs(joined.durationSeconds-timeline[1].end-1)<1/44100)
 assert.equal(starts.length,5);assert(starts.every((t,i)=>i===0||t>starts[i-1]))
 assert(timeline[0].end-timeline[0].start>.79,'Internal pause was shortened')
 fs.writeFileSync(path.join(dir,'story-clock.mp3'),joined.audioBuffer)
 execFileSync(ffmpeg,['-v','error','-i',path.join(dir,'story-clock.mp3'),'-f','null','-'])
 const times=[6,7,6,7,6,7,7,7,7],numbers=[1,2,3,3,5,6,6,7,9,9]
 const actionClock=storyNarrationClock({project_payload:{structure:{script_style:'story_animation_2d',
  scenes:times.map((target_duration_seconds,i)=>({scene_number:i+1,target_duration_seconds,visual_action:'reaction'}))},
  subtitles:numbers.map(scene_number=>({scene_number,text:'fixture'}))}})
 const minute=await joinWithSpokenGap(numbers.map(()=>clip),.17,actionClock)
 assert.equal(minute.durationSeconds,60)
 assert.deepEqual(minute.actionStarts.map(Math.round),[0,6,13,19,26,32,39,46,53])
 for(const i of [3,6,9])assert(Math.abs(minute.speechTimeline[i].start-minute.speechTimeline[i-1].end-.17)<1/44100)
 const file=path.join(dir,'story-minute.mp3')
 fs.writeFileSync(file,minute.audioBuffer)
 const decoded=execFileSync(ffmpeg,['-v','error','-i',file,'-f','s16le','-ar','44100','-ac','1','-'],{maxBuffer:6000000})
 assert.equal(decoded.length,60*44100*2)
 for(const second of [19,46])assert(decoded.subarray(second*88200,(second+7)*88200).every(b=>b===0))
 console.log('PASS: actual tone decode, external silence trimming, internal pause, 0.17s spoken gap, leading/intermediate/trailing silent cuts, monotonic scene clock; technical fixture only')
})().catch(e=>{console.error(e);process.exitCode=1})
