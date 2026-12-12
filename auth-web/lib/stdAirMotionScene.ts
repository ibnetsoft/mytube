import { createHash } from 'node:crypto'
import {requireMotionPilotOwner,assertMotionPilotFrames} from './airMotionPilot'
import { connectPreparedMotion, admitMotionJob, assertMotionOutput } from './airMotionWorker'
import { canonical } from './airMotionPlan'
import { frameAt } from './airMotionClock'
import { validateSceneRecording, needsSceneRecording } from './stdSceneRecordingContract'
import {narrationExcerpt} from './stdAirMotionNarrationExcerpt'
import { sceneAeEditingEnabled } from './stdSceneAeEditing'
import { loadStdProjectAssets } from './stdProjectAssets'
import { nativeSceneSourceSelection, nativeSceneAudioSelection } from './stdSceneMedia'
import {motionStorageBucket} from './airMotionStorage'

export class SceneMotionError extends Error { constructor(message:string,public status=409,public missing:any[]=[]){super(message)} }
export type SceneMotionLocal={mode?:'central';sceneToolRequest?:{id:string;attempt:number;attempt_id:string;operation_id?:string};verifyExcerpt?:(project:any,assets:any[],parent:any,child:any,startSample:number,endSample:number)=>Promise<void>;read?:(path:string)=>Promise<Buffer>;playback?:(path:string)=>Promise<string>;capability:()=>Promise<any>;files:(project:any,assets:any[],audio:any,sourceIds?:string[])=>Promise<{dimensions:any;pcm:any}>;bundle:(plan:any,compile:any,records:any[],retryOf?:string)=>Promise<any>;submit:(input:any)=>Promise<string>;job:(id:string)=>Promise<any>;cancel:(id:string)=>Promise<any>;verify:(job:any,input:any)=>Promise<{sha256:string;path:string;storage?:{gcs_bucket:string;gcs_path:string;storage_provider:'gcs'}}>}
const KIND='air_motion_scene_job'
function selectionHash(project:any,scene:any,assets:any[]){const {air_motion_result:_,air_motion_dispatch:__,...metadata}=scene.metadata||{};return createHash('sha256').update(canonical({project:project.project_payload,scene:{id:scene.id,scene_number:scene.scene_number,metadata},assets:assets.filter(a=>![KIND,'air_motion_scene_video'].includes(a.metadata?.kind)).map(a=>({id:a.id,metadata:a.metadata})).sort((a,b)=>a.id.localeCompare(b.id))})).digest('hex')}
const stableId=(key:string)=>{const h=createHash('sha256').update(key).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`}
export function nativeStatus(job:any){
 const phase=job?.progress_message||''
 return job?.status==='COMPLETED'?'complete':job?.status==='CANCELED'?'canceled':job?.status==='FAILED'?'failed':job?.status==='QUEUED'?'queued':job?.status==='PREPARING'?'preparing':job?.status==='UPLOADING'?'verifying':/verification/.test(phase)?'verifying':'rendering'
}
/** Remove only floating representation spill at an exact 48kHz/24fps boundary.
 * PCM remains the ledger's lower bound. A real extra sample still rounds up. */
export function nativeSampleBoundary(value:number){
 const samples=value*48000,nearest=Math.round(samples)
 if(!Number.isFinite(samples)||nearest<=0||nearest%2000!==0||Math.abs(samples-nearest)>Number.EPSILON*Math.max(1,Math.abs(samples))*4)return value
 const wanted=nearest/2000,view=new DataView(new ArrayBuffer(8));let result=value
 for(let i=0;i<4&&frameAt(result)>wanted;i++){view.setFloat64(0,result);view.setBigUint64(0,view.getBigUint64(0)-1n);result=view.getFloat64(0)}
 if(frameAt(result)!==wanted)throw new SceneMotionError('샘플 경계를 정규화하지 못했습니다.')
 return result
}
/** Translate the existing frozen camera, never introduce an unselected motion. */
export function nativeFrozenSnapshot(frozen:any){
 const f=structuredClone(frozen)
 f.ordered=f.ordered.map((s:any)=>{
  s.start=nativeSampleBoundary(s.start);s.end=nativeSampleBoundary(s.end)
  if(!s.editor_image_motion)return s
  const {from,to}=s.editor_image_motion
  const key=(p:any,t:number)=>{if(![p?.x,p?.y,p?.scale].every(Number.isFinite)||p.scale<=0)throw new SceneMotionError('저장된 카메라 좌표를 확인해 주세요.');return {t,x:.5-p.x/(100*p.scale),y:.5-p.y/(100*p.scale),scale:p.scale,rotation:0,opacity:100}}
  // Dense samples preserve the saved cosine clock in the existing linear key contract.
  const keys=Array.from({length:25},(_,i)=>{const t=i/24,u=(1-Math.cos(Math.PI*t))/2;return key({x:from.x+(to.x-from.x)*u,y:from.y+(to.y-from.y)*u,scale:from.scale+(to.scale-from.scale)*u},t)})
  s.prepared_direction={...s.prepared_direction,keys};delete s.editor_image_motion;return s
 });return f
}
/** An exported native PSD layer handoff replaces only AE-specific preparation.
 * Canonical layer bounds, evidence, PNG SHA and source bindings are still validated by the existing compiler. */
export function nativePsdSources(projectId:string,assets:any[],scope:ReadonlySet<number>,scenes:any[]){
 const result=new Map<number,{id:string;sha256:string}>()
 for(const r of assets){
  const m=r.metadata,p=m?.result?.air_motion_prepared,n=Number(r.scene_number)
  if(r.project_id!==projectId||!scope.has(n)||!['uploaded','assigned'].includes(r.status)||m?.enabled===false||!['prepared','approved'].includes(m?.state)||!Array.isArray(p?.bindings)||!p.bindings.length)continue
  const scene=scenes.find(v=>Number(v.scene_number)===n)
  if(m.cut_id!==(scene?.metadata?.cut_id||scene?.cut_id||`${n}:0`))throw new SceneMotionError('PSD 레이어 handoff의 cut identity가 다릅니다.')
  const source=p.assets?.find((a:any)=>a.kind==='psd'&&a.sha256===m.source_sha256&&assets.some(v=>v.id===a.id&&v.project_id===projectId&&Number(v.scene_number)===n&&v.asset_type==='original'&&/\.psd$/i.test(v.file_name||'')&&['uploaded','assigned'].includes(v.status)&&v.metadata?.sha256===a.sha256))
  if(!source||p.bindings.some((b:any)=>b.sourceId!==source.id))throw new SceneMotionError('PSD 레이어 handoff와 기준 원화 SHA가 다릅니다.')
  if(result.has(n))throw new SceneMotionError('PSD 레이어 handoff가 중복됩니다.')
  result.set(n,{id:source.id,sha256:source.sha256})
 }
 return result
}
export function createSceneMotionService(db:any,local:SceneMotionLocal,freeze:(...args:any[])=>Promise<any>){
 async function save(row:any,metadata:any){const q=await db.from('std_project_assets').update({metadata}).eq('id',row.id).eq('project_id',row.project_id).select('*').single();if(q.error)throw new SceneMotionError('작업 상태를 저장하지 못했습니다.',503);return q.data}
 async function rows(id:string){const a=await loadStdProjectAssets(db,id,'*');if(a.error)throw new SceneMotionError('씬 자산을 읽지 못했습니다.',503);return a.data||[]}
 async function owned(id:string,email:string){const q=await db.from('std_projects').select('*').eq('id',id).eq('employee_email',email).maybeSingle();if(q.error)throw new SceneMotionError('프로젝트를 읽지 못했습니다.',503);if(!q.data||['canceled','cancelled'].includes(q.data.status))throw new SceneMotionError('프로젝트를 찾을 수 없습니다.',404);return q.data}
 async function latest(id:string,n:number){return (await rows(id)).filter((a:any)=>a.scene_number===n&&a.metadata?.kind===KIND).sort((a:any,b:any)=>String(b.created_at).localeCompare(String(a.created_at)))[0]}
 async function update(row:any){
  if(!row?.metadata?.worker_job_id)return row
  const job=await local.job(row.metadata.worker_job_id)
  if(job.payload?.project_id!==row.project_id||job.payload?.plan_sha256!==row.metadata.input.plan_sha256||job.payload?.bundle_sha256!==row.metadata.input.bundle_sha256)throw new SceneMotionError('Worker 작업의 프로젝트·Plan 연결이 다릅니다.')
  const state=nativeStatus(job),metadata={...row.metadata,state,error:job.error_message||null,progress:job.progress||0}
  if(state==='complete'){
   assertMotionOutput(job.payload.native_result,row.metadata.input)
   const checked=await local.verify(job,row.metadata.input),receipt=job.payload.native_result
   if(receipt.mp4_sha256!==checked.sha256)throw new SceneMotionError('실제 MP4 SHA가 receipt와 다릅니다.')
   if(canonical(receipt.source_assets)!==canonical(row.metadata.source_assets)||canonical(receipt.cuts)!==canonical(row.metadata.cuts)||receipt.pcm_sha256!==row.metadata.pcm_sha256)throw new SceneMotionError('출력 원화·씬·음성 증명이 현재 작업과 다릅니다.')
   metadata.result={receipt,sha256:checked.sha256,local_path:checked.path,...(checked.storage?{storage:checked.storage}:{})};metadata.output_verified=true
  }
  return save(row,metadata)
 }
 function view(row:any){return row?{id:row.id,state:row.metadata.state,progress:row.metadata.progress||0,error:row.metadata.error||null,output:row.metadata.output_verified===true?row.metadata.video_asset_id||null:null}:null}
 async function handle({projectId,email,scene,action,assetId,jobId}: {projectId:string;email:string;scene?:number;action:string;assetId?:string;jobId?:string}){
  const project=await owned(projectId,email)
  const pilot=local.mode==='central'?await requireMotionPilotOwner(db,projectId,email,undefined,['cancel','status'].includes(action)):null
  if(action==='options')return {enabled:true,renderer:'air_worker_canvas_ffmpeg',transport:local.mode||'isolated',capability:await local.capability()}
  if(!Number.isSafeInteger(scene)||scene!<1)throw new SceneMotionError('씬 번호를 확인해 주세요.',400)
  if(['prepare','render','retry','apply'].includes(action)){
   if(!sceneAeEditingEnabled(project)||project.status==='approved')throw new SceneMotionError('현재 프로젝트 상태에서는 씬 제작을 변경할 수 없습니다.')
   if(project.status==='review_requested'){const completed=await db.rpc('std_has_completed_scene_delivery',{p_project_id:projectId});if(completed.error||completed.data!==true)throw new SceneMotionError('기존 씬 제작 잠금을 확인해 주세요.')}
  }
  const n=scene!,q=await db.from('std_project_scenes').select('*').eq('project_id',projectId).eq('scene_number',n).maybeSingle();if(q.error||!q.data)throw new SceneMotionError('씬을 찾을 수 없습니다.',404)
  if(['status','cancel','result','apply'].includes(action)){
   let row
   if(assetId&&action==='result'){
    const assets=await rows(projectId),video=assets.find((a:any)=>a.id===assetId&&a.scene_number===n&&a.metadata?.kind==='air_motion_scene_video')
    row=video&&assets.find((a:any)=>a.id===video.metadata.job_asset_id&&a.scene_number===n&&a.metadata?.kind===KIND)
    if(!row)throw new SceneMotionError('영상 자산을 찾을 수 없습니다.',404)
   }else row=await latest(projectId,n)
   if(jobId&&row?.id!==jobId)throw new SceneMotionError('다른 Motion 작업이 선택됐습니다. 요청한 작업만 확인하거나 적용하세요.')
   if(!row){if(action==='result')throw new SceneMotionError('완료된 영상이 없습니다.',404);return {job:null}}
   row=await update(row) // Validate Worker ownership and input identity before even cancellation.
   if(action==='cancel'&&row.metadata.worker_job_id&&['queued','preparing','rendering','verifying'].includes(row.metadata.state)){await local.cancel(row.metadata.worker_job_id);row=await update(row)}
   if(row.metadata.output_verified===true&&!row.metadata.video_asset_id){
    const id=stableId(row.id+':video'),video={id,project_id:projectId,scene_number:n,asset_type:'video',status:'uploaded',file_name:`scene_${n}_air_motion.mp4`,mime_type:'video/mp4',metadata:{...(row.metadata.air_motion_pilot?{air_motion_pilot:row.metadata.air_motion_pilot}:{}),kind:'air_motion_scene_video',renderer:'air_worker_canvas_ffmpeg',isolated_only:local.mode!=='central',...(local.mode==='central'?{transport:'central',storage_bucket:motionStorageBucket(),storage_path:row.metadata.result.local_path,...row.metadata.result.storage}:{}),job_asset_id:row.id,sha256:row.metadata.result.sha256,source_assets:row.metadata.source_assets,plan_sha256:row.metadata.input.plan_sha256,receipt:row.metadata.result.receipt,quality_review:'pending_actual_review',scene_applied:false,output_verified:true,url:`/api/std/projects/${projectId}/air-motion?action=result&scene=${n}&asset=${id}`}}
    const insert=await db.from('std_project_assets').insert(video);if(insert.error&&insert.error.code!=='23505')throw new SceneMotionError('영상 자산 등록에 실패했습니다.',503)
    const existing=await db.from('std_project_assets').select('*').eq('id',id).eq('project_id',projectId).single()
    if(existing.error||existing.data?.metadata?.job_asset_id!==row.id||existing.data?.metadata?.sha256!==row.metadata.result.sha256)throw new SceneMotionError('기존 결과 영상 identity가 다릅니다.')
    row=await save(row,{...row.metadata,video_asset_id:id})
   }
   if(action==='apply'){
    if(row.metadata.selection_sha256!==selectionHash(project,q.data,await rows(projectId)))throw new SceneMotionError('원화·음성 또는 씬 설정이 변경되었습니다. 현재 설정으로 다시 제작해 주세요.')
    if(!row.metadata.output_verified||!row.metadata.video_asset_id)throw new SceneMotionError('실제 영상 검증이 끝난 뒤 적용해 주세요.')
    // A separate explicit choice, preserving any approved/AE clip and settings.
    const binding={asset_id:row.metadata.video_asset_id,job_asset_id:row.id,plan_sha256:row.metadata.input.plan_sha256,sha256:row.metadata.result.sha256,isolated_only:local.mode!=='central',...(local.mode==='central'?{transport:'central',audio_selection:nativeSceneAudioSelection(project,q.data,await rows(projectId))}:{}),source_selection:nativeSceneSourceSelection(q.data,await rows(projectId),projectId)}
    const bound=await db.from('std_project_scenes').update({metadata:{...q.data.metadata,air_motion_result:binding}}).eq('id',q.data.id).eq('project_id',projectId).eq('updated_at',q.data.updated_at).select('id').maybeSingle()
    if(bound.error||!bound.data)throw new SceneMotionError('씬이 변경되었습니다. 다시 확인해 주세요.')
    const video=(await rows(projectId)).find((a:any)=>a.id===row.metadata.video_asset_id)
    if(!video)throw new SceneMotionError('연결할 영상 자산이 없습니다.')
    const applied=await db.from('std_project_assets').update({metadata:{...video.metadata,scene_applied:true}}).eq('id',video.id).eq('project_id',projectId).select('*').single()
    if(applied.error)throw new SceneMotionError('씬 영상 적용을 저장하지 못했습니다.',503)
    return {job:view(row),asset:applied.data,binding}

   }
   if(action==='result'){if(!row.metadata.output_verified)throw new SceneMotionError('완료된 영상이 없습니다.');return {job:view(row),file:row.metadata.result.local_path,sha256:row.metadata.result.sha256}}
   return {job:view(row)}
  }
  if(!['prepare','render','retry'].includes(action))throw new SceneMotionError('지원하지 않는 작업입니다.',400)
  let assets=await rows(projectId);const scope=new Set<number>([n])
  const scenes=await db.from('std_project_scenes').select('*').eq('project_id',projectId).order('scene_number');if(scenes.error)throw new SceneMotionError('씬 시간표를 읽지 못했습니다.',503)
  const sourceScenes=scenes.data.map((s:any)=>{const {air_motion_result:_,air_motion_dispatch:__,...metadata}=s.metadata||{};return {...s,metadata}})
  const psds=nativePsdSources(projectId,assets,scope,sourceScenes)
  let original:any,audio:any,projectOrigin:number|null=null
  if(needsSceneRecording(project,assets)){
   audio=assets.find((a:any)=>a.metadata?.contract==='scene_editor_recording/v1'&&Object.keys(a.metadata.scene_clocks||{}).length===1&&a.metadata.scene_clocks[String(n)])
   if(!audio)throw new SceneMotionError('선택한 씬의 확정 저장 음성이 필요합니다.',409,[{scene:n,asset:'saved_scene_recording',prepare:'기존 씬 음성 저장으로 이 씬의 확정 녹음을 저장해 주세요. 신규 TTS는 호출하지 않습니다.'}])
   const recording={audio,timeline:audio.metadata.row_timeline,clocks:audio.metadata.scene_clocks};validateSceneRecording(project,scope,recording)
   original=await freeze(project,sourceScenes,assets,scope,recording,psds)
  }else{
   // The full path performs the existing script/voice/timeline validations first.
   // Never clear the full selection or retry a conflict as a scene-only request.
   const full=await freeze(project,sourceScenes,assets,scope,undefined,psds)
   const excerpt=narrationExcerpt(project,assets,full,n)
   if(!local.verifyExcerpt)throw new SceneMotionError('이 실행 환경은 전체 녹음 발췌의 샘플 검증을 지원하지 않습니다.')
   await local.verifyExcerpt(project,assets,excerpt.parent,excerpt.child,excerpt.startSample,excerpt.endSample)
   original=excerpt.frozen;audio=excerpt.child;projectOrigin=excerpt.projectOrigin
  }
  const frozen=nativeFrozenSnapshot(original),media=await local.files(project,assets,audio,frozen.ordered.map((s:any)=>s.source.id))
  const missingSources=frozen.ordered.filter((s:any)=>!media.dimensions[s.source.id]).map((s:any)=>({scene:s.number,asset:s.source.id,prepare:'기준 원화의 SHA가 같은 격리 로컬 사본을 준비해 주세요.'}));if(missingSources.length)throw new SceneMotionError('기준 원화 준비가 필요합니다.',409,missingSources)
  const compile:any={projectId,frozen,scope:{kind:'scene_excerpt' as const,projectOrigin},dimensions:media.dimensions,pcm:media.pcm,validation:{project,scenes:sourceScenes,assets}}
  // Reverse selection check: a selected hair/cloth plan must not disappear when its handoff is absent.
  for(const s of frozen.ordered){
   const selected=assets.filter((a:any)=>a.project_id===projectId&&Number(a.scene_number)===s.number&&['uploaded','assigned'].includes(a.status)&&a.metadata?.kind==='region_motion_plan'&&a.metadata.enabled===true)
   const handoff=assets.filter((a:any)=>a.project_id===projectId&&Number(a.scene_number)===s.number&&a.metadata?.enabled!==false&&a.metadata?.cut_id===(s.cut_id||`${s.number}:0`)&&['prepared','approved'].includes(a.metadata?.state))
   for(const r of selected){const covered=handoff.some((a:any)=>{const p=a.metadata.result?.air_motion_prepared;return p?.regions?.some((region:any)=>{const source=region.sourceId===s.source.id?{sha256:s.source.metadata.sha256}:p.assets?.find((v:any)=>v.id===region.sourceId);return source?.sha256===r.metadata.input?.imageSha256&&canonical(region.regions.map((v:any)=>v.motion))===canonical(r.metadata.input.regions)})})
    if(!covered)throw new SceneMotionError('선택한 머리카락·옷감 영역의 준비 자산이 필요합니다.',409,[{scene:s.number,asset:r.id,prepare:'기존 승인 mask·clean plate·고정점과 동일한 region motion 선택을 source-bound handoff로 내보내 주세요.'}])
   }
  }
  let connected:any
  if(frozen.ordered.some((s:any)=>s.video_toon)){
   if(local.mode!=='central')throw new SceneMotionError('영상툰의 검증된 원화 전환은 인증된 중앙 AIR Motion 경로를 사용하세요.')
   const {prepareToonMotion}=await import('./stdVideoToonMotion'),gcs=await import('./gcsStorage')
   connected=await prepareToonMotion(compile,assets,{db,download:gcs.downloadGcsObject,upload:gcs.uploadGcsBuffer})
   assets=connected.records;compile.validation.assets=assets;compile.serverCompiledToonPlan=connected.plan
  }else connected=await connectPreparedMotion(compile,assets)
  if(connected.state!=='prepared')throw new SceneMotionError('선택한 효과의 준비 자산이 필요합니다.',409,connected.missing)
  const plan:Awaited<ReturnType<typeof import('./airMotionPlan').compileMotionPlan>>=connected.plan
  if(local.mode==='central'){assertMotionPilotFrames(plan.ledger.frameCount);if(plan.audio.pcm.sampleCount>60*48000)throw new SceneMotionError('초기 Motion 파일럿은 음성 포함 최대 60초입니다.')}
  const capability=await local.capability(),supported=capability.air_motion
  if(!supported||!supported.compilers?.includes(plan.compiler)||plan.requiredFeatures.some((f:string)=>!supported.features?.includes(f)))throw new SceneMotionError('이 작업을 지원하는 AIR Worker capability가 없습니다.')
  if(plan.requiredFeatures.includes('technical-fixture-only'))throw new SceneMotionError('기술 fixture Plan으로 사용자 제작을 대신할 수 없습니다.')
  if(action==='prepare')return {state:'prepared',plan,requiredFeatures:plan.requiredFeatures}
  if(assets.some((a:any)=>['wuxia_scene_ae','motion_automation'].includes(a.metadata?.kind)&&['queued','pending','processing'].includes(a.metadata.state)))throw new SceneMotionError('기존 AE 작업이 진행 중입니다. 중복 제작하지 않습니다.')
  let retryOf:string|undefined
  if(action==='retry'){
   const prior=await latest(projectId,n)
   if(!prior)throw new SceneMotionError('재시도할 기존 작업이 없습니다.');if(!prior.metadata.worker_job_id)return handle({projectId,email,scene:n,action:'render'})
   const current=await update(prior)
   if(['queued','preparing','rendering','verifying'].includes(current.metadata.state))return {job:view(current)}
   if(!['failed','canceled'].includes(current.metadata.state))throw new SceneMotionError('실패 또는 취소된 작업만 명시적으로 재시도할 수 있습니다.')
   retryOf=current.metadata.worker_job_id
  }
  const input=await local.bundle(plan,compile,assets,retryOf);await admitMotionJob(input,plan,projectId)
  const id=stableId(canonical([projectId,n,plan.planHash,input.bundle_sha256])),metadata={...(retryOf?{retry_of:retryOf}:{}),...(local.sceneToolRequest?{scene_tool_request:local.sceneToolRequest}:{}),audio_sha256:audio.metadata.sha256,...(pilot?{air_motion_pilot:pilot}:{}),selection_sha256:selectionHash(project,q.data,assets),kind:KIND,state:'queued',renderer:'air_worker_canvas_ffmpeg',input,base_source_assets:frozen.ordered.map((s:any)=>({id:s.source.id,sha256:s.source.metadata.sha256})),source_assets:plan.assets.map(a=>({id:a.id,sha256:a.sha256})),cuts:plan.cuts.map(c=>({scene_id:c.sceneId,cut_id:c.cutId,start:c.start,end:c.end})),pcm_sha256:plan.audio.pcm.sha256,output_verified:false}
  const insert=await db.from('std_project_assets').insert({id,project_id:projectId,scene_number:n,asset_type:'other',file_name:`scene_${n}_air_motion_job.json`,mime_type:'application/json',status:'uploaded',metadata})
  if(insert.error&&insert.error.code!=='23505')throw new SceneMotionError('작업 연결을 저장하지 못했습니다.',503)
  const stored=await db.from('std_project_assets').select('*').eq('id',id).eq('project_id',projectId).single();if(stored.error||canonical(stored.data?.metadata?.input)!==canonical(input))throw new SceneMotionError('기존 작업 연결이 일치하지 않습니다.')
  let row=stored.data
  // Fresh server compilation matched this exact Plan/bundle; a deliberate cache hit
  // may rebind unchanged pixels to current notes. Direct stale apply still fails.
  if(row.metadata.selection_sha256!==metadata.selection_sha256)row=await save(row,{...row.metadata,selection_sha256:metadata.selection_sha256})
  if(!row.metadata.worker_job_id){
   try{const jobId=await local.submit(input);return {job:view(await save(row,{...row.metadata,state:'queued',error:null,worker_job_id:jobId})),planHash:plan.planHash}}
   catch(error){await save(row,{...row.metadata,state:'failed',error:'Worker 접수 결과를 확인하지 못했습니다. 명시적으로 재시도해 주세요.'});throw error}
  }
  return {job:view(await update(row)),planHash:plan.planHash}
 }
 return {handle}
}
