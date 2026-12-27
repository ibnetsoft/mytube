import {createHash} from 'node:crypto'
import {supabaseAdmin as db} from './supabaseAdmin'
import {newsLongformSettings} from './newsLongform'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
export async function newsLongformJobs(owner:string){
 const r=await db.from('std_news_longform_jobs').select('id,state,stage,detail,revision,settings,output,quality_notes,created_at,updated_at').eq('owner_email',owner).order('created_at',{ascending:false}).limit(25).abortSignal(AbortSignal.timeout(10000))
 if(r.error)throw Error('뉴스 롱폼 제작 목록을 불러오지 못했습니다.')
 return {items:r.data||[]}
}
export async function newsLongformAction(owner:string,body:any){
 if(!uuid.test(body?.id))throw Error('뉴스 제작 요청 ID를 확인하세요.')
 if(body.action==='recut'){
  if(!uuid.test(body.parent_id)||!Number.isSafeInteger(body.expected_revision))throw Error('재편집 원본 버전을 확인하세요.')
  const prior=await db.from('std_news_longform_jobs').select('id,revision,settings,sources,plan,state').eq('id',body.parent_id).eq('owner_email',owner).single()
  if(prior.error||prior.data?.state!=='completed'||prior.data.revision!==body.expected_revision||!prior.data.plan)throw Error('완성된 원본 작업의 현재 버전을 확인하세요.')
  const settings=newsLongformSettings({...prior.data.settings,visual_mode:'media_first',media_source_urls:body.media_source_urls||[],reuse_job_id:prior.data.id},true),hash=createHash('sha256').update(JSON.stringify(settings)).digest('hex')
  const r=await db.from('std_news_longform_jobs').insert({id:body.id,owner_email:owner,settings,settings_hash:hash,sources:prior.data.sources,plan:prior.data.plan}).select('id').single()
  if(r.error?.code==='23505'){
   const old=await db.from('std_news_longform_jobs').select('id,settings_hash').eq('owner_email',owner).eq('settings_hash',hash).in('state',['queued','running','cancelling']).limit(1).maybeSingle()
   if(old.data)return {id:old.data.id,reused:true}
  }
  if(r.error)throw Error('자료화면 재편집 접수를 저장하지 못했습니다.')
  return {id:r.data.id}
 }
 if(['cancel','retry'].includes(body.action)){
  if(!Number.isSafeInteger(body.expected_revision))throw Error('작업 버전을 확인하세요.')
  const r=await db.rpc('std_news_longform_control',{p_owner:owner,p_id:body.id,p_revision:body.expected_revision,p_action:body.action})
  if(r.error||r.data!==true)throw Error('작업 상태가 변경됐습니다. 새로고침 후 확인하세요.')
  return {id:body.id}
 }
 if(body.action!=='start'||body.confirmed!==true)throw Error('최종 설정을 확인한 뒤 제작 시작을 눌러 주세요.')
 const settings=newsLongformSettings(body.settings)
 if(body.category_selection){
  const {readSelection}=await import('./videoCategoryStore')
  const selection=body.category_selection
  const {notes}=await readSelection(selection,'news')
  if(settings.visual_mode!==selection.style || settings.target_seconds!==selection.length*60)throw Error('카테고리 설정을 다시 확인하세요.')
  settings.topic=[settings.topic,notes].filter(Boolean).join('\n')
 }
 const hash=createHash('sha256').update(JSON.stringify(settings)).digest('hex')
 if(settings.reuse_job_id)throw Error('기존 대본·녹음 재사용은 완성본의 자료화면 재편집 버튼을 사용하세요.')
 const profile=await db.from('profiles').select('id').eq('email',owner).maybeSingle()
 if(profile.error||!profile.data)throw Error('등록된 제작 계정으로 로그인하세요.')
 const r=await db.from('std_news_longform_jobs').insert({id:body.id,owner_email:owner,settings,settings_hash:hash}).select('id').single()
 if(r.error?.code==='23505'){
  const prior=await db.from('std_news_longform_jobs').select('id,settings_hash').eq('owner_email',owner).or(`id.eq.${body.id},and(settings_hash.eq.${hash},state.in.(queued,running,cancelling))`).limit(1).maybeSingle()
  if(prior.data?.settings_hash===hash)return {id:prior.data.id,reused:true}
 }
 if(r.error)throw Error('뉴스 제작 접수를 저장하지 못했습니다. 같은 요청으로 재시도하세요.')
 return {id:r.data.id}
}
