import {supabaseAdmin as db} from './supabaseAdmin'
import {registerChatProject,registerChatImage,ChatDeliveryError} from './stdAiChatDelivery'
import {ProductionPlanError} from './stdAiChatProductionPlans'
import {advanceVoiceAndRender,cancelFinishPending} from './stdAiChatVoiceFinish'
import {isStoryAnimation} from './stdStoryAnimation'
import {supervision,adoptArtwork,verifyAdoptedArtwork} from './stdStorySupervision'
import {isShoppingAutomation} from './stdShoppingSettings'
import {advanceShoppingFinish,prepareShoppingProject,cancelShoppingRender} from './stdShoppingFinish'

const columns='id,plan_id,state,stage,revision,project_id,script_request_id,current_request_id,scene_cursor,scene_count,detail,started_at,updated_at,voice_phase,voice_job_id,voice_asset_id,voice_sha256,render_job_id,final_asset_id,final_sha256,execution_limit,cancel_requested'
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const errors:Record<string,string>={missing:'전체 제작 작업을 찾지 못했습니다.',stale:'작업 상태가 바뀌었습니다. 새로 확인해 주세요.',busy:'진행 중인 전체 제작 작업을 먼저 확인해 주세요.',worker:'대본·이미지 워커 연결 설정이 필요합니다.',state:'현재 상태에서는 이 동작을 실행할 수 없습니다.',invalid:'전체 제작 요청을 확인해 주세요.'}
async function read(query:any){const result=await query;if(result.error)throw new ProductionPlanError('전체 제작 저장소에 연결하지 못했습니다.',503);return result.data}
async function rpc(name:string,args:any){const result=await read(db.rpc(name,args));if(result?.error)throw new ProductionPlanError(errors[result.error]||errors.invalid,409);return result}

export async function productionRuns(owner:string) {
    const runs=await read(db.from('std_ai_chat_production_runs').select(columns).eq('owner_email',owner).order('started_at',{ascending:false}).limit(10))
    const ids=runs.map((run:any)=>run.current_request_id).filter(Boolean)
    const children=ids.length?await read(db.from('std_ai_chat_requests').select('id,state,attempt,detail:progress->>detail,progress_attempt:progress->>attempt').eq('owner_email',owner).in('id',ids)):[]
    const voiceIds=runs.map((r:any)=>r.voice_job_id).filter(Boolean),renderIds=runs.map((r:any)=>r.render_job_id).filter(Boolean)
    const [voices,renders]=await Promise.all([
        voiceIds.length?read(db.from('std_tts_jobs').select('id,status,ready,total,reused,generated').eq('owner_email',owner).in('id',voiceIds)):[],
        renderIds.length?read(db.from('std_project_assets').select('id,state:metadata->>state,phase:metadata->>phase,current_scene:metadata->>current_scene,total_scenes:metadata->>total_scenes,cancel_unconfirmed:metadata->>cancel_unconfirmed').in('id',renderIds).in('project_id',runs.map((r:any)=>r.project_id).filter(Boolean))):[],
    ])
    return {runs:runs.map((run:any)=>{const child=children.find((child:any)=>child.id===run.current_request_id);return {...run,voice_job:voices.find((v:any)=>v.id===run.voice_job_id)||null,render_job:renders.find((v:any)=>v.id===run.render_job_id)||null,child:child?{id:child.id,state:child.state,attempt:child.attempt,detail:Number(child.progress_attempt)===child.attempt?child.detail:null}:null}}),execution_enabled:true,automatic_stages:['script','registration','images','voice','postproduction','render'],execution_limit:'render'}
}
/** A fresh owner-scoped child read already provides everything a waiting UI
 * needs. Avoid claiming/checkpointing it solely to write another waiting label.
 * Cancellation, terminal children and missing bindings always use the runner.
 */
export function waitingProductionChild(run:any){
    return run.cancel_requested===false&&['queued','running'].includes(run.state)&&['script','images'].includes(run.stage)
        &&Boolean(run.current_request_id)&&run.child?.id===run.current_request_id
        &&['queued','checking','working','reviewing','awaiting_result'].includes(run.child.state)
}
export async function startProductionRun(owner:string,body:any) {
    if(body?.confirmed!==true||!uuid.test(body.plan_id)||!/^[a-f0-9]{64}$/.test(body.expected_hash))throw new ProductionPlanError('저장된 설정을 확인하고 제작 시작을 눌러 주세요.')
    return rpc('std_story_supervision_start',{p_owner:owner,p_plan:body.plan_id,p_hash:body.expected_hash})
}
export async function controlProductionRun(owner:string,id:string,body:any) {
    if(!uuid.test(id)||!Number.isSafeInteger(body?.expected_revision)||!['cancel','retry'].includes(body.action))throw new ProductionPlanError('전체 제작 작업과 실행 상태를 확인해 주세요.')
    return rpc('std_story_supervision_control_run',{p_owner:owner,p_id:id,p_revision:body.expected_revision,p_action:body.action})
}

