import {matchingFinishVersion} from './stdStoryFinishVersion'
import {isFlowAllScenes} from './stdFlowAllScenes'
import {supabaseAdmin as db} from './supabaseAdmin'
import {ProductionPlanError} from './stdAiChatProductionPlans'
import {planVoiceAuditions,applyVoiceCast,voiceSpeechHash} from './stdAiChatVoicePlan'
import {runTts,loadStdProject} from './stdTtsGenerate'
import {ttsJobFingerprint,ttsSourceHash} from './stdTtsJobs'
import {GET as listVoices} from '@/app/api/std/voices/route'
import {loadStdProjectAssets} from './stdProjectAssets'
import {selectNarrationAsset,assetMatchesContentRevision} from './stdContentIdentity'
import {postworkMotion} from './stdSubmittedVideoPostwork'
import {motionForProject} from './stdMotionStudio'
import {registerMotionAutomation} from './stdMotionAutomation'
import {createGcsSignedReadUrl} from './gcsStorage'
import {auditionSupervision,fullVoiceSupervision,supervision,repairSupervisedVoice} from './stdStorySupervision'
import {advanceFlowClips} from './stdFlowProduction'
import {generationMimes} from './stdSceneVideoRequests'
import {isStoryAnimation} from './stdStoryAnimation'

async function read(query:any){const r=await query;if(r.error)throw new ProductionPlanError('제작 단계 저장에 실패했습니다. 현재 상태를 다시 확인해 주세요.',r.error.code==='P0001'?409:503);return r.data}
const call=(name:string,args:any)=>read(db.rpc(name,args))
export async function ownedFinishRun(owner:string,id:string){
    const run=await read(db.from('std_ai_chat_production_runs').select('*').eq('id',id).eq('owner_email',owner).maybeSingle())
    if(!run)throw new ProductionPlanError('전체 제작 작업을 찾지 못했습니다.',404)
    return run
}
async function projectFor(run:any){
    const r=await loadStdProject(run.project_id,run.owner_email)
    if(r.error)throw r.error
    if(!r.data||r.data.employee_email!==run.owner_email||['approved','canceled','cancelled'].includes(r.data.status))throw new Error('현재 제작 가능한 내 프로젝트가 아닙니다.')
    return r.data
}
const authFor=(project:any)=>({requester:{email:project.employee_email,user:{id:project.user_id}}})
async function castFor(id:string){return read(db.from('std_ai_chat_voice_cast').select('*').eq('run_id',id).order('role'))}
async function auditionsFor(id:string){return read(db.from('std_ai_chat_voice_auditions').select('id,role,slot,voice_id,voice_name,asset_id,sha256').eq('run_id',id).order('role').order('slot'))}
function requireSpeech(run:any,project:any){if(run.speech_hash&&voiceSpeechHash(project)!==run.speech_hash)throw new ProductionPlanError('웹 대본이나 화자 정보가 변경되었습니다. 현재 음성 설정을 확인해 주세요.',409)}
async function selectedAudio(run:any,project:any){
    const loaded=await loadStdProjectAssets(db,project.id,'*');if(loaded.error)throw loaded.error
    const audio=selectNarrationAsset(project,loaded.data||[])
    if(!audio||!assetMatchesContentRevision(project,audio)||!/^[a-f0-9]{64}$/.test(audio.metadata?.sha256||'')||!audio.metadata?.subtitle_timeline?.length)throw new ProductionPlanError('현재 대본에 연결된 확정 음성을 확인해 주세요.',409)
    return audio
}
async function finishVersions(run:any) {
    if(run.state!=='completed'||!run.final_asset_id||run.cancel_requested)return []
    const versions=await read(db.from('std_project_assets').select('id,project_id,metadata,asset_type,status,mime_type')
        .eq('project_id',run.project_id).eq('metadata->>kind','story_finish_version')
        .eq('metadata->>production_run_id',run.id).order('created_at',{ascending:false}).limit(5))
    if(!versions?.length)return []
    const master=await read(db.from('std_project_assets').select('metadata').eq('project_id',run.project_id).eq('id',run.final_asset_id).maybeSingle())
    return versions.filter((asset:any)=>matchingFinishVersion(run,asset,master?.metadata))
}

