import {createHash} from 'node:crypto'
import {supabaseAdmin as db} from './supabaseAdmin'
import {politicalShortsSettings} from './politicalShorts'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
export async function politicalShortsJobs(owner:string){
 const r=await db.from('std_political_shorts_jobs').select('id,state,stage,detail,revision,settings,output,quality_notes,created_at,updated_at').eq('owner_email',owner).order('created_at',{ascending:false}).limit(25).abortSignal(AbortSignal.timeout(10000))
 if(r.error)throw Error('정치 뉴스 제작 목록을 불러오지 못했습니다.')
 return {items:r.data||[]}
}
export async function politicalShortsAction(owner:string,body:any){
 if(!uuid.test(body?.id))throw Error('뉴스 제작 요청 ID를 확인하세요.')
 if(['cancel','retry'].includes(body.action)){
  if(!Number.isSafeInteger(body.expected_revision))throw Error('작업 버전을 확인하세요.')
  const r=await db.rpc('std_political_shorts_control',{p_owner:owner,p_id:body.id,p_revision:body.expected_revision,p_action:body.action})
  if(r.error||r.data!==true)throw Error('작업 상태가 변경됐습니다. 새로고침 후 확인하세요.')
  return {id:body.id}
 }
 if(body.action!=='start'||body.confirmed!==true)throw Error('최종 설정을 확인한 뒤 제작 시작을 눌러 주세요.')
 const settings=politicalShortsSettings(body.settings),hash=createHash('sha256').update(JSON.stringify(settings)).digest('hex')
 const profile=await db.from('profiles').select('id').eq('email',owner).maybeSingle()
 if(profile.error||!profile.data)throw Error('등록된 제작 계정으로 로그인하세요.')
 const r=await db.from('std_political_shorts_jobs').insert({id:body.id,owner_email:owner,settings,settings_hash:hash}).select('id').single()
 if(r.error?.code==='23505'){
  const prior=await db.from('std_political_shorts_jobs').select('id,settings_hash').eq('owner_email',owner).or(`id.eq.${body.id},and(settings_hash.eq.${hash},state.in.(queued,running,cancelling))`).limit(1).maybeSingle()
  if(prior.data?.settings_hash===hash)return {id:prior.data.id,reused:true}
 }
 if(r.error)throw Error('뉴스 제작 접수를 저장하지 못했습니다. 같은 요청으로 재시도하세요.')
 return {id:r.data.id}
}
