import {createHash} from 'node:crypto'
import {supabaseAdmin as db} from './supabaseAdmin'
import {normalizeVideoToon,validateToonScene} from './stdVideoToon'
import {voiceSpeechHash} from './stdAiChatVoicePlan'
import {loadStdProjectAssets} from './stdProjectAssets'
import {V4_VOCAL_TAGS} from './stdVoicePerformance'

export type SupervisionKind='artwork'|'cast'|'voice'|'sound'
const canonical=(v:any):any=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v
export const supervisionHash=(v:any)=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex')
async function read(q:any){const r=await q;if(r.error)throw Error('자동 제작 감독 작업 저장소에 연결하지 못했습니다.');return r.data}
export async function supervision(run:any,kind:SupervisionKind,project:any,extra:any={}) {
    const scenes=await read(db.from('std_project_scenes').select('scene_number,scene_text,metadata,updated_at').eq('project_id',project.id).order('scene_number').limit(1000))
    const artwork=kind==='sound'?await read(db.from('std_project_assets').select('id,scene_number,metadata').eq('project_id',project.id).eq('metadata->>kind','video_toon_library').order('id').limit(1000)):[]
    const input={contract:'story_supervision/v1',kind,project_id:project.id,project_revision:project.updated_at,
        speech_hash:voiceSpeechHash(project),settings:run.plan.settings,script:project.project_payload?.script,
        structure:project.project_payload?.structure,subtitles:project.project_payload?.subtitles||[],scenes,render_settings:project.project_payload?.render_settings,artwork,...extra}
    const fingerprint=supervisionHash(input)
    const job=await read(db.rpc('std_story_supervision_queue',{p_run:run.id,p_lease:run.lease_token,p_kind:kind,p_hash:fingerprint,p_input:input}))
    if(!job)throw Error('자동 제작 감독 작업의 실행 권한이 바뀌었습니다.')
    if(job.state==='failed')throw Error(job.error||'자동 제작 감독 실행에 실패했습니다. 저장된 단계부터 재개할 수 있습니다.')
    if(job.state!=='completed')return null
    if(job.source_hash!==fingerprint||job.result?.source_hash!==fingerprint||job.result?.contract!=='story_supervision_result/v1')throw Error('감독 결과의 원본 연결이 다릅니다.')
    return {...job.result,job_id:job.id}
}
export async function adoptArtwork(run:any,project:any,result:any) {
    const loaded=await loadStdProjectAssets(db,project.id,'*');if(loaded.error)throw loaded.error
    if(!Array.isArray(result.assets)||!result.assets.length||result.assets.length>1000)throw Error('실제 생성·검토된 인물·포즈 자산이 필요합니다.')
    const prefix=`std-projects/${project.id}/story-supervision/${result.job_id}/`
    for(const a of result.assets){
        const m=a.metadata
        if(a.project_id!==project.id||a.asset_type!=='other'||a.status!=='uploaded'||m?.kind!=='video_toon_library'||!m.gcs_path?.startsWith(prefix)
            ||m.review?.method!=='native_image_output_review'||m.review?.sha256!==m.sha256||m.review?.passed!==true||!m.native_event_id)throw Error('실제 원화 생성·검토·저장소 연결을 확인하지 못했습니다.')
    }
    const draft=normalizeVideoToon(result.draft),assets=[...(loaded.data||[]),...result.assets],numbers=Object.keys(draft.scenes)
    if(!draft.enabled||numbers.length!==run.scene_count||numbers.some((n,i)=>Number(n)!==i+1))throw Error('모든 씬의 실제 영상툰 구성이 필요합니다.')
    for(const [n,s] of Object.entries(draft.scenes))validateToonScene(s,project.id,Number(n),assets,project.project_payload.subtitles)
    if(supervisionHash(draft)!==supervisionHash(result.draft))throw Error('원화 감독의 장면 구성 형식이 현재 계약과 다릅니다.')
    return read(db.rpc('std_story_supervision_adopt',{p_run:run.id,p_lease:run.lease_token,p_job:result.job_id,p_revision:project.updated_at,p_assets:result.assets,p_draft:draft}))
}
export async function verifyAdoptedArtwork(run:any,project:any) {
    const jobId=project.progress_payload?.story_artwork?.job_id
    const job=await read(db.from('std_story_supervision_jobs').select('result,input').eq('id',jobId).eq('run_id',run.id).eq('owner_email',run.owner_email).eq('state','completed').maybeSingle())
    if(!job||supervisionHash(normalizeVideoToon(project.project_payload?.render_settings?.video_toon))!==supervisionHash(normalizeVideoToon(job.result?.draft))||voiceSpeechHash(project)!==job.input.speech_hash)throw Error('저장된 원화와 현재 웹 대본·장면 구성이 달라졌습니다. 편집 내용을 확인해 주세요.')
    const [loaded,scenes]=await Promise.all([loadStdProjectAssets(db,project.id,'*'),read(db.from('std_project_scenes').select('scene_number,metadata').eq('project_id',project.id).order('scene_number').limit(1000))])
    if(loaded.error)throw loaded.error
    const draft=normalizeVideoToon(job.result.draft)
    if(scenes.length!==run.scene_count)throw Error('현재 웹 씬 수가 바뀌었습니다.')
    for(const scene of scenes){
        const plan=draft.scenes[String(scene.scene_number)],image=loaded.data?.find((a:any)=>a.id===scene.metadata?.image_asset_id)
        if(!plan||image?.metadata?.source_toon_asset_id!==plan.background_asset_id)throw Error('저장된 원화와 웹 선택 이미지가 다릅니다.')
        validateToonScene(plan,project.id,scene.scene_number,loaded.data||[],project.project_payload.subtitles)
    }
}
export async function auditionSupervision(run:any,project:any,cast:any[],auditions:any[]) {
    const ids=auditions.map(a=>a.asset_id).filter(Boolean)
    const assets=ids.length?await read(db.from('std_project_assets').select('id,metadata,mime_type').eq('project_id',project.id).in('id',ids)):[]
    const result=await supervision(run,'cast',project,{cast,auditions,recordings:assets})
    if(!result)return null
    if(!result.choices||!Array.isArray(result.comparisons)||!result.comparisons.length)throw Error('실제 캐릭터별 음성 비교 근거가 필요합니다.')
    for(const role of cast.filter(r=>!r.selected_voice_id)){
        const candidates=auditions.filter(a=>a.role===role.role),selected=candidates.find(a=>a.id===result.choices[role.role])
        const evidence=result.comparisons.find((c:any)=>c.role===role.role)
        if(!selected||!evidence||typeof evidence.reason!=='string'||evidence.reason.trim().length<30||!Array.isArray(evidence.audio_sha256)
            ||candidates.some(a=>!evidence.audio_sha256.includes(a.sha256)))throw Error('후보 실제 녹음과 선택 근거를 비교해야 합니다.')
    }
    return result
}
export async function fullVoiceSupervision(run:any,project:any,audio:any) {
    const history=Array.isArray(run.voice_history)?run.voice_history:[]
    const ids=history.map((h:any)=>h.asset_id)
    const old=ids.length?await read(db.from('std_project_assets').select('*').eq('project_id',project.id).in('id',ids)):[]
    const result=await supervision(run,'voice',project,{recordings:[audio,...old.filter((a:any)=>a.id!==audio.id)],voice_sha256:audio.metadata.sha256,repair_round:run.voice_repairs||0,history})
    if(!result)return null
    if(result.voice_sha256!==audio.metadata.sha256||!Array.isArray(result.quality_notes)||!Array.isArray(result.audio_inputs)||!result.audio_inputs.length)throw Error('현재 확정 음성의 실제 오디오 검토 근거가 필요합니다.')
    return result
}
export async function repairSupervisedVoice(run:any,project:any,result:any):Promise<boolean> {
    const repairs=result.repairs||[],history=Array.isArray(run.voice_history)?run.voice_history:[]
    if(result.preferred_voice_sha256&&result.preferred_voice_sha256!==run.voice_sha256){
        const previous=history.find((h:any)=>h.sha256===result.preferred_voice_sha256)
        if(!previous)throw Error('선택한 이전 녹음이 이 작업의 보존된 후보가 아닙니다.')
        const rows=project.project_payload.subtitles.map((r:any,i:number)=>({...r,...previous.rows[i]}))
        const payload={...project.project_payload,...previous.audio_binding,subtitles:rows}
        if(!await read(db.rpc('std_story_supervision_repair_voice',{p_run:run.id,p_lease:run.lease_token,p_job:result.job_id,p_revision:project.updated_at,p_payload:payload,p_hash:voiceSpeechHash({...project,project_payload:payload}),p_previous:previous.asset_id})))throw Error('이전 음성 선택 전 실행 권한이 바뀌었습니다.')
        return true
    }
    if(!Array.isArray(repairs)||repairs.length>8)throw Error('음성 교정은 문제 발화 8개 이하로 한정해야 합니다.')
    if(!repairs.length||Number(run.voice_repairs||0)>=2)return false
    const indexed=new Map<number,any>()
    for(const r of repairs){if(!Number.isSafeInteger(r.subtitle_index)||r.subtitle_index<0||r.subtitle_index>=project.project_payload.subtitles.length||typeof r.direction!=='string'||!r.direction.trim()||r.direction.length>500||typeof r.reason!=='string'||r.reason.trim().length<15||indexed.has(r.subtitle_index))throw Error('실제 문제 발화와 한정된 교정 지시가 필요합니다.');indexed.set(r.subtitle_index,r)}
    for(const r of repairs)if(r.audio_tag!==undefined&&!(V4_VOCAL_TAGS as readonly string[]).includes(r.audio_tag))throw Error('지원하는 실제 음성 연기 태그를 사용하세요.')
    const rows=project.project_payload.subtitles.map((r:any,i:number)=>indexed.has(i)?{...r,voice_direction:`${indexed.get(i).direction} [감독 재녹음 ${Number(run.voice_repairs||0)+1}]`,...(indexed.get(i).audio_tag?{voice_performance:{version:1,text:r.text,cues:[{offset:0,tag:indexed.get(i).audio_tag}]}}:{})}:r)
    const payload={...project.project_payload,subtitles:rows}
    if(!await read(db.rpc('std_story_supervision_repair_voice',{p_run:run.id,p_lease:run.lease_token,p_job:result.job_id,p_revision:project.updated_at,p_payload:payload,p_hash:voiceSpeechHash({...project,project_payload:payload}),p_previous:null})))throw Error('음성 교정 전 실행 권한이 바뀌었습니다.')
    return true
}
