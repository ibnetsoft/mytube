/** Existing infrastructure, explicit server-owned cohort. Never a client flag.
 * Read the existing settings table without caching so revocation applies to the
 * next admission/lease/transfer request. Missing/error/invalid settings deny. */
export const MOTION_PILOT_KEY='air_motion_pilot'
export const MOTION_PILOT_EMAILS=['ejsh0519@naver.com','supapitmusic@gmail.com'] as const
// Preserve the primary-account export used by existing integrations.
export const MOTION_PILOT_EMAIL=MOTION_PILOT_EMAILS[0]
export const isMotionPilotEmail=(value:unknown):value is string=>typeof value==='string'&&(MOTION_PILOT_EMAILS as readonly string[]).includes(value.trim().toLowerCase())
export type MotionPilot={contract:'air_motion_pilot/v1';enabled:boolean;accounts:{user_id:string;project_ids:string[];all_owned_projects?:true}[];worker_ids:string[]}
export class MotionPilotError extends Error {constructor(message:string,public status=403){super(message)}}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v)
const exact=(v:any,keys:string[])=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))
export function parseMotionPilot(value:unknown):MotionPilot {
 if(typeof value!=='string'||value.length>16384)throw new MotionPilotError('Invalid Motion pilot setting')
 let p:any;try{p=JSON.parse(value)}catch{throw new MotionPilotError('Invalid Motion pilot setting')}
 if(!exact(p,['contract','enabled','accounts','worker_ids'])||p.contract!=='air_motion_pilot/v1'||typeof p.enabled!=='boolean'||!Array.isArray(p.accounts)||p.accounts.length>MOTION_PILOT_EMAILS.length||!Array.isArray(p.worker_ids)||p.worker_ids.length>10)throw new MotionPilotError('Invalid Motion pilot setting')
 const users=new Set(),projects=new Set()
 for(const a of p.accounts){
  const allOwned=a&&Object.hasOwn(a,'all_owned_projects')
  if(!exact(a,allOwned?['user_id','project_ids','all_owned_projects']:['user_id','project_ids'])||!uuid(a.user_id)||users.has(a.user_id)||!Array.isArray(a.project_ids)
   ||(allOwned?(a.all_owned_projects!==true||a.project_ids.length!==0):(!a.project_ids.length||a.project_ids.length>30)))throw new MotionPilotError('Invalid Motion pilot account/project scope')
  users.add(a.user_id)
  for(const id of a.project_ids){if(!uuid(id)||projects.has(id))throw new MotionPilotError('Invalid Motion pilot account/project scope');projects.add(id)}
 }
 if(p.worker_ids.some((id:any)=>typeof id!=='string'||! /^[A-Za-z0-9_-]{1,100}$/.test(id))||new Set(p.worker_ids).size!==p.worker_ids.length||p.enabled&&(!p.accounts.length||!p.worker_ids.length))throw new MotionPilotError('Invalid Motion pilot Worker scope')
 return p
}
export const MOTION_PILOT_MAX_FRAMES=60*24
export function assertMotionPilotFrames(frames:number){if(!Number.isSafeInteger(frames)||frames<1||frames>MOTION_PILOT_MAX_FRAMES)throw new MotionPilotError('초기 Motion 파일럿은 최대 60초입니다.',409)}
export async function motionPilot(db:any,allowDisabled=false):Promise<MotionPilot|null>{
 if(!allowDisabled&&process.env.AIR_MOTION_CENTRAL_ENABLED!=='1')return null
 try{
  const q=await db.from('global_settings').select('value').eq('key',MOTION_PILOT_KEY).maybeSingle()
  if(q.error||!q.data)return null
  const p=parseMotionPilot(q.data.value);return p.enabled||allowDisabled?p:null
 }catch{return null} // Failed policy reads revoke Native; legacy AE remains available.
}
export async function motionPilotWorkerAllowed(db:any,workerId:string,allowDisabled=false){const p=await motionPilot(db,allowDisabled);return !!p?.worker_ids.includes(workerId)}
export async function requireMotionPilotOwner(db:any,projectId:string,email:string,userId?:string,allowDisabled=false){
 if(!isMotionPilotEmail(email)||!uuid(projectId))throw new MotionPilotError('승인된 시험 계정과 전용 프로젝트에서만 사용할 수 있습니다.')
 email=email.trim().toLowerCase()
 const p=await motionPilot(db,allowDisabled)
 if(!p)throw new MotionPilotError('Motion Engine 시험 기능이 비활성화되어 있습니다.')
 const q=await db.from('profiles').select('id,email,is_approved').eq('email',email).maybeSingle()
 // All-owned scope still requires a concrete current project owner below.
 // No wildcard project ID or account-only queue/asset authorization is used.
 const profile=q.data,account=!q.error&&profile&&profile.is_approved!==false&&p.accounts.find(a=>a.user_id===profile.id&&(a.all_owned_projects===true||a.project_ids.includes(projectId)))
 if(!account||userId!==undefined&&userId!==profile.id)throw new MotionPilotError('승인된 시험 계정과 전용 프로젝트에서만 사용할 수 있습니다.')
 const project=await db.from('std_projects').select('id,employee_email').eq('id',projectId).eq('employee_email',email).maybeSingle()
 if(project.error||!project.data)throw new MotionPilotError('시험 프로젝트 소유권을 확인할 수 없습니다.',404)
 return {contract:'air_motion_pilot/v1' as const,user_id:profile.id,project_id:projectId}
}
/** No changes to air_motion_job/v1 or the 0.0.8.8 Worker payload. Scope is
 * server queue metadata and is rechecked against current owner/settings. */
export async function requireMotionPilotQueue(db:any,row:any,workerId?:string,allowDisabled=false){
 const project=row?.metadata?.air_motion?.project_id,scope=row?.metadata?.air_motion_pilot
 if(row?.job_type!=='render_air_motion'||row.metadata.std_web_project_id!==project||!exact(scope,['contract','user_id','project_id'])||scope.contract!=='air_motion_pilot/v1'||scope.project_id!==project)throw new MotionPilotError('Unscoped Native pilot job')
 assertMotionPilotFrames(row.metadata.air_motion_expected?.frame_count)
 if(workerId!==undefined&&!await motionPilotWorkerAllowed(db,workerId,allowDisabled))throw new MotionPilotError('Worker is outside the approved Motion pilot')
 const current=await requireMotionPilotOwner(db,project,row.email,scope.user_id,allowDisabled)
 const b=row.metadata?.scene_tool_request
 if(b&&!allowDisabled){
  const r=await db.from('std_ai_chat_requests').select('mode,state,attempt,attempt_id,cancel_requested,context').eq('id',b.id).eq('owner_email',row.email).maybeSingle()
  if(r.error||!r.data||r.data.mode!=='scene_edit'||r.data.attempt!==b.attempt||r.data.attempt_id!==b.attempt_id||r.data.cancel_requested||!['checking','working','reviewing','awaiting_result'].includes(r.data.state)||r.data.context?.project_id!==project||r.data.context?.scene_number!==row.metadata.scene_number)throw new MotionPilotError('Motion 제작을 요청한 씬 작업이 취소되거나 변경됐습니다.')
 }
 return current
}
