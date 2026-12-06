import { supabaseAdmin as db } from './supabaseAdmin'
import { requireStdUser } from './stdWeb'

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const terminal = ['completed','failed','interrupted','result_failed','cancelled']
const columns = 'id,mode,state,attempt,context,receipt,progress,created_at,updated_at,parent_request_id'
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
    const {data,error}=await db.from('std_projects').select('id,title,status').eq('id',id).eq('employee_email',owner).maybeSingle()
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
    return {...row.progress,id:row.id,mode:row.mode,context:row.context,receipt:row.receipt,state:row.state,attempt:row.attempt,
        created_at:Date.parse(row.created_at)/1000,updated_at:Date.parse(row.updated_at)/1000,
        detail:labels[row.state]||row.progress?.detail||'통합워커 작업 중'}
}
export async function chatState(owner:string,before?:string|null,includeIds:string[]=[]) {
    let query=db.from('std_ai_chat_messages').select('seq,role,text,request_id,attempt,created_at').eq('owner_email',owner).order('seq',{ascending:false}).limit(60)
    if(before&&/^\d+$/.test(before)) query=query.lt('seq',before)
    const {data:messages,error}=await query
    if(error) throw new ChatError('채팅 기록을 읽지 못했습니다.',503)
    const ids=[...new Set([...(messages||[]).map(m=>m.request_id),...includeIds.filter(id=>uuid.test(id)).slice(0,100)])]
    const pairing=await db.from('std_ai_chat_worker_owners').select('worker_id').eq('owner_email',owner).eq('enabled',true).limit(50)
    if(pairing.error)throw new ChatError('통합워커 연결 정보를 읽지 못했습니다.',503)
    const workerIds=(pairing.data||[]).map(r=>r.worker_id)
    const [history,active,workers]=await Promise.all([
        ids.length?db.from('std_ai_chat_requests').select(columns).eq('owner_email',owner).in('id',ids):Promise.resolve({data:[],error:null}),
        db.from('std_ai_chat_requests').select(columns).eq('owner_email',owner).not('state','in','('+terminal.join(',')+')').limit(1),
        workerIds.length?db.from('std_ai_chat_workers').select('label,heartbeat_at,status').in('id',workerIds).gte('heartbeat_at',new Date(Date.now()-90000).toISOString()).neq('status','stopped').limit(1):Promise.resolve({data:[],error:null}),
    ])
    if(history.error||active.error||workers.error) throw new ChatError('작업 상태를 읽지 못했습니다.',503)
    const rows=new Map<string,any>([...(history.data||[]),...(active.data||[])].map((r:any)=>[r.id,r]))
    const actions=ids.length?await db.from('std_ai_chat_requests').select(columns).eq('owner_email',owner).eq('mode','version').in('parent_request_id',ids).order('created_at',{ascending:false}).limit(60):{data:[],error:null}
    if(actions.error) throw new ChatError('버전 선택 상태를 읽지 못했습니다.',503)
    return {messages:[...(messages||[])].reverse().map(m=>({...m,at:Date.parse(m.created_at)/1000,context:rows.get(m.request_id)?.context,mode:rows.get(m.request_id)?.mode})),
        tasks:Object.fromEntries([...rows.values()].filter(r=>r.mode!=='version').map(r=>[r.id,task(r)])),
        actions:(actions.data||[]).map(r=>({...task(r),parent_request_id:r.parent_request_id})),
        state:active.data?.length?'running':'idle',error:'',worker_online:Boolean(workers.data?.length),worker_paired:workerIds.length>0,
        older_cursor:messages?.length===60?String(messages[messages.length-1].seq):null}
}
export async function enqueueChat(owner:string,body:any) {
    if(!uuid.test(body?.request_id)||typeof body.message!=='string'||!body.message.trim()||body.message.length>12000||!['chat','scene_edit'].includes(body.mode)) throw new ChatError('올바르지 않은 채팅 요청입니다.',400)
    const previous=await db.from('std_ai_chat_requests').select('id,message,mode,context,receipt,state').eq('id',body.request_id).eq('owner_email',owner).maybeSingle()
    if(previous.error)throw new ChatError('기존 채팅 요청을 확인하지 못했습니다.',503)
    if(previous.data){
        const row=previous.data
        if(row.message!==body.message.trim()||row.mode!==body.mode||row.context?.project_id!==(body.context?.project_id)||row.context?.scene_number!==(body.context?.scene_number)
            ||row.receipt?.draft_revision!==body.receipt?.draft_revision||row.receipt?.direction!==body.receipt?.direction)throw new ChatError('같은 요청 ID의 내용이 변경되었습니다.')
        return {id:row.id,state:row.state}
    }
    let context=null,receipt=null
    if(body.context){
        const project=await ownedProject(owner,body.context.project_id)
        const number=body.context.scene_number
        if(number!==null&&(!Number.isSafeInteger(number)||number<1)) throw new ChatError('씬 번호를 확인해 주세요.',400)
        const {data:scene,error}=number?await db.from('std_project_scenes').select('scene_number,scene_text,metadata').eq('project_id',project.id).eq('scene_number',number).maybeSingle():{data:null,error:null}
        if(error||number&&!scene) throw new ChatError('대상 씬을 확인하지 못했습니다.')
        context={project_id:project.id,project_title:project.title,view:String(body.context.view||'').slice(0,80),scene_number:number,
            cut_id:String(scene?.metadata?.cut_id||'').slice(0,100),scene_text:String(scene?.scene_text||'').slice(0,2000),direction:String(body.context.direction||'').slice(0,3000),can_edit:Boolean(scene)}
        if(body.mode==='scene_edit'){
            const draft=scene?.metadata?.scene_ae_draft
            if(!draft||body.receipt?.stage!=='direction_saved'||body.receipt.project_id!==project.id||body.receipt.scene_number!==number||body.receipt.draft_revision!==draft.revision||body.receipt.direction!==draft.direction) throw new ChatError('씬 지시가 바뀌었습니다. 웹의 현재 편집을 확인해 주세요.')
            if(!String(draft.direction).endsWith('[AI채팅 수정 요청]\n'+body.message.trim()))throw new ChatError('요청 원문이 현재 씬 지시에 저장되지 않았습니다. 웹에서 씬 수정 요청으로 다시 보내 주세요.')
            receipt={project_id:project.id,scene_number:number,draft_revision:draft.revision,direction:draft.direction,stage:'direction_saved'}
        }
    }else if(body.mode==='scene_edit') throw new ChatError('수정할 프로젝트와 씬을 선택해 주세요.')
    return rpc('std_ai_chat_enqueue',{p_owner:owner,p_id:body.request_id,p_message:body.message.trim(),p_mode:body.mode,p_context:context,p_receipt:receipt})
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
    const headers={'Cache-Control':'private, no-store'}
    try{
        const auth=await requireStdUser(req);if(!auth.ok)return auth.response
        const owner=auth.requester.email.toLowerCase()
        if(!parts.length){
            if(req.method==='GET'){const url=new URL(req.url);return Response.json(await chatState(owner,url.searchParams.get('before'),(url.searchParams.get('requests')||'').split(',')),{headers})}
            if(req.method==='POST'){await enqueueChat(owner,await req.json());return Response.json(await chatState(owner),{headers})}
        }
        if(parts[0]==='requests'&&parts.length===3){
            const [,id,action]=parts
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
    }catch(error){return Response.json({error:error instanceof ChatError?error.message:'채팅 요청을 처리하지 못했습니다.'},{status:error instanceof ChatError?error.status:503,headers})}
}
