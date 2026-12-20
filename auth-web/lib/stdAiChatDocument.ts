import {isFlowAllScenes} from './stdFlowAllScenes'
import {splitTextToSingleLineChunks} from './stdSubtitles'
import {normalizeSubtitleFragments} from './stdSubtitleFragments'
import {mapVoicePerformance} from './stdVoicePerformance'

/** The authored visual document and audible speech are separate channels. Timings are plans, never recorded audio evidence. */
export function chatProjectDocument(candidate:any,settings:any){
 const scenes=candidate?.manual_workflow?.stages?.[0]?.output?.scenes
 if(!Array.isArray(scenes)||!scenes.length||scenes.length>1000)throw Error('원본 씬 목록을 확인해 주세요.')
 const texts=scenes.map((s:any)=>{if(!Array.isArray(s.spoken_blocks))throw Error('발화 목록을 확인해 주세요.');return s.spoken_blocks.map((b:any)=>{if(!['narration','dialogue'].includes(b.kind)||typeof b.text!=='string'||!b.text.trim()||b.kind==='dialogue'&&!b.speaker?.trim())throw Error('발화 원문과 화자 정보를 확인해 주세요.');return b.text}).join('\n')})
 const seconds=Math.max(scenes.length,Math.min(21600,Number(settings.shopping?.target_seconds)||Number(settings.duration_seconds)||Number(settings.duration_minutes||1)*60))
 const authored=settings.script_style==='story_animation_2d'||isFlowAllScenes(settings)||settings.shopping?.contract==='shopping_video_settings/v1'
 if(authored&&(scenes.some((s:any)=>!Number.isFinite(s.target_duration_seconds)||s.target_duration_seconds<=0)||Math.abs(scenes.reduce((n:number,s:any)=>n+s.target_duration_seconds,0)-seconds)>.1))throw Error('확정된 씬별 시간 예산이 필요합니다.')
 const weights=authored?scenes.map((s:any)=>s.target_duration_seconds):texts.map((text:string)=>Math.max(10,text.replace(/\s/g,'').length)),total=weights.reduce((a:number,b:number)=>a+b,0)
 let clock=0;const subtitles:any[]=[],durations:number[]=[]
 scenes.forEach((s:any,index:number)=>{
  const end=index===scenes.length-1?seconds:Math.round((clock+seconds*weights[index]/total)*1000)/1000
  const duration=end-clock;durations.push(duration)
  const blocks=s.spoken_blocks,weight=blocks.reduce((sum:number,b:any)=>sum+Math.max(1,b.text.length),0)
  let time=clock
  blocks.forEach((b:any,bi:number)=>{
   const stop=bi===blocks.length-1?end:time+duration*Math.max(1,b.text.length)/weight
   const chunks=splitTextToSingleLineChunks(b.text,20,{dialogue:b.kind==='dialogue'})
   let chunkTime=time;const chars=chunks.reduce((n:number,t:string)=>n+t.length,0)
   chunks.forEach((text:string,ci:number)=>{const last=ci===chunks.length-1?stop:chunkTime+(stop-time)*text.length/chars
    subtitles.push({id:`chat-${index+1}-${bi+1}-${ci+1}`,scene_number:index+1,text,start_num:chunkTime,end_num:last,start_time:String(chunkTime),end_time:String(last),timing_source:'ai_chat_planned',
     dialogue_kind:b.kind,dialogue_speaker:b.kind==='dialogue'?b.speaker:'',dialogue_override:b.kind==='dialogue',editor_speaker:{name:b.kind==='dialogue'?b.speaker:'',kind:b.kind},image_url:'',video_url:null,is_hook_zone:false})
    chunkTime=last
   });time=stop
  });clock=end
 })
 const normalized=normalizeSubtitleFragments(subtitles,20),performances=mapVoicePerformance(normalized,candidate.structure?.audio_performance)
 return {script:texts.join('\n\n'),subtitles:normalized.map((r:any,i:number)=>performances[i]?{...r,voice_performance:performances[i]}:r),scene_durations:durations,timing_source:'ai_chat_planned',duration_seconds:seconds}
}
