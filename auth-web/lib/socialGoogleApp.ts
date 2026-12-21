import {supabaseAdmin} from './supabaseAdmin'
import {SocialError} from './socialPublishing'

/** Application credentials only; never read or adopt an administrator's Drive/YouTube grant. */
export async function socialGoogleApp(db:any=supabaseAdmin){
    const r=await db.from('global_settings').select('key,value').in('key',[
        'sys_api_google_drive_client_id','sys_api_google_drive_client_secret',
    ]).abortSignal(AbortSignal.timeout(10000))
    if(r.error)throw new SocialError('운영 Google 앱 설정 조회에 실패했습니다.',503)
    const values=Object.fromEntries((r.data||[]).map((v:any)=>[v.key,String(v.value||'').trim()]))
    const hasAdmin=!!(values.sys_api_google_drive_client_id||values.sys_api_google_drive_client_secret)
    if(hasAdmin&&(!values.sys_api_google_drive_client_id||!values.sys_api_google_drive_client_secret))throw new SocialError('운영 Google 앱 ID·시크릿 설정을 모두 확인하세요.',503)
    const client_id=hasAdmin?values.sys_api_google_drive_client_id:process.env.GOOGLE_DRIVE_CLIENT_ID||''
    const client_secret=hasAdmin?values.sys_api_google_drive_client_secret:process.env.GOOGLE_DRIVE_CLIENT_SECRET||''
    if(!client_id||!client_secret)return null
    if(!client_id.endsWith('.apps.googleusercontent.com'))throw new SocialError('운영 Google OAuth 앱 ID를 확인하세요.',503)
    return{client_id,client_secret}
}
