import {createHash} from 'node:crypto'
import {supabaseAdmin as db} from './supabaseAdmin'
import {assertToonEditable,saveVideoToon,toonContext} from './stdVideoToonServer'
import {normalizeVideoToon,requireToonAsset,toonLibrary,freezeToonScene,type ToonScene} from './stdVideoToon'
import {isWuxiaMovingtoon} from './stdWuxiaPresentation'

export const TOON_PREPARATION='video_toon_preparation/v1'
export const preparationJobs=(assets:any[])=>assets.filter(a=>a.metadata?.kind==='video_toon_preparation').sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)))
export async function toonPreparationStatus(id:string,owner:string) {
    const p=await db.from('std_projects').select('id,updated_at').eq('id',id).eq('employee_email',owner).maybeSingle()
    if(p.error)throw p.error
    if(!p.data)throw Error('프로젝트를 찾을 수 없습니다.')
    // Poll only small projected status fields, never the project payload or frozen input.
    const jobs=await db.from('std_project_assets').select('id,scene_number,state:metadata->>state,progress:metadata->>progress,error:metadata->>error,quality_notes:metadata->quality_notes,applied_updated_at:metadata->>applied_updated_at').eq('project_id',id).eq('metadata->>kind','video_toon_preparation').order('created_at',{ascending:false}).limit(20)
    if(jobs.error)throw jobs.error
    return {updated_at:p.data.updated_at,preparations:jobs.data||[]}
}
export function toonPreparationInput(ctx:Awaited<ReturnType<typeof toonContext>>,number:number,direction:string,sourceIds?:string[]) {
    const p=ctx.project, draft=normalizeVideoToon(p.project_payload?.render_settings?.video_toon),scene=draft.scenes[String(number)]
    if(!draft.enabled||scene?.kind!=='stage')throw Error('저장된 캐릭터 영상툰 씬을 선택하세요.')
    const index=ctx.scenes.findIndex(s=>Number(s.scene_number)===number)
    if(index<0)throw Error('대상 씬이 없습니다.')
    if(isWuxiaMovingtoon(p)||p.project_payload?.render_settings?.webtoon_review||ctx.scenes[index].metadata?.scene_panel_composition)throw Error('기존 무협·웹툰 리뷰·패널 제작은 보존하며 일반 캐릭터 영상툰에서 준비합니다.')
    const names=new Set(scene.actors.map(a=>a.speaker)),library=toonLibrary(ctx.assets,p.id).filter(a=>(a.metadata.role==='background'&&a.id===scene.background_asset_id||names.has(a.metadata.character))&&(!sourceIds||sourceIds.includes(a.id)))
    if(sourceIds&&library.length!==sourceIds.length)throw Error('준비 원본 자산이 변경됐습니다.')
    if(library.length>256)throw Error('연기 자산 범위를 나누어 준비해 주세요.')
    for(const asset of library)requireToonAsset(ctx.assets,asset.id,p.id)
    const rows=(p.project_payload?.subtitles||[]).flatMap((r:any,i:number)=>Number(r.scene_number)===number?[{...r,index:i}]:[])
    const meta=ctx.scenes[index].metadata,structure=p.project_payload?.structure?.scenes
    const script=Array.isArray(structure)?structure.find((s:any)=>Number(s.scene_number??s.number)===number):undefined
    const action=[meta?.visual_action,meta?.ai_chat_source_scene?.visual_action,script?.visual_action].find(a=>typeof a==='string'&&a.trim())
    const duration=Number(meta?.duration_seconds??script?.target_duration_seconds)
    if(!rows.length&&!action&&!direction.trim())throw Error('대사가 없는 씬은 화면에 보일 동작을 적어 주세요.')
    const context=(s:any)=>({id:s.id,scene_number:s.scene_number,scene_text:s.scene_text,scene_title:s.scene_title,metadata:s.metadata||{},updated_at:s.updated_at})
    return {contract:TOON_PREPARATION,project_id:p.id,expected_updated_at:p.updated_at,number,scene,
        scene_context:context(ctx.scenes[index]),neighbors:ctx.scenes.slice(Math.max(0,index-1),index+2).map(context),
        ...(!rows.length?{scene_action:action||direction.trim(),...(Number.isFinite(duration)&&duration>0?{scene_duration_seconds:duration}:{})}:{}),
        rows,direction,assets:library.map(a=>({id:a.id,...a.metadata}))}
}
export async function queueToonPreparation(ctx:Awaited<ReturnType<typeof toonContext>>,number:number,direction:string,expected:string,userId:string,sceneToolRequest?:{id:string;attempt:number;attempt_id:string;operation_id?:string}) {
    assertToonEditable(ctx.project,expected)
    if(typeof direction!=='string'||direction.length>4000)throw Error('자동 연기 요청은 4,000자 이하로 적어 주세요.')
    const input={...toonPreparationInput(ctx,number,direction),...(sceneToolRequest?{scene_tool_request:sceneToolRequest}:{})},input_json=JSON.stringify(input),fingerprint=createHash('sha256').update(input_json).digest('hex')
    const running=preparationJobs(ctx.assets).find(a=>a.metadata.enabled&&['queued','processing','prepared'].includes(a.metadata.state))
    if(running){if(running.metadata.fingerprint===fingerprint)return {id:running.id,duplicate:true};throw Error('이 프로젝트의 연기 원화를 준비하고 있습니다. 현재 작업을 마치거나 취소한 뒤 요청하세요.')}
    if(Buffer.byteLength(input_json)>1500000)throw Error('준비할 연기 범위가 너무 큽니다.')
    const h=createHash('sha256').update(TOON_PREPARATION+ctx.project.id+fingerprint).digest('hex'),id=`${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`
    const prior=ctx.assets.find(a=>a.id===id)
    if(prior&&['failed','needs_repair','stale','canceled'].includes(prior.metadata.state))throw Error('이 입력의 준비 이력이 보존되어 있습니다. 실제 실패 사유를 반영해 원본이나 추가 연출 요청을 수정한 뒤 다시 준비하세요.')
    const metadata={kind:'video_toon_preparation',contract:TOON_PREPARATION,enabled:true,state:'queued',owner_id:userId,owner_email:ctx.project.employee_email,fingerprint,input_json,progress:'연기 원화 자동 준비 대기',error:null,...(sceneToolRequest?{scene_tool_request:sceneToolRequest}:{})}
    const inserted=await db.from('std_project_assets').insert({id,project_id:ctx.project.id,scene_number:number,asset_type:'other',status:'uploaded',mime_type:'application/json',file_name:`video-toon-preparation-${number}.json`,metadata})
    if(inserted.error&&inserted.error.code!=='23505')throw inserted.error
    return {id,duplicate:Boolean(inserted.error)}
}
export async function cancelToonPreparation(ctx:Awaited<ReturnType<typeof toonContext>>,id:string) {
    const job=preparationJobs(ctx.assets).find(a=>a.id===id)
    if(!job)throw Error('현재 프로젝트의 준비 요청이 아닙니다.')
    if(['applied','canceled','stale','needs_repair','failed'].includes(job.metadata.state))return
    if(ctx.project.project_payload?.render_settings?.video_toon_last_preparation?.job_id===id)throw Error('구성이 이미 적용되었습니다. 최신 상태를 확인하세요. 이전 버전은 보존됩니다.')
    // Invalidating the project CAS before canceling makes a simultaneous adoption lose.
    if(!ctx.project.submitted_at){const touched=await db.from('std_projects').update({updated_at:new Date().toISOString()}).eq('id',ctx.project.id).eq('employee_email',ctx.project.employee_email).eq('updated_at',ctx.project.updated_at).is('submitted_at',null).select('id').maybeSingle();if(touched.error)throw touched.error;if(!touched.data)throw Error('구성이 적용되었거나 다른 편집이 저장됐습니다. 최신 상태를 확인하세요.')}
    const canceled=await db.from('std_project_assets').update({metadata:{...job.metadata,enabled:false,state:'canceled',progress:'자동 준비 취소 · 기존 자산 보존'},updated_at:new Date().toISOString()}).eq('id',id).eq('updated_at',job.updated_at).select('id').maybeSingle()
    if(canceled.error)throw canceled.error
    if(!canceled.data)throw Error('준비 상태가 바뀌었습니다. 다시 확인하세요.')
}
/** Called only by the local preparation consumer, never a public review-approval API. */
export async function applyPreparedToon(jobId:string,lease:string) {
    const found=await db.from('std_project_assets').select('*').eq('id',jobId).eq('metadata->>kind','video_toon_preparation').maybeSingle()
    if(found.error)throw found.error
    const job=found.data,m=job?.metadata
    if(!m||!m.enabled||m.state!=='prepared'||m.worker_token!==lease)throw Error('자동 준비 소유권 또는 취소 상태가 변경됐습니다.')
    const input=JSON.parse(m.input_json),ctx=await toonContext(job.project_id,m.owner_email)
    if(m.scene_tool_request){
        const b=m.scene_tool_request,r=await db.from('std_ai_chat_requests').select('attempt,attempt_id,cancel_requested,state,context').eq('id',b.id).eq('owner_email',m.owner_email).maybeSingle()
        if(r.error||!r.data||r.data.attempt!==b.attempt||r.data.attempt_id!==b.attempt_id||r.data.cancel_requested||!['checking','working','reviewing','awaiting_result'].includes(r.data.state)||r.data.context?.project_id!==job.project_id||r.data.context?.scene_number!==job.scene_number)throw Error('원화 준비를 요청한 씬 작업이 취소되거나 변경됐습니다.')
    }
    const marker=ctx.project.project_payload?.render_settings?.video_toon_last_preparation
    if(marker?.job_id===jobId&&marker.fingerprint===m.fingerprint&&JSON.stringify(ctx.project.project_payload?.render_settings?.video_toon?.scenes?.[String(input.number)])===JSON.stringify(m.result?.scene))return {updated_at:ctx.project.updated_at,draft:ctx.project.project_payload.render_settings.video_toon}
    assertToonEditable(ctx.project,input.expected_updated_at)
    if(createHash('sha256').update(JSON.stringify({...toonPreparationInput(ctx,input.number,input.direction,input.assets.map((a:any)=>a.id)),...(m.scene_tool_request?{scene_tool_request:m.scene_tool_request}:{})})).digest('hex')!==m.fingerprint)throw Error('대본·원본·앞뒤 씬·구성이 바뀌어 자동 적용하지 않았습니다.')
    const result=m.result
    if(result?.contract!==TOON_PREPARATION||!result.scene||!Array.isArray(result.asset_ids))throw Error('실제 원화 준비 결과가 없습니다.')
    for(const id of result.asset_ids){const a=requireToonAsset(ctx.assets,id,job.project_id);if(a.metadata.preparation?.job_id!==jobId)throw Error('다른 준비 요청의 원화입니다.')}
    const draft=normalizeVideoToon(ctx.project.project_payload.render_settings.video_toon)
    const selected=result.scene as ToonScene
    // The worker may replace only this frozen scene; every other scene remains current.
    draft.scenes[String(input.number)]=selected
    if(ctx.assets.some(a=>a.asset_type==='audio'&&!['bgm','sfx','background'].includes(a.metadata?.audio_role))){
        const {selectNarrationAsset}=await import('./stdContentIdentity')
        const {lipSyncPlan,lipSyncSceneStarts,recordedSceneClockEnd}=await import('./stdLipSync')
        const p=ctx.project.project_payload,candidate={...ctx.project,project_payload:{...p,render_settings:{...p.render_settings,video_toon:draft}}}
        const audio=selectNarrationAsset(candidate,ctx.assets);lipSyncPlan(candidate,ctx.scenes,ctx.assets)
        const starts=lipSyncSceneStarts(candidate,ctx.scenes,audio),index=ctx.scenes.findIndex(s=>Number(s.scene_number)===input.number),timeline=audio.metadata.subtitle_timeline
        const rows=p.subtitles.map((r:any,i:number)=>({...r,start:timeline[i].start,end:timeline[i].end}))
        freezeToonScene(candidate,input.number,ctx.assets,rows,index===0?0:starts[index],starts[index+1]??recordedSceneClockEnd(audio))
    }
    return saveVideoToon(ctx,draft,input.expected_updated_at,{job_id:jobId,fingerprint:m.fingerprint})
}
