import {supabaseAdmin as db} from './supabaseAdmin'
import {isFlowAllScenes,flowSceneDuration} from './stdFlowAllScenes'
import {lipSyncSceneStarts,recordedSceneClockEnd} from './stdRecordedSceneClock'
import {scenePanelSource} from './stdScenePanelSource'
import {generationMimeFor,submitPromptRequest} from './stdSceneVideoRequests'
import {assetMatchesContentRevision} from './stdContentIdentity'
import {isShoppingAutomation} from './stdShoppingSettings'
import {shortsSelectedVideoScenes,shortsVideoPromptForScene} from './stdShortsProduction'
import {retainedFlowDownload,retainedFlowSubmission,rejectedFlowOutput} from './stdFlowRecovery'
import {productVideoForScene} from './shoppingProductVisuals'

async function read(query:any){const r=await query;if(r.error)throw Error('Flow 제작 상태를 확인하지 못했습니다.');return r.data}
/** Called after voice lock, one durable queue boundary per invocation. */
export async function advanceFlowClips(run:any,project:any,audio:any):Promise<string|null> {
    const shopping=isShoppingAutomation(run.plan.settings)
    const travel=shopping&&run.plan.settings.script.shopping.travel?.profile==='travel_vlog/v1'
    const ugc=shopping&&run.plan.settings?.script?.shopping?.format==='ugc_review'
    if(!shopping&&!isFlowAllScenes(run.plan.settings))return null
    const generationMime=generationMimeFor(project)
    const scenes=await read(db.from('std_project_scenes').select('*').eq('project_id',project.id).order('scene_number').limit(1000))
    if(!scenes.length||scenes.length!==run.scene_count)throw Error('전체 Flow 씬 목록이 변경되었습니다.')
    if(ugc){
        const images=await read(db.from('std_ai_chat_requests').select('id,state,context,created_at').eq('owner_email',run.owner_email)
            .eq('mode','image_generate').eq('context->>project_id',project.id).gte('created_at',run.started_at).order('created_at',{ascending:false}).limit(20))
        const active=['queued','checking','reading','working','reviewing','cancel_pending']
        if(images.some((r:any)=>active.includes(r.state)))return '착장 원화 보정 중 · 기존 녹음과 영상 접수 기록 보존'
        if(images.some((r:any)=>{const s=scenes.find((s:any)=>s.scene_number===r.context?.scene_number);return s&&r.state==='completed'
            &&Date.parse(r.created_at)>Date.parse(s.updated_at)&&r.id!==s.metadata?.ai_chat_image_selection?.request_id}))
            return '새 착장 원화의 선택·등록 확인 중 · 이전 원본으로 중복 영상 생성 보류'
    }
    const starts=lipSyncSceneStarts(project,scenes,audio,true),end=recordedSceneClockEnd(audio,true)
    starts[0]=0
    // Validate every finalized interval before paying for the first clip.
    const lengths=scenes.map((_:any,i:number)=>(starts[i+1]??end)-starts[i])
    const selected=shopping?shortsSelectedVideoScenes(project):null
    if(shopping&&selected===null)throw Error('쇼핑쇼츠의 선택 영상 계획을 확인하세요.')
    if(travel&&(scenes.length!==run.plan.settings.script.shopping.video_scene_count||scenes.some((scene:any,i:number)=>{
        const shot=productVideoForScene(project,scene.scene_number)
        return shot?.engine!=='flow'||shot.travel_profile!=='travel_vlog/v1'||!selected!.includes(scene.scene_number)||
            !Number.isFinite(lengths[i])||lengths[i]<=0||lengths[i]>7.95
    })))throw Error('여행 원본 및 각 장면의 음성 길이(8초 미만)를 확인하세요. Flow에 새 요청을 보내지 않았습니다.')
    const durations=lengths.map((s:number,i:number)=>travel?(s<=4.95?5:8):shopping?8:flowSceneDuration(s,scenes[i].scene_number))
    for(let i=0;i<scenes.length;i++) {
        const scene=scenes[i],number=scene.scene_number
        if(shopping&&!selected!.includes(number))continue
        const assets=await read(db.from('std_project_assets').select('*').eq('project_id',project.id).eq('scene_number',number)
            .in('status',['uploaded','assigned']).order('created_at',{ascending:false}).limit(100))
        const candidates=assets.filter((a:any)=>a.mime_type===generationMime&&a.metadata?.production_run_id===run.id
            &&(!ugc||a.metadata?.input?.scene_revision===scene.updated_at))
        const reusable=(a:any)=>!ugc||!rejectedFlowOutput(a)
        const job=candidates.find((a:any)=>a.metadata.state==='ready')||candidates.find((a:any)=>ugc&&(a.metadata.delivery_reassessment===true||a.metadata.review_profile_recovery===true)&&['queued','processing'].includes(a.metadata.state))||candidates.find((a:any)=>reusable(a)&&retainedFlowDownload(a))||candidates.find((a:any)=>reusable(a)&&retainedFlowSubmission(a))||candidates[0]
        let retryOf:string|null=null
        if(job){
            const m=job.metadata
            if(m.input.scene_revision!==scene.updated_at)throw Error(`${number}번 씬이 Flow 접수 후 변경되었습니다. 원본과 생성 기록을 확인해 주세요.`)
            if(['failed','stale','cancelled'].includes(m.state)){
                const after=run.voice_review?.shopping_retry_after||''
                // A user-initiated resume after credit exhaustion must reuse the frozen job.
                const noCredits=travel&&m.state==='failed'&&m.phase==='needs_attention'&&String(m.error).includes('Flow 크레딧이 부족')
                if(shopping&&(retainedFlowSubmission(job)||noCredits)&&!(ugc&&rejectedFlowOutput(job))){
                    if(m.state!=='stale'&&after&&Date.parse(after)>Date.parse(job.updated_at)){
                        const stamp=new Date().toISOString()
                        const recovered=await read(db.from('std_project_assets').update({status:'uploaded',updated_at:stamp,metadata:{...m,state:'queued',worker_token:null,attempts:0,next_attempt_at:0,error:'',
                            recovery_history:[...(m.recovery_history||[]),{state:m.state,phase:m.phase,error:m.error,at:job.updated_at}].slice(-10),download_recovery_after:after}})
                            .eq('id',job.id).eq('project_id',project.id).eq('updated_at',job.updated_at).select('id'))
                        if(!recovered?.length)throw Error('저장된 Flow 복구 상태가 변경되었습니다. 다시 확인해 주세요.')
                        if(noCredits)return '기존 여행 컷으로 Flow 생성 재개'
                        return '저장된 Flow 영상으로 후처리 복구 · 추가 생성 접수 없음'
                    }
                    if(noCredits)throw Error(m.error)
                    throw Error(`${number}번 씬 Flow 후처리: ${m.error||m.state} · 기존 접수와 파일을 보존했습니다. 수정 후 같은 작업을 복구해 주세요.`)
                }
                const count=assets.filter((a:any)=>a.mime_type===generationMime&&a.metadata?.production_run_id===run.id&&(!after||Date.parse(a.created_at)>Date.parse(after))).length
                if(shopping&&!travel&&m.state==='failed'&&count<3)retryOf=job.id
                else throw Error(`${number}번 씬 Flow: ${m.error||m.state}`)
            }
            if(m.state==='ready'){
                const clip=assets.find((a:any)=>a.id===m.clip_id&&a.asset_type==='video'&&a.metadata?.provider===(productVideoForScene(project,number)?.engine||'flow')&&a.metadata?.generation_job_id===job.id&&assetMatchesContentRevision(project,a))
                if(!clip||clip.metadata?.sha256!==m.registration_readback?.sha256)throw Error(`${number}번 씬 Flow 결과의 파일·등록 연결을 확인해 주세요.`)
                if(!shopping&&Number(m.input.scene_duration)+.04<lengths[i])throw Error(`${number}번 씬의 확정 길이가 생성 클립보다 길어졌습니다. 씬 구성을 확인해 주세요.`)
                continue
            }
            if(!retryOf)return `${travel?'여행쇼츠':shopping?'쇼핑쇼츠 선택':'전체 씬'} Flow 영상 ${i+1}/${scenes.length} · ${m.phase||'대기'}`
        }
        const source=scenePanelSource(project,scene,assets)
        if(!source)throw Error(`${number}번 씬의 검토된 원화를 확인해 주세요.`)
        const feedback=ugc&&retryOf&&job?.metadata?.output_review?.notes?.length
            ?'\nPREVIOUS ACTUAL OUTPUT WAS REJECTED. Repair these observed defects while preserving the approved action and original identity/product. Keep every hand inside the frame throughout; never conceal a defect with cropping. '+job.metadata.output_review.notes.filter((n:any)=>typeof n==='string').join(' ').slice(0,1500):''
        const response=await submitPromptRequest(new Request('https://studio.airing.work/api/std/projects/'+project.id+'/scene-video',{
            method:'POST',body:JSON.stringify({scene_number:number,image_url:source.url,...(retryOf?{retry_of:retryOf}:{}),duration:durations[i],scene_seconds:['source_photo_motion','source_product_video'].includes(productVideoForScene(project,number)?.engine)?lengths[i]:shopping?Math.min(8,lengths[i]):lengths[i],aspect:shopping?'9:16':'16:9',camera:travel?'follow':'fixed',
                instructions:travel?'원본 공간의 구조와 색을 유지하고 계획한 드론 접근 또는 실내 짐벌 시점 이동을 한 컷으로 촬영하세요. 실제 깊이감과 자연스러운 시차를 보여주세요. 간판, 이름, 로고, 글자, 인물, 소리, 새로운 시설을 추가하지 마세요.':productVideoForScene(project,number)?'상품 원본 사진의 실제 구도와 디테일을 읽히는 홍보 컷으로 구성하세요. 계획된 카메라 이동과 정보 공개를 수행하고 상품 형상·색상·봉제·글자를 보존하세요. 사진 연출과 AI 생성 영상을 구분하고 상품 기능·효과를 창작하지 마세요. 무음.':shopping?'쇼핑쇼츠 선택 영상. 현재 상품·모델 원본을 보존하고 승인된 짧은 제자리 동작만 수행하세요. 고정 카메라, 얼굴·상품 디테일 보호, 무음. 상품 기능·착용 효과를 창작하지 마세요.':'전체 씬 Flow 제작. 현재 씬의 대본·원화와 앞뒤 연속성을 지키고, 고정 카메라에서 짧고 읽기 쉬운 손짓·시선·표정 연기를 구성하세요. 캐릭터 이동·달리기·정지화면 반복 없이 씬 길이를 채우고 생성 음성은 제외하세요.',existing_prompt:(shopping?shortsVideoPromptForScene(project,number):scene.video_prompt||'')+feedback})
        }),{params:{projectId:project.id}},true,{context:{project,scene,owner:run.owner_email,userId:project.user_id},project,assets,batchId:run.id,productionRun:run})
        const result=await response.json()
        if(!response.ok||!result.job)throw Error(result.error||`${number}번 씬 Flow 접수 실패`)
        if(shopping&&result.job.batch_id!==run.id)throw Error(`${number}번 씬에 다른 영상 생성 작업이 있습니다. 현재 작업을 보존했습니다.`)
        return `전체 씬 Flow 영상 ${i+1}/${scenes.length} · 생성 요청 접수`
    }
    return null
}
