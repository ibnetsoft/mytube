import {createHash} from 'node:crypto'
import sharp from 'sharp'
import {compileMotionPlan,canonical} from './airMotionPlan'
import {frameLedger} from './airMotionClock'
import {freezeToonScene,requireToonAsset,toonActorAt,toonCueTime,type FrozenToon} from './stdVideoToon'

const digest=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex')
const identity=(v:string)=>{const h=digest(v);return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`}

/** Only the existing redraw/HOLD acting model is exported here. Continuous
 * parts and mouth/blink companions need their own verified Native adapter. */
export function toonMotionSchedule(f:FrozenToon,count:number) {
 if(f.scene.kind!=='stage'||!f.scene.background_asset_id||f.assets.some(a=>!['background','pose'].includes(a.role)))throw Error('AIR Motion 영상툰은 현재 검토된 배경·새 포즈 전환만 지원합니다. 입·눈·회전 부품을 생략하지 않습니다.')
 if(!Number.isSafeInteger(count)||count<1||Math.abs(f.duration-count/24)>1/48000||f.contract==='video_toon/v2'&&f.fps!==24)throw Error('영상툰의 실제 24fps 녹음 시계가 필요합니다.')
 const frames=new Set([0,count])
 for(const a of f.scene.actors)for(const c of a.cues){if(c.gesture_asset_id)throw Error('분리 부품 회전의 Native 준비가 필요합니다.');frames.add(Math.round(toonCueTime(c,f.lines,24)*24))}
 const sorted=[...frames].sort((a,b)=>a-b)
 if(sorted.some(n=>n<0||n>count))throw Error('영상툰 포즈 시각이 씬 밖입니다.')
 return sorted.slice(0,-1).map((start,i)=>({start,end:sorted[i+1],poses:f.scene.actors.map(a=>{
  const state=toonActorAt(a,f,start/24)
  return {actor:a.id,pose:state.poseId,...(state.hidden?{hidden:true}:{})}
 })}))
}

/** Exact deterministic compositing of already generated/reviewed PNG sources.
 * This creates no model artwork and records no perceptual output approval. */
export async function rasterToonState(f:FrozenToon,poses:{actor:string;pose:string;hidden?:boolean}[],files:Map<string,Buffer>,width=1920,height=1080) {
 const layers:{input:Buffer;left:number;top:number}[]=[]
 const add=async(id:string,rect:number[])=>{const asset=f.assets.find(a=>a.id===id),bytes=files.get(id);if(!asset||!bytes||digest(bytes)!==asset.sha256)throw Error('영상툰 PNG 원본 SHA가 다릅니다.')
  const im=await sharp(bytes).metadata();if(im.format!=='png'||im.width!==asset.width||im.height!==asset.height)throw Error('영상툰 PNG 크기가 다릅니다.')
  const scale=Math.min(rect[2]*width/asset.width,rect[3]*height/asset.height),w=Math.max(1,Math.round(asset.width*scale)),h=Math.max(1,Math.round(asset.height*scale)),left=Math.round(rect[0]*width+(rect[2]*width-w)/2),top=Math.round(rect[1]*height+(rect[3]*height-h)/2)
  if(left<0||top<0||left+w>width||top+h>height)throw Error('영상툰 레이어가 출력 경계를 벗어납니다.')
  layers.push({input:await sharp(bytes).resize(w,h).png().toBuffer(),left,top})}
 await add(f.scene.background_asset_id!,[0,0,1,1])
 for(const a of f.scene.actors){const pose=poses.find(v=>v.actor===a.id);if(!pose)throw Error('영상툰 인물 상태가 없습니다.');if(!pose.hidden)await add(pose.pose,a.rect)}
 return sharp({create:{width,height,channels:4,background:'#101722'}}).composite(layers).png().toBuffer()
}

export async function prepareToonMotion(input:any,records:any[],deps:{db:any;download:(v:{bucket:string;objectPath:string})=>Promise<Buffer>;upload:(v:{objectPath:string;data:Buffer;contentType:string})=>Promise<{bucket:string;path:string}>}) {
 const {projectId,frozen,pcm}=input,project=input.validation?.project,scene=frozen.ordered?.[0]
 if(!project||project.id!==projectId||frozen.ordered?.length!==1||!scene?.video_toon||frozen.motion?.fps!==24||!['16:9','9:16'].includes(frozen.motion.aspect))throw Error('현재 프로젝트의 검증된 영상툰 동결 입력이 필요합니다.')
 if(frozen.sounds?.length||frozen.sfx_cues?.length||frozen.editorial_transition_plan||scene.editor_effect_directions?.length||scene.ambient_loops?.length||scene.wuxia_timeline)throw Error('다른 선택 효과는 영상툰 Native 단계에서 생략하지 않습니다. AE 단계로 분리하세요.')
 const f:FrozenToon=scene.video_toon,expected=freezeToonScene(project,scene.number,records,frozen.subtitles,scene.start,scene.end)
 // The existing narration excerpt snaps row boundaries to actual 48kHz
 // samples. Discard only floating representation spill of the same sample.
 const sampled=(v:any)=>v?{...v,lines:v.lines.map((l:any)=>({...l,start:Math.round(l.start*48000),end:Math.round(l.end*48000)}))}:v
 if(canonical(sampled(expected))!==canonical(sampled(f)))throw Error('영상툰 원화·대사·연기 시각이 동결 후 바뀌었습니다.')
 const ledger=frameLedger([0,scene.end],pcm),count=ledger.sceneFrameCounts[0],schedule=toonMotionSchedule(f,count),fingerprint=digest(canonical({contract:'video_toon_motion_sources/v1',f,pcm,audio:frozen.audio.id,sha256:frozen.audio.metadata.sha256,aspect:frozen.motion.aspect}))
 const width=frozen.motion.aspect==='9:16'?1080:1920,height=frozen.motion.aspect==='9:16'?1920:1080,files=new Map<string,Buffer>(),sources:any[]=[]
 for(const source of f.assets){const a=requireToonAsset(records,source.id,projectId),m=a.metadata
  if(m.sha256!==source.sha256)throw Error('현재 영상툰 자산과 동결 SHA가 다릅니다.')
  const bytes=await deps.download({bucket:m.gcs_bucket,objectPath:m.gcs_path});if(digest(bytes)!==m.sha256)throw Error('저장소의 영상툰 원화 SHA가 다릅니다.');files.set(a.id,bytes);sources.push({id:a.id,sha256:m.sha256,kind:'image',width:m.width,height:m.height})}
 const derived:any[]=[],states:any[]=[],unique=new Map<string,any>()
 for(const window of schedule){const key=canonical(window.poses);let state=unique.get(key)
  if(!state){const id=identity(fingerprint+key),found=await deps.db.from('std_project_assets').select('*').eq('id',id).eq('project_id',projectId).maybeSingle();if(found.error)throw Error(found.error.message)
   if(found.data){state=found.data;if(state.metadata?.kind!=='video_toon_motion_state'||state.metadata.fingerprint!==fingerprint||canonical(state.metadata.poses)!==key)throw Error('기존 영상툰 합성 소스 연결이 다릅니다.')}
   else{const bytes=await rasterToonState(f,window.poses,files,width,height),sha256=digest(bytes),stored=await deps.upload({objectPath:`std-projects/${projectId}/air-motion/toon-states/${fingerprint}/${sha256}.png`,data:bytes,contentType:'image/png'})
    const row={id,project_id:projectId,scene_number:scene.number,asset_type:'other',status:'uploaded',file_name:`toon-state-${id}.png`,mime_type:'image/png',file_size:bytes.length,metadata:{kind:'video_toon_motion_state',contract:'video_toon_motion_sources/v1',origin:'server_composite_of_reviewed_toon_pngs',fingerprint,poses:window.poses,source_assets:f.assets.map(a=>({id:a.id,sha256:a.sha256})),width,height,sha256,storage_provider:'gcs',gcs_bucket:stored.bucket,gcs_path:stored.path,quality_review:'pending_actual_composite_review'}}
    const saved=await deps.db.from('std_project_assets').insert(row).select('*').single();if(saved.error)throw Error(saved.error.message);state=saved.data}
   unique.set(key,state);derived.push(state);sources.push({id:state.id,sha256:state.metadata.sha256,kind:'image',width,height})}
  states.push({assetId:state.id,start:window.start,end:window.end})}
 const audioContract=frozen.audio.metadata.contract==='scene_editor_recording/v1'?'scene_editor_recording/v1':'final_narration'
 const plan=await compileMotionPlan({contract:'air_motion_snapshot/v1',projectId,scope:input.scope,aspect:frozen.motion.aspect,assets:sources,cuts:[{sceneId:String(scene.number),cutId:scene.cut_id||`${scene.number}:0`,start:0,end:scene.end,assetId:states[0].assetId,motion:scene.prepared_direction,animation:{version:1,states,ambient:[],faces:[]}}],audio:{assetId:frozen.audio.id,sha256:frozen.audio.metadata.sha256,contract:audioContract,pcm},sourceContracts:[{contract:audioContract,sha256:digest(canonical(frozen.audio.metadata))},{contract:'frozen_motion_snapshot/v1',sha256:digest(canonical({frozen,derived_source_fingerprint:fingerprint}))}]})
 return {state:'prepared',plan,records:[...new Map([...records,...derived].map(a=>[a.id,a])).values()],serverCompiledToon:true}
}
