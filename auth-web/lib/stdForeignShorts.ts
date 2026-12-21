import {createHash} from 'node:crypto'
import {supabaseAdmin as db} from './supabaseAdmin'
import {foreignShortsSettings,foreignStyle,templateStyle,FOREIGN_SHORTS_V2} from './foreignShorts'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const settingsHash=(settings:any)=>createHash('sha256').update(JSON.stringify(settings)).digest('hex')
export async function foreignShortsJobs(owner:string){
 const r=await db.from('std_foreign_shorts_jobs').select('id,state,stage,phase,revision,detail,settings,outputs,recommendation,artifacts,created_at,updated_at').eq('owner_email',owner).order('created_at',{ascending:false}).limit(30).abortSignal(AbortSignal.timeout(15000))
 if(r.error)throw Error('해외 영상 재편집 목록을 불러오지 못했습니다.')
 const styles=await db.from('std_foreign_shorts_styles').select('channel_id,channel_title,language,style,revision').eq('owner_email',owner).order('updated_at',{ascending:false}).limit(50)
 if(styles.error)throw Error('채널 스타일을 불러오지 못했습니다.')
 const channels=Array.from(new Set((r.data||[]).map((j:any)=>j.recommendation?.channel_id).filter((c:any)=>typeof c==='string'&&/^UC[A-Za-z0-9_-]{22}$/.test(c))))
 let relevant:any[]=[]
 if(channels.length){const p=await db.from('std_foreign_shorts_styles').select('channel_id,channel_title,language,style,revision').eq('owner_email',owner).in('channel_id',channels).limit(60);if(p.error)throw Error('분석 채널의 저장 스타일을 불러오지 못했습니다.');relevant=p.data||[]}
 const merged=Array.from(new Map([...(styles.data||[]),...relevant].map((p:any)=>[p.channel_id+':'+p.language,p])).values())
 // Storage references stay server-side. Browser media requests recheck ownership.
 return {items:(r.data||[]).map((j:any)=>({...j,artifacts:(j.artifacts||[]).map((a:any)=>({video_id:a.video_id,duration:a.duration,width:a.width,height:a.height,sha256:a.sha256,narration:a.narration}))})),channel_styles:merged}
}
export async function foreignShortsAction(owner:string,body:any){
 if(!uuid.test(body?.id))throw Error('재편집 요청 ID를 확인하세요.')
 if(body.action==='save_style'){
  const style=foreignStyle(body.style)
  if(!['ko','ja'].includes(body.language)||!Number.isSafeInteger(body.expected_revision)||body.expected_revision<0)throw Error('채널 스타일 버전을 확인하세요.')
  const r=await db.rpc('std_foreign_shorts_save_style',{p_owner:owner,p_job:body.id,p_language:body.language,p_style:style,p_revision:body.expected_revision})
  if(r.error||!r.data)throw Error('채널 스타일이 바뀌었거나 분석 결과가 없습니다. 새로고침 후 확인하세요.')
  return {saved:true,style:r.data}
 }
 if(body.action==='produce'){
  const settings=foreignShortsSettings(body.settings)
  if(settings.contract!==FOREIGN_SHORTS_V2||body.confirmed!==true||!Number.isSafeInteger(body.expected_revision))throw Error('미리보기와 최종 설정을 확인하고 시작하세요.')
  const r=await db.rpc('std_foreign_shorts_produce',{p_owner:owner,p_id:body.id,p_revision:body.expected_revision,p_hash:settingsHash(settings)})
  if(r.error||r.data!==true)throw Error('미리보기 이후 설정이나 작업 상태가 바뀌었습니다. 같은 설정의 미리보기를 확인하세요.')
  return {id:body.id}
 }
 if(body.action&&!['analyze','preview'].includes(body.action)){
  if(!['cancel','retry'].includes(body.action)||!Number.isSafeInteger(body.expected_revision))throw Error('재편집 작업 상태를 확인하세요.')
  const r=await db.rpc('std_foreign_shorts_control',{p_owner:owner,p_id:body.id,p_revision:body.expected_revision,p_action:body.action})
  if(r.error||r.data!==true)throw Error('작업 상태가 바뀌었습니다. 새로고침 후 다시 확인하세요.')
  return {id:body.id}
 }
 const analysis=body.action==='analyze'
 if(!analysis&&body.confirmed!==true)throw Error('최종 설정을 확인하고 재편집 시작을 눌러 주세요.')
 const settings=foreignShortsSettings(analysis?{...body.settings,...templateStyle('explain'),contract:FOREIGN_SHORTS_V2,source_snapshot_id:null,publish:'save_only'}:body.settings),hash=settingsHash(settings)
 if(settings.contract===FOREIGN_SHORTS_V2&&!analysis){
  if(body.action!=='preview'||!settings.source_snapshot_id)throw Error('원본 분석 후 미리보기 제작을 선택하세요.')
  const parent=await db.from('std_foreign_shorts_jobs').select('id,state,phase,settings').eq('id',settings.source_snapshot_id).eq('owner_email',owner).maybeSingle()
  const snapshot=parent.data
  if(parent.error||!snapshot||snapshot.state!=='completed'||snapshot.phase!=='analysis'||['source_url','language','target_seconds','video_count'].some(k=>(snapshot.settings as any)[k]!==settings[k as keyof typeof settings]))throw Error('입력과 같은 원본 분석을 먼저 완료하세요.')
 }
 const profile=await db.from('profiles').select('id').eq('email',owner).maybeSingle()
 if(profile.error||!profile.data)throw Error('등록된 제작 계정으로 로그인하세요.')
 const r=await db.from('std_foreign_shorts_jobs').insert({id:body.id,owner_email:owner,settings,settings_hash:hash,phase:analysis?'analysis':settings.contract===FOREIGN_SHORTS_V2?'preview':'final'}).select('id').single()
 if(r.error?.code==='23505'){
  const prior=await db.from('std_foreign_shorts_jobs').select('id').eq('owner_email',owner).eq('settings_hash',hash).or(`id.eq.${body.id},state.in.(queued,running,cancelling,preview_ready)`).limit(1).maybeSingle()
  if(prior.data)return {id:prior.data.id,reused:true}
 }
 if(r.error)throw Error('재편집 접수를 저장하지 못했습니다. 같은 요청으로 다시 시도하세요.')
 return {id:r.data.id,reused:false}
}
export async function foreignPreviewUrl(owner:string,id:string,checksum:string,download=false){
 if(!uuid.test(id)||!/^[a-f0-9]{64}$/.test(checksum))throw Error('미리보기 주소를 확인하세요.')
 const r=await db.from('std_foreign_shorts_jobs').select('artifacts').eq('id',id).eq('owner_email',owner).maybeSingle()
 const artifact=r.data?.artifacts?.find((a:any)=>a.sha256===checksum)
 if(r.error||!artifact)throw Error('내 미리보기 파일을 찾지 못했습니다.')
 const {createGcsSignedReadUrl}=await import('./gcsStorage')
 return createGcsSignedReadUrl({bucket:artifact.gcs_bucket,objectPath:artifact.gcs_path,expiresInMinutes:15,...(download?{downloadFileName:'shorts-preview.mp4'}:{})})
}
