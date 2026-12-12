import {defaultMotionDraft,motionScene} from './stdMotionStudio'
/** A queued repair can recompose the scene's current artwork without changing
 * editor selection or silently reusing text already baked into a prior clip. */
export function sceneToolSourceProject(project:any,numbers:number[],choice?:string){
 if(!choice)return project
 if(choice!=='scene_image')throw Error('지원하는 씬 소스 선택이 아닙니다.')
 const payload=project.project_payload||{},settings=payload.render_settings||{},motion=defaultMotionDraft(settings.motion)
 const scenes={...motion.scenes}
 for(const n of numbers)scenes[String(n)]={...(scenes[String(n)]||motionScene()),source:'image'}
 return {...project,project_payload:{...payload,render_settings:{...settings,motion:{...motion,scenes}}}}
}
export function assertSceneToolArtwork(ordered:any[],scenes:any[],numbers:number[],choice?:string){
 if(choice!=='scene_image')return
 for(const n of numbers){
  const frozen=ordered.find(s=>s.number===n),m=scenes.find(s=>Number(s.scene_number)===n)?.metadata
  if(frozen?.source_kind!=='image'||!m?.image_asset_id||frozen.source?.id!==m.image_asset_id||!m.source_image_sha256||frozen.source?.metadata?.sha256!==m.source_image_sha256)
   throw Error(n+'번 씬의 검토된 현재 원화 선택이 일치하지 않습니다.')
 }
}