export async function finishVoiceState(owner:string,id:string){
    const run=await ownedFinishRun(owner,id)
    const plan=await read(db.from('std_ai_chat_production_plans').select('settings').eq('id',run.plan_id).eq('owner_email',owner).maybeSingle())
    const [cast,auditions]=await Promise.all([castFor(id),auditionsFor(id)])
    const final=run.final_asset_id?await read(db.from('std_project_assets').select('review:metadata->review').eq('id',run.final_asset_id).eq('project_id',run.project_id).maybeSingle()):null
    const flowNotes=isFlowAllScenes(plan?.settings)?await read(db.from('std_project_assets').select('scene_number,notes:metadata->output_review->notes').eq('project_id',run.project_id).in('mime_type',generationMimes).eq('metadata->>production_run_id',run.id).eq('metadata->>state','ready').limit(1000)):[]
    const notes=await read(db.from('std_story_supervision_jobs').select('kind,notes:result->quality_notes').eq('run_id',run.id).eq('state','completed').order('created_at').limit(30))
    return {versions:(await finishVersions(run).catch(()=>[])).map((a:any)=>({id:a.id,sha256:a.metadata.sha256})),phase:run.voice_phase,automatic:plan?.settings?.voice?.strategy==='codex_supervised',cast:cast.map((r:any)=>({role:r.role,label:r.label,sample_text:r.sample_text,selected_voice_id:r.selected_voice_id,selected_voice_name:r.selected_voice_name})),auditions,
        voice_asset_id:run.voice_asset_id,voice_sha256:run.voice_sha256,final_asset_id:run.final_asset_id,final_sha256:run.final_sha256,quality_notes:[...flowNotes.flatMap((n:any)=>(n.notes||[]).map((detail:string)=>({category:'flow',scene_number:n.scene_number,detail}))),...notes.flatMap((n:any)=>(n.notes||[]).map((v:any)=>typeof v==='string'?{category:n.kind,detail:v}:{category:n.kind,...v})),...(final?.review?.quality_notes||[])]}
}
export async function finishVoiceAction(owner:string,id:string,body:any){
    const run=await ownedFinishRun(owner,id)
    if(!Number.isSafeInteger(body?.expected_revision)||body.expected_revision!==run.revision||run.cancel_requested||run.stage!=='voice')throw new ProductionPlanError('음성 작업 상태가 바뀌었습니다. 다시 확인해 주세요.',409)
    const project=await projectFor(run)
    if(body.action==='refresh'){
        if(!project.progress_payload?.subtitle_tts_completed)throw new ProductionPlanError('편집기에서 현재 음성을 확정·저장해 주세요.')
        const audio=await selectedAudio(run,project)
        await call('std_ai_chat_refresh_voice',{p_owner:owner,p_run:id,p_revision:run.revision,p_project_revision:project.updated_at,p_asset:audio.id,p_sha:audio.metadata.sha256,p_hash:voiceSpeechHash(project)})
        return
    }
    requireSpeech(run,project)
    if(body.action==='choose'){
        if(body.reviewed!==true||!['choose','auditions'].includes(run.voice_phase)||!body.choices||typeof body.choices!=='object')throw new ProductionPlanError('비교 음성을 확인하고 모든 화자의 성우를 선택해 주세요.')
        const cast=await castFor(id),auditions=await auditionsFor(id)
        const selected=cast.map((row:any)=>{
            if(row.selected_voice_id)return row
            const sample=auditions.find((a:any)=>a.id===body.choices[row.role]&&a.role===row.role&&a.asset_id&&a.sha256)
            if(!sample)throw new ProductionPlanError('실제 비교 음성이 준비된 성우를 선택해 주세요.')
            return {...row,selected_voice_id:sample.voice_id,selected_voice_name:sample.voice_name}
        })
        const payload=applyVoiceCast(project,selected),next={...project,project_payload:payload}
        await call('std_ai_chat_select_cast',{p_owner:owner,p_run:id,p_revision:run.revision,p_speech_hash:run.speech_hash,p_project_revision:project.updated_at,p_payload:payload,p_next_hash:voiceSpeechHash(next),p_choices:body.choices})
        return
    }
    if(body.action==='review'){
        if(body.reviewed!==true||run.voice_phase!=='review')throw new ProductionPlanError('실제 완성 음성을 확인해 주세요.')
        const audio=await selectedAudio(run,project)
        if(audio.id!==body.asset_id||audio.metadata.sha256!==body.sha256)throw new ProductionPlanError('확인한 음성과 현재 선택 음성이 다릅니다.',409)
        await call('std_ai_chat_review_voice',{p_owner:owner,p_run:id,p_revision:run.revision,p_asset:audio.id,p_sha:audio.metadata.sha256,p_speech_hash:voiceSpeechHash(project)})
        return
    }
    throw new ProductionPlanError('음성 작업 요청을 확인해 주세요.')
}