export type ProductionRunPorts={
    child:(id:string)=>Promise<any>
    dispatch:(message:string,context:any,receipt:any)=>Promise<any>
    checkpoint:(patch:any)=>Promise<any>
    registerProject:(id:string,attempt:number)=>Promise<any>
    prepareProject?:(id:string)=>Promise<any>
    projectScenes:(id:string)=>Promise<any[]>
    scene:(projectId:string,number:number)=>Promise<any>
    step:(id:string)=>Promise<any>
    registerImage:(id:string,attempt:number,revision:string)=>Promise<any>
    finish?:(run:any)=>Promise<any>
    cancelFinishPending?:(run:any)=>Promise<boolean>
}
// Each invocation advances one durable boundary. Script/images and final rendering
// use local workers; voice uses the existing durable TTS queue. Tests use fixtures.
export async function advanceProductionRun(run:any,ports:ProductionRunPorts) {
    const checkpoint=ports.checkpoint
    const child=run.current_request_id?await ports.child(run.current_request_id):null
    if(run.current_request_id&&!child)throw new Error('연결된 제작 요청을 찾지 못했습니다.')
    if(run.cancel_requested){
        if(await ports.cancelFinishPending?.(run))return checkpoint({detail:'전체 제작 취소 확인 중'})
        if(child&&!['completed','failed','result_failed','cancelled'].includes(child.state))return checkpoint({detail:'전체 제작 취소 확인 중'})
        return checkpoint({state:'cancelled',detail:'전체 제작이 취소되었습니다. 완료된 결과는 보존했습니다.'})
    }
    if(child&&['failed','interrupted','result_failed','cancelled','cancel_pending'].includes(child.state))return checkpoint({state:'failed',detail:isShoppingAutomation(run.plan.settings)&&child.detail?String(child.detail).slice(0,1000):'현재 단계의 작업 상태를 확인하고 같은 요청으로 다시 시도해 주세요.'})
    if(child&&child.state!=='completed')return checkpoint({detail:run.stage==='script'?'대본워커에서 대본 생성 중':'대본워커에서 씬 이미지 생성 중'})
    if(run.stage==='script'){
        if(!child){
            const result=await ports.dispatch(run.plan.message,null,{contract:'ai_chat_script_settings/v1',confirmed:true,settings:run.plan.settings.script})
            return checkpoint({detail:result?.error==='busy'?'다른 채팅 작업 완료 대기':'대본워커 수신 대기'})
        }
        if(!/^[a-f0-9]{64}$/.test(child.progress?.result?.sha256||''))throw new Error('검증된 대본 결과가 필요합니다.')
        return checkpoint({stage:'registration',detail:'생성된 대본을 웹 프로젝트에 등록 중'})
    }
    if(run.stage==='registration'){
        if(child?.id!==run.script_request_id||child?.mode!=='script_generate')throw new Error('원본 대본 요청 연결이 다릅니다.')
        const delivery=await ports.registerProject(child.id,child.attempt)
        if(isShoppingAutomation(run.plan.settings))await ports.prepareProject?.(delivery.project_id)
        const scenes=await ports.projectScenes(delivery.project_id)
        if(!scenes.length||scenes.length>1000||scenes.some((scene,i)=>scene.scene_number!==i+1))throw new Error('웹 프로젝트의 씬 순서를 확인해 주세요.')
        return checkpoint({stage:'images',project_id:delivery.project_id,scene_count:scenes.length,scene_cursor:1,current_request_id:null,detail:'웹 프로젝트 등록 완료 · 전체 씬 이미지 준비'})
    }
    if(run.stage==='images'){
        if(isStoryAnimation(run.plan.settings)){
            if(!ports.finish)throw Error('2D 자동 제작 실행 경로가 필요합니다.')
            return ports.finish(run)
        }
        if(run.scene_cursor>run.scene_count)return checkpoint({stage:'voice',current_request_id:null,detail:'대본과 전체 씬 이미지가 등록되었습니다. 음성 제작을 준비합니다.'})
        if(!child){
            const source=await ports.child(run.script_request_id)
            if(source?.state!=='completed'||source.mode!=='script_generate')throw new Error('원본 대본 상태가 바뀌었습니다.')
            const scene=await ports.scene(run.project_id,run.scene_cursor)
            if(!scene)throw new Error('이미지를 제작할 웹 씬을 찾지 못했습니다.')
            const context={project_id:run.project_id,scene_number:run.scene_cursor,source_scene_revision:scene.updated_at,scene_text:String(scene.scene_text||'').slice(0,2000),can_edit:true,view:'full_production'}
            if(isShoppingAutomation(run.plan.settings))Object.assign(context,{shopping_automation:true})
            const receipt={contract:'ai_chat_image_source/v1',source_script_request_id:source.id,source_scene_number:run.scene_cursor,source_script_sha256:source.progress.result.sha256}
            const message=isShoppingAutomation(run.plan.settings)?run.plan.message+'\n쇼핑쇼츠 자동 이미지 제작: source.settings.web_brief.shopping_image_handoffs에서 현재 scene_number의 확정 image_prompt를 사용하세요. shopping_media.referenced_image_paths의 실제 파일을 모두 view_image로 확인하고 native image_gen의 referenced_image_paths에 첨부하세요. 같은 모델 얼굴·상품 옵션·색상·디테일을 유지하고 9:16으로 제작하세요. 생성된 픽셀을 원본과 대조하고 실제 불확실성은 검토 기록에 남기세요. 라이브러리 미리보기를 생성 결과로 제출하지 마세요.':run.plan.message
            const result=await ports.dispatch(message,context,receipt)
            return checkpoint({detail:result?.error==='busy'?'다른 채팅 작업 완료 대기':'대본워커 수신 대기'})
        }
        if(child.mode!=='image_generate'||child.receipt?.source_script_request_id!==run.script_request_id||child.receipt?.source_scene_number!==run.scene_cursor)throw new Error('씬 이미지 요청의 원본 연결이 다릅니다.')
        const step=await ports.step(child.id),revision=step?.input?.context?.source_scene_revision
        if(!revision)throw new Error('이미지 제작 전의 씬 버전이 없습니다.')
        const delivered=await ports.registerImage(child.id,child.attempt,revision)
        if(!delivered.registered||!delivered.selected)return checkpoint({state:'waiting_input',detail:'웹의 현재 씬과 생성 결과를 확인한 뒤 이어서 진행해 주세요.'})
        return checkpoint({scene_cursor:run.scene_cursor+1,current_request_id:null,detail:'씬 이미지 등록 완료 · 다음 씬 준비'})
    }
    if(ports.finish&&['voice','postproduction','render'].includes(run.stage))return ports.finish(run)
    return checkpoint({state:'waiting_input',detail:'다음 제작 단계의 연결과 설정을 확인해 주세요.'})
}

