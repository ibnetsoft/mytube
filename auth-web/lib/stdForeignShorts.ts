import {createHash} from 'node:crypto'
import {supabaseAdmin as db} from './supabaseAdmin'
import {foreignShortsSettings} from './foreignShorts'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
export async function foreignShortsJobs(owner:string){
 const r=await db.from('std_foreign_shorts_jobs').select('id,state,stage,revision,detail,settings,outputs,created_at,updated_at').eq('owner_email',owner).order('created_at',{ascending:false}).limit(30).abortSignal(AbortSignal.timeout(15000))
 if(r.error)throw Error('해외 영상 재편집 목록을 불러오지 못했습니다.')
 return {items:r.data||[]}
}
export async function foreignShortsAction(owner:string,body:any){
 if(!uuid.test(body?.id))throw Error('재편집 요청 ID를 확인하세요.')
 if(body.action){
  if(!['cancel','retry'].includes(body.action)||!Number.isSafeInteger(body.expected_revision))throw Error('재편집 작업 상태를 확인하세요.')
  const r=await db.rpc('std_foreign_shorts_control',{p_owner:owner,p_id:body.id,p_revision:body.expected_revision,p_action:body.action})
  if(r.error||r.data!==true)throw Error('작업 상태가 바뀌었습니다. 새로고침 후 다시 확인하세요.')
  return {id:body.id}
 }
 if(body.confirmed!==true)throw Error('최종 설정을 확인하고 재편집 시작을 눌러 주세요.')
 const settings=foreignShortsSettings(body.settings),hash=createHash('sha256').update(JSON.stringify(settings)).digest('hex')
 const profile=await db.from('profiles').select('id').eq('email',owner).maybeSingle()
 if(profile.error||!profile.data)throw Error('등록된 제작 계정으로 로그인하세요.')
 const r=await db.from('std_foreign_shorts_jobs').insert({id:body.id,owner_email:owner,settings,settings_hash:hash}).select('id').single()
 if(r.error?.code==='23505'){
  const prior=await db.from('std_foreign_shorts_jobs').select('id').eq('owner_email',owner).eq('settings_hash',hash).or(`id.eq.${body.id},state.in.(queued,running,cancelling)`).limit(1).maybeSingle()
  if(prior.data)return {id:prior.data.id,reused:true}
 }
 if(r.error)throw Error('재편집 접수를 저장하지 못했습니다. 같은 요청으로 다시 시도하세요.')
 return {id:r.data.id,reused:false}
}