export async function advanceVoiceAndRender(run:any,checkpoint:(patch:any)=>Promise<any>){
    const project=await projectFor(run)
    const supervised=run.plan.settings.voice?.strategy==='codex_supervised'
    const model=project.project_payload?.tts_model_id||(isStoryAnimation(run.plan.settings)?'eleven_v4':'eleven_multilingual_v2')
    if(run.stage==='voice'){
        requireSpeech(run,project)
        if(run.voice_phase==='prepare'){
            // Explicitly finalized recordings are reused, never silently regenerated.
            if(project.progress_payload?.subtitle_tts_completed&&project.progress_payload?.tts_asset_id){
                const audio=await selectedAudio(run,project)
                return checkpoint({voice_phase:'review',speech_hash:voiceSpeechHash(project),voice_asset_id:audio.id,voice_sha256:audio.metadata.sha256,state:supervised?'running':'waiting_input',detail:supervised?'기존 확정 음성 보존 · Codex 실제 음성 검토 준비':'기존 확정 음성을 보존했습니다. 실제 음성을 확인해 주세요.'})
            }
            const response=await listVoices(new Request('https://studio.airing.work/api/std/voices'))
            const catalog=await response.json();if(!response.ok)throw Error('성우 후보를 불러오지 못했습니다.')
            const roles=planVoiceAuditions(project,catalog.voices||[],run.plan.settings.voice?.notes||'')
            const saved=await call('std_ai_chat_prepare_cast',{p_run:run.id,p_lease:run.lease_token,p_hash:voiceSpeechHash(project),p_roles:roles})
            if(!saved)return
            return checkpoint({voice_phase:'auditions',speech_hash:voiceSpeechHash(project),detail:'실제 대사로 성우 비교 음성 준비 중'})
        }
        if(run.voice_phase==='auditions'){
            const cast=await castFor(run.id),auditions=await auditionsFor(run.id),sample=auditions.find((a:any)=>!a.asset_id)
            if(sample){
                const role=cast.find((r:any)=>r.role===sample.role)
                const response=await runTts({text:role.sample_text,voice_id:sample.voice_id,provider:'elevenlabs',model_id:model,speed:project.project_payload?.tts_speed||1,
                    mode:'vrew_segment_preview',segment_index:-1,preserve_existing_audio:true,production_run_id:run.id},authFor(project),project)
                const result=await response.json();if(!response.ok||!result.asset?.id)throw new Error(result.error||'비교 음성 저장을 확인하지 못했습니다.')
                await call('std_ai_chat_audition_result',{p_run:run.id,p_lease:run.lease_token,p_audition:sample.id,p_asset:result.asset.id})
                return checkpoint({voice_phase:'auditions',detail:'실제 대사로 성우 비교 음성 준비 중'})
            }
            if(cast.every((r:any)=>r.selected_voice_id)){
                const payload=applyVoiceCast(project,cast)
                await call('std_ai_chat_select_cast',{p_owner:run.owner_email,p_run:run.id,p_revision:run.revision,p_speech_hash:run.speech_hash,p_project_revision:project.updated_at,p_payload:payload,p_next_hash:voiceSpeechHash({...project,project_payload:payload}),p_choices:{}})
                return checkpoint({voice_phase:'synthesize',detail:'기존 성우를 유지해 음성 제작 준비'})
            }
            return checkpoint({voice_phase:'choose',state:supervised?'running':'waiting_input',detail:supervised?'실제 대사 후보 준비 완료 · Codex 성우 비교 중':'비교 음성이 준비되었습니다. 화자별 성우를 선택해 주세요.'})
        }
        if(run.voice_phase==='choose'){
            if(!supervised)return checkpoint({state:'waiting_input',detail:'비교 음성이 준비되었습니다. 화자별 성우를 선택해 주세요.'})
            const cast=await castFor(run.id),auditions=await auditionsFor(run.id),result=await auditionSupervision(run,project,cast,auditions)
            if(!result)return checkpoint({detail:'Codex가 실제 녹음 후보와 대사 문맥을 비교하고 있습니다.'})
            const selected=cast.map((c:any)=>{if(c.selected_voice_id)return c;const sample=auditions.find((a:any)=>a.id===result.choices[c.role]&&a.role===c.role);return {...c,selected_voice_id:sample.voice_id,selected_voice_name:sample.voice_name}})
            const payload=applyVoiceCast(project,selected)
            if(!await call('std_story_supervision_select_cast',{p_run:run.id,p_lease:run.lease_token,p_job:result.job_id,p_revision:project.updated_at,p_payload:payload,p_next_hash:voiceSpeechHash({...project,project_payload:payload})}))throw Error('캐스트 선택 전 실행 권한이 바뀌었습니다.')
            return checkpoint({detail:'실제 녹음 비교·캐스트 선택 완료 · 전체 음성 제작 준비'})
        }
        if(run.voice_phase==='synthesize'){
            if(!run.voice_job_id){
                const rows=project.project_payload?.subtitles||[],cast=await castFor(run.id)
                const payload=applyVoiceCast(project,cast)
                const segments=rows.filter((r:any)=>String(r.text||'').trim()).map((r:any)=>({text:r.text,voice_id:r.voice_id,direction:r.voice_direction||'',...(r.voice_performance?{performance:r.voice_performance}:{})}))
                if(segments.some((s:any)=>!s.voice_id))throw Error('모든 자막의 성우를 확인해 주세요.')
                const body={provider:'elevenlabs',model_id:model,voice_id:payload.voice_id,voice_map:payload.voice_map,multi_voice:cast.length>1,voice_segments:segments,speed:project.project_payload?.tts_speed||1,preserve_existing_audio:true,spoken_gap_seconds:.17}
                await call('std_ai_chat_enqueue_voice',{p_run:run.id,p_lease:run.lease_token,p_project_revision:project.updated_at,p_user:String(project.user_id),p_fingerprint:ttsJobFingerprint(body),p_source_hash:ttsSourceHash(project),p_body:body})
                return checkpoint({detail:'선택한 성우로 전체 음성 생성 중'})
            }
            const job=await read(db.from('std_tts_jobs').select('status,ready,total,error,result').eq('id',run.voice_job_id).eq('production_run_id',run.id).maybeSingle())
            if(!job)throw Error('연결된 음성 작업을 찾지 못했습니다.')
            if(job.status==='failed')throw new Error(job.error||'음성 생성에 실패했습니다.')
            if(job.status==='cancelled')throw Error('음성 생성이 취소되었습니다.')
            if(job.status!=='completed')return checkpoint({detail:'선택한 성우로 전체 음성 생성 중'})
            const audio=await selectedAudio(run,project)
            if(audio.id!==job.result?.asset_id)throw Error('완료된 음성과 웹 선택 음성이 다릅니다.')
            return checkpoint({voice_phase:'review',voice_asset_id:audio.id,voice_sha256:audio.metadata.sha256,state:supervised?'running':'waiting_input',detail:supervised?'전체 음성 저장 완료 · Codex 전 구간 실제 음성 검토':'전체 음성이 저장되었습니다. 실제 음성을 확인한 뒤 렌더를 시작해 주세요.'})
        }
        if(run.voice_phase==='review'&&supervised){
            const audio=await selectedAudio(run,project),result=await fullVoiceSupervision(run,project,audio)
            if(!result)return checkpoint({detail:'Codex가 실제 전체 음성·대사 연결·연기를 검토하고 있습니다.'})
            if(await repairSupervisedVoice(run,project,result))return checkpoint({detail:'문제 발화만 재녹음·후보 비교 중 · 원음과 나머지 녹음 보존'})
            if(!await call('std_story_supervision_review_voice',{p_run:run.id,p_lease:run.lease_token,p_job:result.job_id}))throw Error('음성 검토 전 실행 권한이 바뀌었습니다.')
            return checkpoint({stage:'postproduction',detail:'실제 음성 검토 기록 완료 · 연출·음향 준비'})
        }
        return checkpoint({state:'waiting_input',detail:'실제 완성 음성을 확인해 주세요.'})
    }
    requireSpeech(run,project)
    const audio=await selectedAudio(run,project)
    if(audio.id!==run.voice_asset_id||audio.metadata.sha256!==run.voice_sha256||!run.voice_review)throw new ProductionPlanError('확인한 확정 음성이 바뀌었습니다. 음성을 다시 확인해 주세요.',409)
    if(run.stage==='postproduction'){
        const flowProgress=await advanceFlowClips(run,project,audio)
        if(flowProgress)return checkpoint({detail:flowProgress})
        if(supervised){
            const completed=project.progress_payload?.story_sound?.run_id===run.id
            if(!completed){
                const result=await supervision(run,'sound',project,{recordings:[audio]})
                if(!result)return checkpoint({detail:'확정된 장면과 대사 시간에 맞춰 음향을 준비하고 있습니다.'})
                if(!await call('std_story_supervision_adopt_sound',{p_run:run.id,p_lease:run.lease_token,p_job:result.job_id,p_revision:project.updated_at}))throw Error('음향 채택 전 실행 권한이 바뀌었습니다.')
                return checkpoint({detail:'씬 음향 준비·등록 완료 · 최종 렌더 준비'})
            }
        }
        let prepared=project
        if(!motionForProject(project)){
            const payload={...project.project_payload,render_settings:{...project.project_payload?.render_settings,motion:postworkMotion(project)}}
            prepared=await read(db.from('std_projects').update({project_payload:payload,updated_at:new Date().toISOString()}).eq('id',project.id).eq('employee_email',run.owner_email).eq('updated_at',project.updated_at).select('*').single())
        }
        const [scenes,loaded]=await Promise.all([read(db.from('std_project_scenes').select('*').eq('project_id',project.id).order('scene_number')),loadStdProjectAssets(db,project.id,'*')]);if(loaded.error)throw loaded.error
        const motion=motionForProject(prepared)
        if(motion?.production_method&&motion.production_method!=='ae')throw new ProductionPlanError('현재 저장된 렌더 방식을 확인해 주세요. 자동 제작은 AE 설정을 사용합니다.',409)
        await registerMotionAutomation(prepared,scenes,loaded.data||[],project.user_id,false,{id:run.id,lease:run.lease_token})
        return checkpoint({stage:'render',detail:'통합워커에서 최종 렌더 대기'})
    }
    const job=await read(db.from('std_project_assets').select('id,metadata').eq('id',run.render_job_id).eq('project_id',project.id).maybeSingle())
    if(!job)throw Error('연결된 최종 렌더 작업을 찾지 못했습니다.')
    const m=job.metadata||{}
    if(['failed','needs_review','cancelled'].includes(m.state))throw new ProductionPlanError(m.error||'최종 렌더 작업을 확인해 주세요.',409)
    if(m.state!=='complete')return checkpoint({detail:'통합워커에서 최종 영상 제작 중'})
    const assets=await read(db.from('std_project_assets').select('id,metadata').eq('project_id',project.id).eq('asset_type','video').eq('metadata->>kind','motion_final').eq('metadata->>job_id',job.id).limit(2))
    const final=assets.find((a:any)=>a.metadata?.sha256===m.final?.sha256&&a.metadata?.review?.final_voice_sha256===run.voice_sha256)
    if(!final||!/^[a-f0-9]{64}$/.test(final.metadata.sha256))throw Error('실제 최종 영상과 확정 음성의 연결을 확인하지 못했습니다.')
    return checkpoint({stage:'done',state:'completed',final_asset_id:final.id,final_sha256:final.metadata.sha256,detail:'확정 음성을 사용한 최종 영상이 저장되었습니다.'})
}