export async function processProductionRuns(id?:string,interactive=false,preclaimed?:any) {
    if(id&&interactive){const row=await read(db.from('std_ai_chat_production_runs').select('stage,cancel_requested').eq('id',id).maybeSingle());if(row&&!row.cancel_requested&&['voice','postproduction','render'].includes(row.stage))return {idle:true}}
    // Only the authenticated cron coordinator supplies its already-held DB
    // lease. Public API handlers never accept this value from request bodies.
    const run=preclaimed||await read(db.rpc('std_ai_chat_production_claim',{p_id:id||null}))
    if(!run)return {idle:true}
    let progressed=false
    const checkpoint=async(patch:any)=>{
        if(Object.entries(patch).some(([key,value])=>key!=='detail'&&JSON.stringify(value)!==JSON.stringify(run[key])))progressed=true
        const saved=await rpc('std_ai_chat_production_checkpoint',{p_id:run.id,p_lease:run.lease_token,p_patch:patch})
        if(patch.state==='completed'&&patch.final_asset_id&&run.project_id){
            try{const {recordFinalPublication}=await import('./socialPublishingEvents');await recordFinalPublication(run.owner_email,run.project_id,patch.final_asset_id,new Date().toISOString())}catch{console.error('social_final_wakeup_deferred')}
        }
        return saved
    }
    const child=async(childId:string)=>{
        const row=await read(db.from('std_ai_chat_requests').select('id,mode,state,attempt,receipt,detail:progress->>detail,sha:progress->result->>sha256').eq('id',childId).eq('owner_email',run.owner_email).maybeSingle())
        return row?{...row,progress:{result:{sha256:row.sha}}}:null
    }
    try{
        await advanceProductionRun(run,{
            child,checkpoint,
            finish:async r=>{
                if(isShoppingAutomation(r.plan.settings))return advanceShoppingFinish(r,checkpoint)
                if(r.stage==='images'&&isStoryAnimation(r.plan.settings)){
                    const project=await read(db.from('std_projects').select('*').eq('id',r.project_id).eq('employee_email',r.owner_email).maybeSingle())
                    if(!project||project.submitted_at||!['claimed','in_progress'].includes(project.status))throw Error('현재 제작 가능한 내 프로젝트가 아닙니다.')
                    if(project.progress_payload?.story_artwork?.run_id===r.id){await verifyAdoptedArtwork(r,project);return checkpoint({stage:'voice',current_request_id:null,scene_cursor:r.scene_count+1,detail:'저장된 원화 채택 기록 확인 · 성우 오디션 준비'})}
                    const result=await supervision(r,'artwork',project)
                    if(!result)return checkpoint({detail:'Codex가 캐릭터·배경·표정·포즈 원화를 제작·검토하고 있습니다.'})
                    if(!await adoptArtwork(r,project,result))throw Error('원화 채택 전 프로젝트 버전이 바뀌었습니다.')
                    return checkpoint({stage:'voice',current_request_id:null,scene_cursor:r.scene_count+1,detail:'실제 인물·포즈 원화 등록 완료 · 성우 오디션 준비'})
                }
                return advanceVoiceAndRender(r,checkpoint)
            },cancelFinishPending:async r=>{if(isShoppingAutomation(r.plan.settings))await cancelShoppingRender(r);return cancelFinishPending(r)},
            dispatch:async(message,context,receipt)=>{
                const result=await read(db.rpc('std_ai_chat_production_dispatch',{p_id:run.id,p_lease:run.lease_token,p_message:message,p_context:context,p_receipt:receipt}))
                if(result?.error&&!['busy','stale'].includes(result.error))throw new Error(errors[result.error]||errors.invalid)
                return result
            },
            registerProject:(childId,attempt)=>registerChatProject(run.owner_email,childId,attempt),
            prepareProject:projectId=>prepareShoppingProject(run,projectId),
            projectScenes:async(projectId)=>{
                const project=await read(db.from('std_projects').select('id').eq('id',projectId).eq('employee_email',run.owner_email).maybeSingle())
                if(!project)throw new Error('등록된 내 프로젝트를 찾지 못했습니다.')
                return read(db.from('std_project_scenes').select('scene_number').eq('project_id',projectId).order('scene_number').limit(1000))
            },
            scene:async(projectId,number)=>{
                const project=await read(db.from('std_projects').select('id,status,submitted_at').eq('id',projectId).eq('employee_email',run.owner_email).maybeSingle())
                if(!project||project.submitted_at||!['claimed','in_progress'].includes(project.status))throw new Error('현재 편집 가능한 내 프로젝트가 아닙니다.')
                return read(db.from('std_project_scenes').select('scene_number,scene_text,updated_at').eq('project_id',projectId).eq('scene_number',number).maybeSingle())
            },
            step:(childId)=>read(db.from('std_ai_chat_production_steps').select('input').eq('run_id',run.id).eq('request_id',childId).maybeSingle()),
            registerImage:(childId,attempt,revision)=>registerChatImage(run.owner_email,childId,attempt,revision,false),
        })
    }catch(error){
        await checkpoint({state:(error instanceof ChatDeliveryError||error instanceof ProductionPlanError)&&error.status===409?'waiting_input':'failed',detail:error instanceof Error?error.message:'전체 제작 단계 처리에 실패했습니다.'})
    }
    return {processed:run.id,progressed}
}

export async function processProductionRunBatch(id?:string,interactive=false,preclaimed?:any) {
    const processed:string[]=[],deadline=Date.now()+(interactive?20000:180000)
    for(let i=0;i<8&&Date.now()<deadline;i++){
        const result=await processProductionRuns(id,interactive,i===0?preclaimed:undefined)
        if(result.idle)break
        if(result.processed)processed.push(result.processed)
        // Targeted browser wakeups must not claim/checkpoint the same waiting
        // child eight times. Global cron keeps its multi-owner batch budget.
        if(id&&result.progressed===false)break
    }
    return {processed}
}
