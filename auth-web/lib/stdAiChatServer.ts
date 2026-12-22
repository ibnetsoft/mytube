import {ChatDeliveryError,chatDelivery,registerChatProject,registerChatImage} from './stdAiChatDelivery'
import { readChatCursor, type ChatCursor } from './stdAiChatSnapshot'
import { chatSnapshotResponse } from './stdAiChatDeltaServer'
import { validatedScriptSettings } from './stdAiChatProduction'
import { supabaseAdmin as db } from './supabaseAdmin'
import { requireStdUser } from './stdWeb'
import {ProductionPlanError,productionPlans,productionChannels,saveProductionPlan} from './stdAiChatProductionPlans'
import {productionRuns,startProductionRun,controlProductionRun,processProductionRunBatch} from './stdAiChatProductionRuns'
import {finishVoiceState,finishVoiceAction,finishMedia} from './stdAiChatVoiceFinish'
import {pairExecutionServer,executionConnection} from './stdExecutionServer'
import {chatRowCache} from './stdAiChatRowCache'

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const terminal = ['completed','failed','interrupted','result_failed','cancelled']
const columns = 'id,mode,state,attempt,context,receipt,progress,created_at,updated_at,parent_request_id,reply_locale'
const headColumns = 'id,poll_revision'
export class ChatError extends Error { constructor(message: string, public status=409) { super(message) } }
const failure: Record<string,string> = { busy:'현재 요청이 끝난 뒤 보내 주세요.',identity:'같은 요청 ID의 내용이 변경되었습니다.',stale:'작업 회차가 바뀌었습니다.',missing:'요청을 찾지 못했습니다.',state:'현재 상태에서는 이 동작을 실행할 수 없습니다.',parent:'완료된 씬 수정 요청을 찾지 못했습니다.' }
async function rpc(name:string,args:any) {
    const {data,error}=await db.rpc(name,args)
    if(error) throw new ChatError('채팅 저장소에 연결하지 못했습니다.',503)
    if(data?.error) throw new ChatError(failure[data.error]||'채팅 요청 정보를 확인해 주세요.')
    return data
}
async function ownedProject(owner:string,id:string) {
    if(!uuid.test(id)) throw new ChatError('프로젝트를 찾지 못했습니다.',404)
    const {data,error}=await db.from('std_projects').select('id,title,status,shopping_contract:project_payload->shopping_automation->>contract').eq('id',id).eq('employee_email',owner).maybeSingle()
    if(error) throw new ChatError('프로젝트 확인에 실패했습니다.',503)
    if(!data||['canceled','cancelled'].includes(data.status)) throw new ChatError('프로젝트를 찾지 못했습니다.',404)
    return data
}
export async function ownedChat(owner:string,id:string,privateData=false):Promise<any> {
    if(!uuid.test(id)) throw new ChatError('요청을 찾지 못했습니다.',404)
    const {data,error}=await db.from('std_ai_chat_requests').select(privateData?'*':columns).eq('id',id).eq('owner_email',owner).maybeSingle()
    if(error) throw new ChatError('채팅 요청을 읽지 못했습니다.',503)
    if(!data) throw new ChatError('요청을 찾지 못했습니다.',404)
    return data
}
function task(row:any) {
    const labels:Record<string,string>={queued:'통합워커 수신 대기',checking:'요청 확인 중',cancelling:'통합워커에 취소를 요청했습니다.',cancelled:'요청 실행이 취소됐습니다.',interrupted:'작업자 연결이 끊겼습니다. 종료 확인 후 재시도할 수 있습니다.',cancel_pending:'기존 작업자의 실제 종료 확인이 필요합니다.'}
    return {...row.progress,id:row.id,mode:row.mode,context:row.context,receipt:row.receipt,state:row.state,attempt:row.attempt,reply_locale:row.reply_locale,
        created_at:Date.parse(row.created_at)/1000,updated_at:Date.parse(row.updated_at)/1000,source_revision:row.updated_at,
        detail:labels[row.state]||row.progress?.detail||'통합워커 작업 중'}
}
export async function chatState(owner:string,before?:string|null,includeIds:string[]=[],cursor:ChatCursor|null=null) {
    try{await pairExecutionServer(db,owner)}catch{throw new ChatError('작업 서버 연결 상태를 확인하지 못했습니다.',503)}
    let query=db.from('std_ai_chat_messages').select('seq,role,text,request_id,attempt,created_at').eq('owner_email',owner).order('seq',{ascending:Boolean(cursor)}).limit(60)
    if(before&&/^\d+$/.test(before)) query=query.lt('seq',before)
    if(cursor) query=query.gt('seq',cursor.after)
    const {data:messages,error}=await query
    if(error) throw new ChatError('채팅 기록을 읽지 못했습니다.',503)
    const ids=[...new Set([...(messages||[]).map(m=>m.request_id),...includeIds.filter(id=>uuid.test(id)).slice(0,100)])]
    const pairing=await db.from('std_ai_chat_worker_owners').select('worker_id').eq('owner_email',owner).eq('enabled',true).limit(50)
    if(pairing.error)throw new ChatError('통합워커 연결 정보를 읽지 못했습니다.',503)
    const workerIds=(pairing.data||[]).map(r=>r.worker_id)
    const [history,active,workers]=await Promise.all([
        ids.length?db.from('std_ai_chat_requests').select(headColumns).eq('owner_email',owner).in('id',ids):Promise.resolve({data:[],error:null}),
        db.from('std_ai_chat_requests').select(headColumns).eq('owner_email',owner).not('state','in','('+terminal.join(',')+')').limit(1),
        workerIds.length?db.from('std_ai_chat_workers').select('id,label,heartbeat_at,status').in('id',workerIds).gte('heartbeat_at',new Date(Date.now()-90000).toISOString()).neq('status','stopped').limit(50):Promise.resolve({data:[],error:null}),
    ])
    if(history.error||active.error||workers.error) throw new ChatError('작업 상태를 읽지 못했습니다.',503)
    const actions=ids.length?await db.from('std_ai_chat_requests').select(headColumns).eq('owner_email',owner).eq('mode','version').in('parent_request_id',ids).order('created_at',{ascending:false}).limit(60):{data:[],error:null}
    if(actions.error) throw new ChatError('버전 선택 상태를 읽지 못했습니다.',503)
    const heads=[...new Map([...(history.data||[]),...(active.data||[]),...(actions.data||[])].map((r:any)=>[r.id,r])).values()]
    const hydrated=await chatRowCache.read(owner,heads,async changedIds=>{
        const r=await db.from('std_ai_chat_requests').select(columns+',poll_revision').eq('owner_email',owner).in('id',changedIds)
        if(r.error)throw new ChatError('작업 변경을 읽지 못했습니다.',503)
        return r.data||[]
    })
    const allRows=new Map<string,any>(hydrated.map(r=>[r.id,r]))
    const rows=new Map<string,any>([...(history.data||[]),...(active.data||[])].flatMap((r:any)=>allRows.has(r.id)?[[r.id,allRows.get(r.id)] as [string,any]]:[]))
    const actionRows:any[]=(actions.data||[]).flatMap((r:any)=>allRows.has(r.id)?[allRows.get(r.id)]:[])
    const sourceIds=[...new Set([...rows.values()].flatMap((r:any)=>r.mode==='script_generate'?[r.id]:r.receipt?.source_script_request_id?[r.receipt.source_script_request_id]:[]))]
    const [deliveryLinks,imageLinks]=await Promise.all([
        sourceIds.length?db.from('std_ai_chat_project_links').select('source_request_id,project_id').eq('owner_email',owner).in('source_request_id',sourceIds):Promise.resolve({data:[],error:null}),
        ids.length?db.from('std_ai_chat_image_links').select('request_id,attempt,project_id,scene_number').eq('owner_email',owner).in('request_id',ids):Promise.resolve({data:[],error:null}),
    ])
    if(deliveryLinks.error||imageLinks.error)throw new ChatError('프로젝트 등록 연결을 읽지 못했습니다.',503)
    const delivery=(r:any)=>{const link=(deliveryLinks.data||[]).find((l:any)=>l.source_request_id===(r.mode==='script_generate'?r.id:r.receipt?.source_script_request_id)),image=(imageLinks.data||[]).find((l:any)=>l.request_id===r.id&&l.attempt===r.attempt);return {project_id:image?.project_id||link?.project_id||(r.mode==='image_generate'?r.context?.project_id:null),registered:r.mode==='script_generate'?Boolean(link):Boolean(image),scene_number:image?.scene_number||r.receipt?.source_scene_number||r.context?.scene_number||1}}
    const response=chatSnapshotResponse({messages:(cursor?[...(messages||[])]:[...(messages||[])].reverse()).map(m=>({...m,at:Date.parse(m.created_at)/1000,context:rows.get(m.request_id)?.context,mode:rows.get(m.request_id)?.mode})),
        tasks:Object.fromEntries([...rows.values()].filter(r=>r.mode!=='version').map(r=>[r.id,{...task(r),delivery:delivery(r)}])),
        actions:actionRows.map(r=>({...task(r),parent_request_id:r.parent_request_id})),
        state:active.data?.length?'running':'idle',error:'',...executionConnection(workerIds,workers.data||[]),worker_paired:workerIds.length>0,worker_connections:workers.data||[],
        ...(cursor?{has_more:messages?.length===60}:{older_cursor:messages?.length===60?String(messages[messages.length-1].seq):null})},cursor)
    if(cursor){
        const changedIds=[...Object.keys(response.tasks),...response.actions.map((a:any)=>a.id)]
        if(changedIds.length){
            // Worker replies can UPSERT the same seq. Refresh affected visible replies as well as inserts.
            const edited=await db.from('std_ai_chat_messages').select('seq,role,text,request_id,attempt,created_at')
                .eq('owner_email',owner).eq('role','assistant').in('request_id',changedIds)
                .gte('seq',cursor.window_start).lte('seq',cursor.after).order('seq',{ascending:true}).limit(60)
            if(edited.error)throw new ChatError('작업 응답 변경을 읽지 못했습니다.',503)
            response.messages=[...(edited.data||[]).map(m=>{
                const row=rows.get(m.request_id)||actionRows.find((a:any)=>a.id===m.request_id)
                return {...m,at:Date.parse(m.created_at)/1000,context:row?.context,mode:row?.mode}
            }),...response.messages]
        }
    }
    return response
}
export async function enqueueChat(owner:string,body:any,motionGrant?:string) {
    const locale=body?.locale??'ko'
    if(!['ko','en','vi','th'].includes(locale))throw new ChatError('채팅 언어를 확인해 주세요.',400)
    if(!uuid.test(body?.request_id)||typeof body.message!=='string'||!body.message.trim()||body.message.length>12000||!['chat','scene_edit','script_generate','image_generate'].includes(body.mode)) throw new ChatError('올바르지 않은 채팅 요청입니다.',400)
    const previous=await db.from('std_ai_chat_requests').select('id,message,mode,context,receipt,state,reply_locale,action').eq('id',body.request_id).eq('owner_email',owner).maybeSingle()
    if(previous.error)throw new ChatError('기존 채팅 요청을 확인하지 못했습니다.',503)
    if(previous.data){
        const stored=previous.data
        // A lost HTTP response may be retried after the worker has already bound
        // a chat command. Compare with the submitted identity, not its target.
        const row=stored.action?.contract==='ai_chat_dispatch/v1'?{...stored,mode:stored.action.submitted_mode,context:stored.action.submitted_context,receipt:stored.action.submitted_receipt}:stored
        if(row.reply_locale!==locale||row.message!==body.message.trim()||row.mode!==body.mode||row.context?.project_id!==(body.context?.project_id)||row.context?.scene_number!==(body.context?.scene_number)
            ||JSON.stringify(row.receipt?.settings)!==JSON.stringify(body.receipt?.settings)||row.receipt?.source_script_request_id!==body.receipt?.source_script_request_id||row.receipt?.source_scene_number!==body.receipt?.source_scene_number||row.receipt?.draft_revision!==body.receipt?.draft_revision||row.receipt?.direction!==body.receipt?.direction)throw new ChatError('같은 요청 ID의 내용이 변경되었습니다.')
        return {id:row.id,state:row.state}
    }
    let context=null,receipt=null
    if(body.context){
        const project=await ownedProject(owner,body.context.project_id)
        const number=body.context.scene_number
        if(number!==null&&(!Number.isSafeInteger(number)||number<1)) throw new ChatError('씬 번호를 확인해 주세요.',400)
        const {data:scene,error}=number?await db.from('std_project_scenes').select('scene_number,scene_text,metadata,updated_at').eq('project_id',project.id).eq('scene_number',number).maybeSingle():{data:null,error:null}
        if(error||number&&!scene) throw new ChatError('대상 씬을 확인하지 못했습니다.')
        context={source_scene_revision:scene?.updated_at||null,project_id:project.id,project_title:project.title,view:String(body.context.view||'').slice(0,80),scene_number:number,
            cut_id:String(scene?.metadata?.cut_id||'').slice(0,100),scene_text:String(scene?.scene_text||'').slice(0,2000),direction:String(body.context.direction||'').slice(0,3000),can_edit:Boolean(scene)}
        if(body.mode==='image_generate'&&project.shopping_contract==='shopping_video_settings/v1')Object.assign(context,{shopping_automation:true})
        if(body.mode==='scene_edit'){
            const draft=scene?.metadata?.scene_ae_draft
            if(!draft||body.receipt?.stage!=='direction_saved'||body.receipt.project_id!==project.id||body.receipt.scene_number!==number||body.receipt.draft_revision!==draft.revision||body.receipt.direction!==draft.direction) throw new ChatError('씬 지시가 바뀌었습니다. 웹의 현재 편집을 확인해 주세요.')
            if(!String(draft.direction).endsWith('[AI채팅 수정 요청]\n'+body.message.trim()))throw new ChatError('요청 원문이 현재 씬 지시에 저장되지 않았습니다. 웹에서 씬 수정 요청으로 다시 보내 주세요.')
            receipt={project_id:project.id,scene_number:number,draft_revision:draft.revision,direction:draft.direction,stage:'direction_saved'}
        }
    }else if(body.mode==='scene_edit') throw new ChatError('수정할 프로젝트와 씬을 선택해 주세요.')
    if(body.mode==='script_generate'){
        if(body.receipt?.contract!=='ai_chat_script_settings/v1'||body.receipt?.confirmed!==true)throw new ChatError('제작 설정을 확인하고 대본 생성 시작을 눌러 주세요.')
        try{receipt={contract:'ai_chat_script_settings/v1',confirmed:true,settings:validatedScriptSettings(body.receipt.settings)}}catch(e){throw new ChatError(e instanceof Error?e.message:'제작 설정을 확인해 주세요.',400)}
    }
    if(body.mode==='image_generate'&&body.receipt?.source_script_request_id){
        const source=await ownedChat(owner,body.receipt.source_script_request_id)
        if(source.mode!=='script_generate'||source.state!=='completed'||!source.progress?.result?.sha256)throw new ChatError('완료된 내 대본 요청을 선택해 주세요.')
        const scene=body.receipt.source_scene_number
        if(!Number.isSafeInteger(scene)||scene<1||scene>999)throw new ChatError('대본의 이미지 대상 씬을 선택해 주세요.')
        receipt={contract:'ai_chat_image_source/v1',source_script_request_id:source.id,source_scene_number:scene,source_script_sha256:source.progress.result.sha256}
    }
    try{await pairExecutionServer(db,owner)}catch{throw new ChatError('작업 서버 연결 상태를 확인하지 못했습니다.',503)}
    if(motionGrant)receipt={...receipt,motion_grant:motionGrant}
    return rpc('std_ai_chat_enqueue_localized',{p_owner:owner,p_id:body.request_id,p_message:body.message.trim(),p_mode:body.mode,p_context:context,p_receipt:receipt,p_locale:locale})
}
export async function imageArtifact(owner:string,id:string) {
    const row=await ownedChat(owner,id,true)
    if(row.mode!=='image_generate'||row.state!=='completed')throw new ChatError('완료된 이미지 요청을 선택해 주세요.')
    const {data,error}=await db.from('std_ai_chat_artifacts').select('*').eq('request_id',id).eq('attempt',row.attempt).eq('owner_email',owner).maybeSingle()
    if(error||!data||data.id!==row.progress?.result?.artifact_id||data.sha256!==row.progress?.result?.sha256)throw new ChatError('이미지 결과 연결을 확인하지 못했습니다.',404)
    return data
}
export async function videoComparison(owner:string,id:string) {
    const row=await ownedChat(owner,id,true),runtime=row.runtime?.tasks?.[id]
    if(row.state!=='completed'||row.mode!=='scene_edit'||!runtime?.result) throw new ChatError('완료된 씬 수정 요청에서 비교할 수 있습니다.')
    await ownedProject(owner,row.context.project_id)
    const beforeId=runtime._baseline?.asset_id,afterId=runtime.result.asset_id
    if(!uuid.test(beforeId||'')||!uuid.test(afterId||'')||beforeId===afterId) throw new ChatError('이전 영상 기준이 기록되지 않은 요청입니다.')
    const {data:assets,error}=await db.from('std_project_assets').select('id,status,metadata').eq('project_id',row.context.project_id).eq('scene_number',row.context.scene_number).eq('asset_type','video').in('id',[beforeId,afterId]).in('status',['uploaded','assigned'])
    if(error||assets?.length!==2) throw new ChatError('보관된 영상 버전을 확인하지 못했습니다.')
    const media=(identity:string)=>{const a=assets.find(a=>a.id===identity)!;return {...a.metadata?.result,...a.metadata}}
    const before=media(beforeId),after=media(afterId)
    if(after.sha256!==runtime.result.sha256||after.ai_chat_request_id!==id||runtime._attempt_id&&after.ai_chat_attempt_id!==runtime._attempt_id||after.source_draft_revision!==row.receipt.draft_revision) throw new ChatError('수정 결과의 요청 연결이 바뀌었습니다.')
    if(!/^[a-f0-9]{64}$/.test(before.sha256||'')||(runtime._baseline?.sha256||after.source_prior_sha256)&&before.sha256!==(runtime._baseline?.sha256||after.source_prior_sha256)) throw new ChatError('수정 전 영상의 파일 기록이 바뀌었습니다.')
    const {data:scene,error:sceneError}=await db.from('std_project_scenes').select('updated_at,metadata').eq('project_id',row.context.project_id).eq('scene_number',row.context.scene_number).single()
    if(sceneError) throw new ChatError('현재 영상 선택을 읽지 못했습니다.')
    const meta=scene.metadata||{},pointer=meta.director_visual_preview||{}
    const selected=meta.video_asset_id===beforeId&&pointer.asset_id===beforeId&&pointer.sha256===before.sha256?'before':meta.video_asset_id===afterId&&pointer.asset_id===afterId&&pointer.sha256===after.sha256?'after':'other'
    return {revision:scene.updated_at,selected,can_restore:selected==='after',can_reapply:selected==='before'&&meta.ai_chat_video_selection?.request_id===id,
        before:{asset_id:beforeId,sha256:before.sha256},after:{asset_id:afterId,sha256:after.sha256},_media:{before,after},_row:row}
}
export async function chatApi(req:Request,parts:string[]=[]):Promise<Response> {
    const headers={'Cache-Control':'private, no-store','Vary':'Authorization, Cookie, x-impersonate-email, x-std-chat-cursor'}
    try{
        const auth=await requireStdUser(req);if(!auth.ok)return auth.response
        const owner=auth.requester.email.toLowerCase()
        if(parts[0]==='production-runs'){
            if(parts.length===3&&parts[2]==='voice'){
                if(req.method==='GET')return Response.json(await finishVoiceState(owner,parts[1]),{headers})
                if(req.method==='POST'){await finishVoiceAction(owner,parts[1],await req.json());return Response.json(await productionRuns(owner),{headers})}
            }
            if(parts.length===3&&parts[2]==='media'&&req.method==='GET')return Response.json(await finishMedia(owner,parts[1],new URL(req.url).searchParams.get('asset')||''),{headers})
            if(parts.length===1&&req.method==='GET')return Response.json(await productionRuns(owner),{headers})
            if(parts.length===1&&req.method==='POST'){
                const run=await startProductionRun(owner,await req.json())
                await processProductionRunBatch(run.id,true)
                return Response.json(await productionRuns(owner),{headers})
            }
            if(parts.length===2&&req.method==='POST'){
                await controlProductionRun(owner,parts[1],await req.json())
                await processProductionRunBatch(parts[1],true)
                return Response.json(await productionRuns(owner),{headers})
            }
            if(parts.length===3&&parts[2]==='advance'&&req.method==='POST'){
                const owned=await productionRuns(owner)
                if(!owned.runs.some((run:any)=>run.id===parts[1]))throw new ProductionPlanError('전체 제작 작업을 찾지 못했습니다.',404)
                await processProductionRunBatch(parts[1],true)
                return Response.json(await productionRuns(owner),{headers})
            }
        }
        if(parts.length===1&&parts[0]==='production-plans'){
            if(req.method==='GET'){
                const [history,channels]=await Promise.all([productionPlans(owner),productionChannels()])
                return Response.json({...history,channels},{headers})
            }
            if(req.method==='POST')return Response.json(await saveProductionPlan(owner,await req.json()),{headers})
        }
        if(!parts.length){
            if(req.method==='GET'){
                const url=new URL(req.url),ids=(url.searchParams.get('requests')||'').split(',')
                const before=url.searchParams.get('before')
                const cursor=before?null:readChatCursor(req.headers.get('x-std-chat-cursor'),ids)
                return Response.json(await chatState(owner,before,ids,cursor),{headers})
            }
            if(req.method==='POST'){
                const body=await req.json();let motionGrant:string|undefined
                // Impersonation and unverified email/profile matches never delegate Native.
                const {isMotionPilotEmail}=await import('./airMotionPilot')
                if(isMotionPilotEmail(owner)&&!req.headers.has('x-impersonate-email')){
                    let subject
                    try{subject=await (await import('./airMotionPilotSession')).requireMotionPilotSession(req,auth.requester)}catch{/* Other tools retain their normal authorization. */}
                    if(subject&&typeof body.request_id==='string')motionGrant=(await import('./stdSceneToolGrant')).issueSceneMotionGrant(body.request_id,subject)
                }
                await enqueueChat(owner,body,motionGrant);return Response.json(await chatState(owner),{headers})
            }
        }
        if(parts[0]==='requests'&&parts.length===3){
            const [,id,action]=parts
            if(req.method==='GET'&&action==='delivery')return Response.json(await chatDelivery(owner,id),{headers})
            if(req.method==='GET'&&action==='image'){
                const artifact=await imageArtifact(owner,id)
                const {downloadGcsObject}=await import('./gcsStorage')
                const {createHash}=await import('node:crypto')
                const bytes=await downloadGcsObject({bucket:artifact.bucket,objectPath:artifact.object_path})
                if(bytes.length!==artifact.file_size||createHash('sha256').update(bytes).digest('hex')!==artifact.sha256)throw new ChatError('이미지 파일 검증에 실패했습니다.',502)
                return new Response(new Uint8Array(bytes),{headers:{...headers,'Content-Type':artifact.mime_type,'X-Content-SHA256':artifact.sha256,'Content-Disposition':'inline; filename="ai-chat-image.png"'}})
            }
            if(req.method==='GET'&&['comparison','media'].includes(action)){
                const {_media,_row,...comparison}=await videoComparison(owner,id)
                if(action==='comparison')return Response.json(comparison,{headers})
                const version=new URL(req.url).searchParams.get('version')||'after'
                if(version!=='before'&&version!=='after')throw new ChatError('영상 버전을 확인해 주세요.',400)
                const media=_media[version]
                if(!media.gcs_bucket||!media.gcs_path)throw new ChatError('영상 저장소를 찾지 못했습니다.',404)
                return Response.json({url:'/api/std/projects/'+_row.context.project_id+'/assets/file?assetId='+comparison[version].asset_id,sha256:comparison[version].sha256},{headers})
            }
            if(req.method==='POST'){
                const body=await req.json()
                const focus=[id]
                if(!Number.isSafeInteger(body.expected_attempt)||body.expected_attempt<1)throw new ChatError('실행 회차가 필요합니다.',400)
                if(action==='register-project'){
                    await registerChatProject(owner,id,body.expected_attempt)
                    return Response.json(await chatState(owner,null,focus),{headers})
                }
                if(action==='register-image'){
                    if(body.expected_revision!==null&&typeof body.expected_revision!=='string'||typeof body.replace!=='boolean')throw new ChatError('씬 등록 버전을 확인해 주세요.',400)
                    await registerChatImage(owner,id,body.expected_attempt,body.expected_revision,body.replace)
                    return Response.json(await chatState(owner,null,focus),{headers})
                }
                if(['cancel','retry'].includes(action)){
                    const target=await ownedChat(owner,id);if(target.parent_request_id)focus.push(target.parent_request_id)
                    await rpc('std_ai_chat_control',{p_owner:owner,p_id:id,p_attempt:body.expected_attempt,p_action:action})
                }else if(action==='select-version'){
                    if(!['before','after'].includes(body.version)||typeof body.expected_revision!=='string'||!uuid.test(body.request_id))throw new ChatError('버전 선택 정보를 확인해 주세요.',400)
                    const prior=await db.from('std_ai_chat_requests').select('id,parent_request_id,action,owner_email').eq('id',body.request_id).eq('owner_email',owner).maybeSingle()
                    if(prior.error)throw new ChatError('버전 선택 요청을 확인하지 못했습니다.',503)
                    if(prior.data){
                        if(prior.data.parent_request_id!==id||prior.data.action?.version!==body.version||prior.data.action?.expected_revision!==body.expected_revision||prior.data.action?.expected_attempt!==body.expected_attempt)throw new ChatError('같은 요청 ID의 내용이 변경되었습니다.')
                        return Response.json(await chatState(owner,null,focus),{headers})
                    }
                    const {_row,...comparison}=await videoComparison(owner,id)
                    if(_row.attempt!==body.expected_attempt||comparison.revision!==body.expected_revision)throw new ChatError('비교 후 씬이 변경됐습니다. 선택 상태를 다시 확인해 주세요.')
                    if(body.version==='before'&&!comparison.can_restore||body.version==='after'&&!comparison.can_reapply)throw new ChatError('현재 선택에서는 해당 버전을 적용할 수 없습니다.')
                    await rpc('std_ai_chat_enqueue',{p_owner:owner,p_id:body.request_id,p_message:'',p_mode:'version',p_context:_row.context,p_receipt:_row.receipt,p_parent:id,
                        p_action:{version:body.version,expected_revision:body.expected_revision,expected_attempt:body.expected_attempt}})
                }else throw new ChatError('요청을 찾지 못했습니다.',404)
                return Response.json(await chatState(owner,null,focus),{headers})
            }
        }
        throw new ChatError('요청을 찾지 못했습니다.',404)
    }catch(error){return Response.json({error:error instanceof ChatError||error instanceof ChatDeliveryError||error instanceof ProductionPlanError?error.message:'채팅 요청을 처리하지 못했습니다.'},{status:error instanceof ChatError||error instanceof ChatDeliveryError||error instanceof ProductionPlanError?error.status:503,headers})}
}