export async function cancelFinishPending(run:any){
    if(run.project_id){
        const jobs=await read(db.from('std_project_assets').select('id,metadata,updated_at').eq('project_id',run.project_id).in('mime_type',generationMimes).eq('metadata->>production_run_id',run.id).in('metadata->>state',['queued','processing']).limit(1000))
        for(const job of jobs)await read(db.from('std_project_assets').update({status:'assigned',updated_at:new Date().toISOString(),metadata:{...job.metadata,state:'cancelled',worker_token:null,error:'전체 제작이 취소되었습니다.'}}).eq('id',job.id).eq('updated_at',job.updated_at))
    }
    const native=await read(db.from('std_story_supervision_jobs').select('id').eq('run_id',run.id).eq('state','working').limit(1));if(native?.length)return true
    if(run.voice_job_id){const job=await read(db.from('std_tts_jobs').select('status,lease_token').eq('id',run.voice_job_id).eq('production_run_id',run.id).maybeSingle());if(job&&['queued','processing'].includes(job.status))return true}
    if(run.render_job_id){const job=await read(db.from('std_project_assets').select('metadata').eq('id',run.render_job_id).eq('project_id',run.project_id).maybeSingle());if(job&&job.metadata?.state==='processing')return true}
    return false
}
export async function finishMedia(owner:string,id:string,assetId:string){
    const run=await ownedFinishRun(owner,id)
    const audition=await read(db.from('std_ai_chat_voice_auditions').select('id').eq('run_id',id).eq('asset_id',assetId).maybeSingle())
    if(!audition&&![run.voice_asset_id,run.final_asset_id].includes(assetId)){
        const version=(await finishVersions(run)).find((a:any)=>a.id===assetId)
        if(version)return {url:await createGcsSignedReadUrl({bucket:version.metadata.gcs_bucket,objectPath:version.metadata.gcs_path,expiresInMinutes:10}),sha256:version.metadata.sha256,mime_type:version.mime_type}
        throw new ProductionPlanError('이 작업의 결과 파일을 찾지 못했습니다.',404)
    }
    const asset=await read(db.from('std_project_assets').select('id,mime_type,metadata').eq('id',assetId).eq('project_id',run.project_id).maybeSingle())
    const m=asset?.metadata||{}
    if(!asset||!m.gcs_path||!m.sha256)throw new ProductionPlanError('저장된 결과 파일을 확인하지 못했습니다.',404)
    return {url:await createGcsSignedReadUrl({bucket:m.gcs_bucket||m.storage_bucket,objectPath:m.gcs_path,expiresInMinutes:10}),sha256:m.sha256,mime_type:asset.mime_type}
}
