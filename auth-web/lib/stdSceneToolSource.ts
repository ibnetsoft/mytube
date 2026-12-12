import {defaultMotionDraft,motionScene} from './stdMotionStudio'
/** A queued repair can recompose the scene's current artwork without changing
 * editor selection or silently reusing text already baked into a prior clip. */
export function sceneToolSourceProject(project:any,numbers:number[],choice?:string){
 if(!choice)return project
 if(choice==='air_motion_result')return project // Replaced only after normal freeze validation below.
 if(choice!=='scene_image')throw Error('지원하는 씬 소스 선택이 아닙니다.')
 const payload=project.project_payload||{},settings=payload.render_settings||{},motion=defaultMotionDraft(settings.motion)
 const scenes={...motion.scenes}
 for(const n of numbers)scenes[String(n)]={...(scenes[String(n)]||motionScene()),source:'image'}
 return {...project,project_payload:{...payload,render_settings:{...settings,motion:{...motion,scenes}}}}
}

/** Compose AE over this same request's actual verified Native output. The
 * editable toon configuration remains intact in the project and in history. */
export function sceneToolMotionOutput(frozen:any,scenes:any[],assets:any[],numbers:number[],request:{id:string;attempt:number;attempt_id:string}) {
 const result=structuredClone(frozen)
 for(const n of numbers){
  const scene=result.ordered.find((s:any)=>s.number===n),m=scenes.find(s=>Number(s.scene_number)===n)?.metadata,b=m?.air_motion_result
  const a=assets.find(a=>a.id===b?.asset_id&&Number(a.scene_number)===n&&a.project_id===frozen.audio.project_id&&['uploaded','assigned'].includes(a.status)),v=a?.metadata
  const job=assets.find(a=>a.id===b?.job_asset_id&&Number(a.scene_number)===n&&a.project_id===frozen.audio.project_id),j=job?.metadata,r=j?.scene_tool_request
  const latest=assets.filter(a=>a.metadata?.kind==='air_motion_scene_job'&&Number(a.scene_number)===n&&['uploaded','assigned'].includes(a.status)).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))||String(b.id).localeCompare(String(a.id)))[0]
  if(!scene||!b||b.isolated_only||b.transport!=='central'||v?.kind!=='air_motion_scene_video'||v.isolated_only||v.scene_applied!==true||v.output_verified!==true||v.job_asset_id!==job?.id||j?.kind!=='air_motion_scene_job'||j.state!=='complete'||j.output_verified!==true||latest?.id!==job.id
   ||r?.id!==request.id||r.attempt!==request.attempt||r.attempt_id!==request.attempt_id||v.sha256!==b.sha256||j.result?.sha256!==v.sha256||j.input?.plan_sha256!==b.plan_sha256||v.plan_sha256!==b.plan_sha256
   ||j.audio_sha256!==frozen.audio.metadata.sha256||v.receipt?.frame_count!==Math.round((scene.end-scene.start)*frozen.motion.fps))throw Error(n+'번 씬의 현재 요청에 연결된 실제 AIR Motion 영상·음성·시계를 확인하지 못했습니다.')
  delete scene.video_toon
  Object.assign(scene,{source:a,source_kind:'video',preparation:null,native_source_provenance:{asset_id:a.id,job_asset_id:job.id,sha256:v.sha256,plan_sha256:b.plan_sha256},prepared_direction:{...scene.prepared_direction,source:'video'}})
 }
 return result
}
export function assertSceneToolArtwork(ordered:any[],scenes:any[],numbers:number[],choice?:string){
 if(choice!=='scene_image')return
 for(const n of numbers){
  const frozen=ordered.find(s=>s.number===n),m=scenes.find(s=>Number(s.scene_number)===n)?.metadata
  if(frozen?.source_kind!=='image'||!m?.image_asset_id||frozen.source?.id!==m.image_asset_id||!m.source_image_sha256||frozen.source?.metadata?.sha256!==m.source_image_sha256)
   throw Error(n+'번 씬의 검토된 현재 원화 선택이 일치하지 않습니다.')
 }
}
