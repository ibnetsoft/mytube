import {createHash} from 'node:crypto'
import {supabaseAdmin as db} from './supabaseAdmin'
import {sceneToolCatalog} from './stdSceneToolCatalog'
import {parseSceneEffectMutation} from './stdSceneEffectChoice'
import {readSceneMotionGrant} from './stdSceneToolGrant'
import {motionSceneTimeline} from './stdRegionMotion'

type Execution={id:string;worker_id:string;lease_token:string;attempt:number}
const hash=(v:any)=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
async function read(query:any){const r=await query.abortSignal(AbortSignal.timeout(20000));if(r.error)throw Error(r.error.message);return r.data}

/** Worker-only bridge. The caller cannot supply an owner, scene, project,
 * arbitrary API path, SQL or renderer code. Every call reloads its leased target. */
export async function sceneToolRequest(execution:Execution,action:string,args:any):Promise<any> {
 const row=await read(db.from('std_ai_chat_requests').select('id,owner_email,mode,state,attempt,attempt_id,worker_id,lease_token,lease_expires_at,cancel_requested,context,receipt,action')
  .eq('id',execution.id).single())
 if(row.mode!=='scene_edit'||row.worker_id!==execution.worker_id||row.lease_token!==execution.lease_token||row.attempt!==execution.attempt||row.cancel_requested||Date.parse(row.lease_expires_at)<=Date.now()||!['checking','working','reviewing','awaiting_result'].includes(row.state))throw Error('씬 작업의 소유권·취소·실행 회차가 변경됐습니다.')
 const binding=await read(db.from('std_ai_chat_worker_owners').select('worker_id').eq('worker_id',execution.worker_id).eq('owner_email',row.owner_email).eq('enabled',true).maybeSingle())
 if(!binding)throw Error('현재 소유자의 작업자 연결이 해제됐습니다.')
 const id=row.context?.project_id,n=row.context?.scene_number,owner=row.owner_email
 if(typeof id!=='string'||!Number.isSafeInteger(n)||n<1)throw Error('실행할 프로젝트·씬을 확인할 수 없습니다.')
 const project=await read(db.from('std_projects').select('id,title,employee_email,status,updated_at,submitted_at').eq('id',id).eq('employee_email',owner).single())
 if(['canceled','cancelled'].includes(project.status))throw Error('프로젝트가 취소됐습니다.')
 if(action==='catalog')return sceneToolCatalog()
 async function context(){
  // The existing projection expands the selected project field once. No
  // repeated payload expansion or concurrent large project queries.
  const p=await read(db.rpc('std_scene_ae_project',{p_project_id:id,p_owner:owner,p_numbers:[n]}))
  if(!p)throw Error('프로젝트의 현재 씬 입력을 읽지 못했습니다.')
  const scenes=await read(db.from('std_project_scenes').select('id,scene_number,scene_text,metadata,updated_at').eq('project_id',id).in('scene_number',[n-1,n,n+1].filter(v=>v>0)).order('scene_number').limit(3))
  const s=scenes.find((v:any)=>v.scene_number===n)
  if(!s)throw Error('현재 씬을 찾을 수 없습니다.')
  const assets=await read(db.from('std_project_assets').select('id,scene_number,asset_type,status,file_name,mime_type,sha256:metadata->>sha256,kind:metadata->>kind,role:metadata->>role,character:metadata->>character,review:metadata->review,gcs_bucket:metadata->>gcs_bucket,gcs_path:metadata->>gcs_path')
   .eq('project_id',id).in('status',['uploaded','assigned']).or(`scene_number.eq.${n},metadata->>kind.eq.video_toon_library`).order('id').limit(600))
  if(assets.length===600)throw Error('씬 도구 입력 범위가 너무 큽니다. 자산 범위를 나누어 준비하세요.')
  const sourceAssets=assets.filter((a:any)=>!['wuxia_scene_ae','air_motion_scene_job','video_toon_preparation'].includes(a.kind))
  const payload=p.project_payload||{},rows=(payload.subtitles||[]).filter((r:any)=>Number(r.scene_number)===n)
  const settings=payload.render_settings||{},timeline=motionSceneTimeline(rows,n)
  const preview=s.metadata?.director_visual_preview,fps=Number(preview?.fps||settings.motion?.fps||24),duration=timeline.duration||Number(preview?.duration_seconds||0)
  const frames=Number(preview?.frames)||Math.ceil(duration*fps)
  const current=await read(db.from('std_projects').select('updated_at,status').eq('id',id).eq('employee_email',owner).single())
  if(current.updated_at!==p.updated_at)throw Error('조회 중 프로젝트가 변경됐습니다. 다시 확인하세요.')
  const revision=hash({project:current.updated_at,scenes,rows,assets:sourceAssets})
  const grant=readSceneMotionGrant(row.receipt?.motion_grant||row.action?.submitted_receipt?.motion_grant,row.id,owner)
  return {project_id:id,scene_number:n,revision,scene_text_sha256:createHash('sha256').update(String(s.scene_text||'')).digest('hex'),project_updated_at:current.updated_at,scene_updated_at:s.updated_at,
   direction_revision:row.receipt.draft_revision,direction:row.receipt.direction,scene:s,neighbors:scenes.filter((v:any)=>v.scene_number!==n),
   subtitles:rows,assets:sourceAssets,clock:{fps,frames,duration_seconds:duration,basis:preview?.frames&&preview?.sha256?'selected_video_metadata; current recording revalidated by renderer':'provisional_saved_subtitle_timing; exact recording clock required at render'},
   video_toon:settings.video_toon?{contract:settings.video_toon.contract,enabled:settings.video_toon.enabled,scene:settings.video_toon.scenes?.[String(n)]}:null,native_motion:{delegated_session:!!grant,policy:'current pilot scope and worker policy rechecked on every admission'},
   render_inputs:{ae_render:{render_direction:'선택한 실제 화면 연출만 기재. 저장된 원문 지시는 유지하고 이 문자열을 AE 실행값으로 컴파일한다.',source_choice:'기존 영상의 구워진 글자 등을 제거해 재합성할 때 scene_image를 명시하면 현재 선택 원화 ID/SHA를 검사하고 원화부터 새로 제작한다. 생략하면 기존 선택 미디어 보존. 원본 파일/선택/프로젝트 설정은 변경하지 않는다.'}},source_review:'pending_actual_pixels_and_audio'}
 }
 if(action==='context')return context()
 if(action==='media'){
  const tool=args.tool,prior=args.previous||{}
  let result:any
  if(tool==='ae_render'){
   const job=await read(db.from('std_project_assets').select('state:metadata->>state,result:metadata->result,binding:metadata->input->scene_tool_request').eq('id',prior.job_id).eq('project_id',id).eq('scene_number',n).eq('metadata->>kind','wuxia_scene_ae').single())
   if(job.state!=='ready'||job.binding?.id!==row.id||job.binding?.attempt_id!==row.attempt_id)throw Error('현재 요청의 완료 AE 출력이 아닙니다.')
   result=job.result
  }else if(tool==='motion_render'){
   const job=await read(db.from('std_project_assets').select('result:metadata->result,verified:metadata->>output_verified,worker_job_id:metadata->>worker_job_id').eq('id',prior.job?.id).eq('project_id',id).eq('scene_number',n).eq('metadata->>kind','air_motion_scene_job').single())
   const remote=await read(db.from('remote_render_queue').select('binding:metadata->scene_tool_request').eq('id',job.worker_job_id).single())
   if(job.verified!=='true'||remote.binding?.id!==row.id||remote.binding?.attempt_id!==row.attempt_id)throw Error('현재 요청의 검증된 AIR Motion 출력이 아닙니다.')
   result={...job.result,...job.result?.storage}
  }else throw Error('이 도구의 출력 다운로드를 지원하지 않습니다.')
  if(!/^[a-f0-9]{64}$/.test(result?.sha256||'')||!result.gcs_bucket||!String(result.gcs_path||'').startsWith('std-projects/'+id+'/'))throw Error('프로젝트에 연결된 실제 출력 저장소와 SHA가 없습니다.')
  return {sha256:result.sha256,gcs_bucket:result.gcs_bucket,gcs_path:result.gcs_path}
 }
 if(!['execute','poll','cancel'].includes(action)||!args||typeof args!=='object')throw Error('지원하지 않는 씬 도구 호출입니다.')
 const tool=sceneToolCatalog().tools.find(t=>t.id===args.tool)
 if(!tool||tool.executor!=='web')throw Error('이 실행 경로의 도구가 아닙니다.')
 const before=await context()
 if(action==='execute'&&args.expected!==before.revision)throw Error('계획 후 씬·원화·대사·확정 음성이 변경됐습니다. 새 편집을 보존했습니다.')
 const input=args.inputs||{},prior=args.previous||{},requestBinding={id:row.id,attempt:row.attempt,attempt_id:row.attempt_id,operation_id:args.operation_id,source_draft_revision:row.receipt.draft_revision}
 let result:any,state='complete',detail='도구 실행 확인'
 if(['ae_effect','ae_draft'].includes(tool.id)){
  if(action!=='execute')throw Error('설정 저장은 대기 작업이 아닙니다. 현재 문맥과 저장값을 확인하세요.')
  let value:any
  if(tool.id==='ae_effect'){
   value=parseSceneEffectMutation(input.choice);if(!value)throw Error('실제 연출 목록의 선택값과 시간·좌표를 확인하세요.')
  }else{
   if(Object.keys(input).some(k=>!['bubble_choices','effect_texts','whip_pan'].includes(k)))throw Error('말풍선·효과 글자·휩팬만 이 도구에서 변경할 수 있습니다.')
   const {validatedEdits}=await import('./stdSceneAeQueue')
   const edit=validatedEdits([{...input,scene:n,base:null,draft_revision:row.receipt.draft_revision}],false).get(n)!
   value=Object.fromEntries(Object.entries(edit).filter(([k,v])=>['bubble_choices','effect_texts','whip_pan'].includes(k)&&v!==undefined))
  }
  result=await read(db.rpc('std_scene_tool_commit',{p_request:row.id,p_worker:execution.worker_id,p_lease:execution.lease_token,p_attempt:execution.attempt,
   p_project_updated_at:before.project_updated_at,p_scene_updated_at:before.scene_updated_at,p_action:tool.id==='ae_effect'?'effect':'draft',p_value:value}))
  if(!result?.success)return {state:'failed',result,detail:'설정 접수 거부: '+(result?.error||'no receipt'),context:await context()}
  // The draft RPC rotates only our request's revision atomically.
  const saved=await read(db.from('std_ai_chat_requests').select('receipt').eq('id',row.id).single());row.receipt=saved.receipt
 }else if(tool.id==='panel_compose'){
  if(action!=='execute')throw Error('패널 구성 저장은 대기 작업이 아닙니다.')
  const {parseStdPanelComposition}=await import('./stdPanelComposition'),{scenePanelSource}=await import('./stdScenePanelSource')
  const p=await read(db.rpc('std_scene_ae_project',{p_project_id:id,p_owner:owner,p_numbers:[n]}))
  const {sceneAeEditingEnabled}=await import('./stdSceneAeEditing')
  if(!sceneAeEditingEnabled(p))throw Error('현재 프로젝트에서 씬 AE 편집을 사용할 수 없습니다.')
  const assets=await read(db.from('std_project_assets').select('id,project_id,scene_id,scene_number,asset_type,status,metadata,created_at').eq('project_id',id).eq('scene_number',n)
   .or('asset_type.eq.image,mime_type.eq.application/vnd.air.scene-video-source-review+json').in('status',['uploaded','assigned']).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(100))
  const plan=input.composition===null?null:parseStdPanelComposition(input.composition),source=plan?scenePanelSource(p,before.scene,assets):null
  if(plan?.caption)await (await import('./stdBrushGlyphsServer')).assertPanelCaptionGlyphs(plan.caption)
  if(plan&&(!source||source.image.id!==input.source_asset_id||source.fingerprint!==input.source_fingerprint))throw Error('검토한 패널 원화의 ID·SHA가 변경됐습니다.')
  result=await read(db.rpc('std_save_scene_panels',{p_project_id:id,p_owner:owner,p_scene:n,p_base:input.base??null,
   p_project_at:before.project_updated_at,p_scene_at:before.scene_updated_at,p_plan:plan,p_source_id:source?.image.id??null,p_fingerprint:source?.fingerprint??null}))
  if(!result?.success)throw Error('패널 구성 저장을 확인하지 못했습니다: '+(result?.error||'no receipt'))
 }else if(tool.id==='toon_scene'){
  if(action!=='execute')throw Error('씬 구성 저장은 대기 작업이 아닙니다.')
  const {toonContext,saveVideoToon}=await import('./stdVideoToonServer'),ctx=await toonContext(id,owner)
  if(!ctx.project.project_payload?.render_settings?.video_toon?.enabled)throw Error('활성화된 2D 영상툰 구성에서만 현재 씬을 편집합니다. 기존 제작 유형은 보존됩니다.')
  const draft=structuredClone(ctx.project.project_payload.render_settings.video_toon)
  draft.scenes[String(n)]=input.scene
  result=await saveVideoToon(ctx,draft,before.project_updated_at)
 }else if(tool.id==='toon_prepare'){
  const {toonContext}=await import('./stdVideoToonServer'),{queueToonPreparation,cancelToonPreparation}=await import('./stdVideoToonPreparation')
  if(action==='execute'){
   const ctx=await toonContext(id,owner),profile=await read(db.from('profiles').select('id').eq('email',owner).single())
   result={job_id:(await queueToonPreparation(ctx,n,input.direction||row.receipt.direction,before.project_updated_at,profile.id,requestBinding)).id};state='waiting'
  }else{
   if(!prior.job_id){
    const recovered=await read(db.from('std_project_assets').select('id').eq('project_id',id).eq('scene_number',n).eq('metadata->>kind','video_toon_preparation')
     .eq('metadata->scene_tool_request->>id',row.id).eq('metadata->scene_tool_request->>attempt_id',row.attempt_id).eq('metadata->scene_tool_request->>operation_id',args.operation_id).limit(2))
    if(recovered.length!==1)throw Error('기존 준비 작업 접수 결과를 확정하지 못했습니다. 중복 제출하지 않습니다.');prior.job_id=recovered[0].id
   }
   const job=await read(db.from('std_project_assets').select('id,scene_number,kind:metadata->>kind,state:metadata->>state,error:metadata->>error,progress:metadata->>progress,applied_updated_at:metadata->>applied_updated_at').eq('id',prior.job_id).eq('project_id',id).eq('scene_number',n).single())
   if(job.kind!=='video_toon_preparation')throw Error('다른 종류의 준비 작업입니다.')
   if(action==='cancel'){await cancelToonPreparation(await toonContext(id,owner),job.id);state='canceled'}
   else state=job.state==='applied'?'complete':['failed','needs_repair','stale','canceled'].includes(job.state)?'failed':'waiting'
   result={...prior,...job};detail=job.error||job.progress||job.state
  }
 }else if(tool.id.startsWith('motion_')){
  const cleanup=action!=='execute',grant=readSceneMotionGrant(row.receipt?.motion_grant||row.action?.submitted_receipt?.motion_grant,row.id,owner)
  if(!grant)throw Error('AIR Motion의 인증된 시험 세션 위임이 없습니다. 해당 계정으로 로그인한 웹 채팅의 새 요청이 필요합니다.')
  const {requireMotionPilotOwner}=await import('./airMotionPilot'),{createSceneMotionCentral}=await import('./stdAirMotionCentral')
  const {createSceneMotionService}=await import('./stdAirMotionScene'),{freezeMotionCuts}=await import('./stdMotionAutomation')
  await requireMotionPilotOwner(db,id,owner,grant.user_id,cleanup)
  const service=createSceneMotionService(db,createSceneMotionCentral(db,cleanup,requestBinding),freezeMotionCuts)
  const op=action==='cancel'?'cancel':action==='poll'?'status':tool.id.slice(7)
  const expectedJob=prior.job?.id||(args.dependencies||[]).find((v:any)=>v.tool==='motion_render')?.result?.job?.id
  if(op==='apply'&&!expectedJob)throw Error('이 계획에서 완료한 AIR Motion 작업 ID가 필요합니다.')
  result=await service.handle({projectId:id,email:owner,scene:n,action:op,jobId:expectedJob})
  if(result.error||result.state==='preparation_required')throw Error(result.error||JSON.stringify(result.missing))
  const job=result.job
  if(job?.state==='failed'||job?.state==='canceled'){state=job.state;detail=job.error||job.state}
  else if(op==='render'||action==='poll')state=job?.state==='complete'?'complete':'waiting'
  if(job?.state==='complete'){
   const output=await read(db.from('std_project_assets').select('result:metadata->result').eq('id',job.id).eq('project_id',id).eq('scene_number',n).single())
   result={...result,rendered_output:output.result}
  }
 }else if(tool.id==='ae_render'){
  if(action==='execute'){
   if(Object.keys(input).some(k=>!['render_direction','source_choice'].includes(k))||input.source_choice!==undefined&&!['scene_image','air_motion_result'].includes(input.source_choice)||input.render_direction!==undefined&&(typeof input.render_direction!=='string'||!input.render_direction.trim()||input.render_direction.length>8000))throw Error('AE 실행 연출 입력을 확인하세요.')
   const {submitSceneAe}=await import('./stdSceneAeQueue')
   const history=await read(db.rpc('std_scene_ae_history',{p_project_id:id,p_numbers:[n]})),base=(history.latest||[]).find((j:any)=>j.scene_number===n)?.id||null
   if(before.scene.metadata?.scene_ae_draft?.revision!==row.receipt.draft_revision)throw Error('현재 채팅 요청에 저장된 연출 초안이 변경됐습니다.')
   const accepted=await submitSceneAe(id,owner,[{scene:n,base,draft_revision:row.receipt.draft_revision,request_render:true}],{...requestBinding,...(input.render_direction?{render_direction:input.render_direction.trim()}:{}),...(input.source_choice?{source_choice:input.source_choice}:{})})
   const after=await read(db.rpc('std_scene_ae_history',{p_project_id:id,p_numbers:[n]})),job=(after.latest||[]).find((j:any)=>j.scene_number===n)
   if(!accepted.success||!job?.id)throw Error('AE 큐 접수를 확인하지 못했습니다.')
   result={job_id:job.id};state='waiting'
  }else{
   if(action==='cancel')throw Error('AE 작업 취소는 기존 워커의 실제 종료 확인 경로를 사용하세요. 실행 중 작업을 완료 처리하지 않습니다.')
   if(!prior.job_id){
    const recovered=await read(db.from('std_project_assets').select('id').eq('project_id',id).eq('scene_number',n).eq('metadata->>kind','wuxia_scene_ae')
     .eq('metadata->input->scene_tool_request->>id',row.id).eq('metadata->input->scene_tool_request->>attempt_id',row.attempt_id).eq('metadata->input->scene_tool_request->>operation_id',args.operation_id).limit(2))
    if(recovered.length!==1)throw Error('기존 AE 큐 접수 결과를 확정하지 못했습니다. 중복 제출하지 않습니다.');prior.job_id=recovered[0].id
   }
   const job=await read(db.from('std_project_assets').select('id,kind:metadata->>kind,state:metadata->>state,error:metadata->>error,result:metadata->result,fingerprint:metadata->>fingerprint').eq('id',prior.job_id).eq('project_id',id).eq('scene_number',n).single())
   if(job.kind!=='wuxia_scene_ae')throw Error('다른 종류의 AE 작업입니다.')
   result={...prior,...job};state=job.state==='ready'&&/^[a-f0-9]{64}$/.test(job.result?.sha256||'')&&job.result?.gcs_path?'complete':['failed','superseded'].includes(job.state)?'failed':'waiting';detail=job.error||job.state
   if(state==='complete')result.registration_recipe={contract:'scene_ae_finish/v1',entry:'worker/flow_scene_register.cjs',producer_job_id:job.id,input_sha256:job.fingerprint,instruction:'scene_fetch로 같은 출력 SHA를 내려받아 실제 검토하고 docs/SCENE_TOOL_ORCHESTRATION.md의 AE 등록 계약으로 등록·선택한다. 이전 로컬 예시 재등록은 금지한다.'}
  }
 }else if(tool.id==='sfx_generate'){
  if(action==='cancel')throw Error('효과음 생성은 기존 요청의 실제 실행 상태를 확인하세요.')
  const {sceneSfxRequest,sceneSfxInput}=await import('./stdSceneSfxGeneration')
  const sound=await sceneSfxRequest({projectId:id,owner,number:n},action==='execute'?sceneSfxInput(input):undefined)
  if(sound.status>=400)throw Error((sound.body as any)?.error||'효과음 생성 실패')
  result=sound.body;state=(sound.body as any).asset?'complete':(sound.body as any).request?.state==='failed'?'failed':'waiting'
 }else throw Error('연결되지 않은 도구입니다.')
 const next=await context()
 const changed=action==='poll'&&args.expected!==before.revision
 return {state,result,detail:changed?detail+' · 소스가 변경되어 다음 실행 전 실제 새 소스 검토·재계획이 필요합니다.':detail,...(!changed?{context:next}:{context_changed:true})}
}
