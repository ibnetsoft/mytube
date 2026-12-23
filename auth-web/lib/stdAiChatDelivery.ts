import {chatProjectDocument} from './stdAiChatDocument'
import {createHash} from 'node:crypto'
import {supabaseAdmin as db} from './supabaseAdmin'

export class ChatDeliveryError extends Error {constructor(message:string,public status=409){super(message)}}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
async function read(query:any){const r=await query;if(r.error)throw new ChatDeliveryError('프로젝트 등록 정보를 확인하지 못했습니다.',503);return r.data}
async function request(owner:string,id:string){
 if(!uuid.test(id))throw new ChatDeliveryError('요청을 찾지 못했습니다.',404)
 const r=await read(db.from('std_ai_chat_requests').select('id,mode,state,attempt,context,receipt,progress').eq('id',id).eq('owner_email',owner).maybeSingle())
 if(!r)throw new ChatDeliveryError('요청을 찾지 못했습니다.',404)
 if(r.state!=='completed')throw new ChatDeliveryError('완료된 생성 결과를 선택해 주세요.')
 return r
}
async function call(name:string,args:any){
 const r=await db.rpc(name,args)
 if(r.error){const message=String(r.error.message||'');throw new ChatDeliveryError(message.startsWith('채팅등록:')?message.slice(5).trim():'프로젝트 등록 저장에 실패했습니다. 다시 확인해 주세요.',message.startsWith('채팅등록:')?409:503)}
 return r.data
}
async function project(owner:string,id:string){
 const p=await read(db.from('std_projects').select('id,title,status,submitted_at').eq('id',id).eq('employee_email',owner).maybeSingle())
 if(!p||['canceled','cancelled'].includes(p.status))throw new ChatDeliveryError('등록된 내 프로젝트를 찾지 못했습니다.',404)
 return p
}
export async function chatDelivery(owner:string,id:string){
 const r=await request(owner,id)
 if(!['script_generate','image_generate'].includes(r.mode))throw new ChatDeliveryError('대본이나 이미지 결과를 선택해 주세요.')
 const source=r.mode==='script_generate'?r.id:r.receipt?.source_script_request_id
 const link=source?await read(db.from('std_ai_chat_project_links').select('project_id').eq('source_request_id',source).eq('owner_email',owner).maybeSingle()):null
 const projectId=link?.project_id||(r.mode==='image_generate'?r.context?.project_id:null)
 if(!projectId)return {project_id:null,registered:false,source_request_id:source||null}
 const p=await project(owner,projectId)
 if(r.mode==='script_generate')return {project_id:p.id,title:p.title,registered:true}
 const number=r.receipt?.source_scene_number||r.context?.scene_number
 const scene=await read(db.from('std_project_scenes').select('updated_at,metadata,scene_number').eq('project_id',p.id).eq('scene_number',number).maybeSingle())
 if(!scene)throw new ChatDeliveryError('등록할 대상 씬을 찾지 못했습니다.')
 const image=await read(db.from('std_ai_chat_image_links').select('asset_id').eq('request_id',r.id).eq('attempt',r.attempt).eq('owner_email',owner).maybeSingle())
 return {project_id:p.id,title:p.title,scene_number:number,revision:scene.updated_at,registered:Boolean(image),
  selected:Boolean(image&&scene.metadata?.image_asset_id===image.asset_id),has_image:Boolean(scene.metadata?.image_asset_id||scene.metadata?.image_url||scene.metadata?.gcs_path),
  can_edit:['claimed','in_progress'].includes(p.status)&&!p.submitted_at}
}
export async function registerChatProject(owner:string,id:string,attempt:number,preferredImage?:string){
 const r=await request(owner,id)
 if(r.mode!=='script_generate'||r.attempt!==attempt)throw new ChatDeliveryError('대본 생성 회차가 바뀌었습니다.')
 const prior=await chatDelivery(owner,id)
 if(prior.project_id)return prior
 const jobId=r.progress?.result?.job_id
 const job=await read(db.from('script_worker_jobs').select('id,revision,status,candidate,job_record,request_data').eq('id',jobId).maybeSingle())
 const text=job?.candidate?.action_script||job?.candidate?.script
 if(!job||job.job_record?.ai_chat_owner!==owner||job.job_record?.ai_chat_request_id!==id||typeof text!=='string'||text!==r.progress?.result?.script||createHash('sha256').update(text).digest('hex')!==r.progress?.result?.sha256)throw new ChatDeliveryError('대본워커에 저장된 실제 원본과 생성 결과가 다릅니다.')
 await call('std_ai_chat_deliver_project',{p_owner:owner,p_request:id,p_attempt:attempt,p_job_revision:job.revision,p_sha:r.progress.result.sha256,p_preferred_image:preferredImage||null,p_document:chatProjectDocument(job.candidate,job.request_data)})
 const result=await chatDelivery(owner,id)
 if(!result.project_id)throw new ChatDeliveryError('프로젝트 등록 재조회를 확인하지 못했습니다.',503)
 return result
}
export async function registerChatImage(owner:string,id:string,attempt:number,revision:string|null,replace:boolean){
 const r=await request(owner,id)
 if(r.mode!=='image_generate'||r.attempt!==attempt)throw new ChatDeliveryError('이미지 생성 회차가 바뀌었습니다.')
 let target=await chatDelivery(owner,id)
 if(target.registered)return target
 const a=await read(db.from('std_ai_chat_artifacts').select('*').eq('request_id',id).eq('attempt',attempt).eq('owner_email',owner).maybeSingle())
 if(!a||a.id!==r.progress?.result?.artifact_id||a.sha256!==r.progress?.result?.sha256)throw new ChatDeliveryError('실제 이미지 파일의 요청 연결이 다릅니다.')
 const {downloadGcsObject}=await import('./gcsStorage')
 const bytes=await downloadGcsObject({bucket:a.bucket,objectPath:a.object_path})
 if(bytes.length!==a.file_size||createHash('sha256').update(bytes).digest('hex')!==a.sha256)throw new ChatDeliveryError('저장소 이미지 재조회 SHA가 다릅니다.',502)
 if(!target.project_id){
  const source=await request(owner,r.receipt?.source_script_request_id||'')
  await registerChatProject(owner,source.id,source.attempt,id)
  target=await chatDelivery(owner,id)
  if(target.registered)return target
 }
 if(!target.project_id)throw new ChatDeliveryError('원본 대본이나 웹 프로젝트·씬을 먼저 선택해 주세요.')
 await call('std_ai_chat_attach_image',{p_owner:owner,p_request:id,p_attempt:attempt,p_project:target.project_id,p_revision:revision,p_replace:replace})
 return chatDelivery(owner,id)
}
