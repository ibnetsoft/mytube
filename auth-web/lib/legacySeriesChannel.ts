import {supabaseAdmin as db} from './supabaseAdmin'
import {SocialOAuth,SOCIAL_SCOPES,socialRequest,type SocialAccount} from './socialPublishingOAuth'
import {socialKey} from './socialPublishingStore'
import {readYoutubeCredentials} from './stdYoutubeChannelOAuth'
import {listSeries} from './dailySeriesStore'
import {scheduleScope} from './dailySeriesScope'
import {seriesDefaults} from './dailySeries'

// Retain the original administrator grant in its category. Re-check the employee
// assignment and channel on use, without copying credentials to a personal account.
async function assignedGrant(owner:string,channel:string,oauth:SocialOAuth){
    const result=await db.from('categories').select('upload_channel_id').eq('assigned_employee_email',owner).not('upload_channel_id','is',null).limit(100)
    if(result.error)throw Error('채널 담당자 조회 실패')
    const keys=Array.from(new Set((result.data||[]).map(c=>'std_youtube_channel_'+c.upload_channel_id)))
    if(!keys.length)return null
    const stored=await db.from('global_settings').select('value').in('key',keys)
    if(stored.error)throw Error('기존 채널 연결 조회 실패')
    const row=(stored.data||[]).map(r=>JSON.parse(r.value)).find(r=>r.youtube_channel_id===channel)
    if(!row)return null
    const app=await oauth.app(owner,'youtube')
    if(app.source!=='air_managed')return null
    const grant=readYoutubeCredentials(row.credentials,app.client_secret)
    if(grant.client_id!==app.client_id||!grant.refresh_token||!SOCIAL_SCOPES.youtube.every(s=>grant.scopes?.includes(s)))return null
    return {grant,app}
}
export async function legacySeriesChannel(owner:string,series:string,channel:string,verify=false){
    if(!scheduleScope(owner).managed||!seriesDefaults.some(s=>s.id===series))return null
    const target=(await listSeries(owner)).find(s=>s.id===series&&s.channel===channel)
    if(!target)return null
    const oauth=new SocialOAuth(),app=await oauth.app(owner,'youtube')
    const bound=await oauth.store.get(socialKey(owner,'series_channel',channel))
    if(bound){
        const a:SocialAccount=oauth.store.unpack(bound)
        if(a.id!==channel||a.revoked||a.app_revision!==app.revision||!a.refresh_token)return null
        return {source:'series',accessToken:verify?(await oauth.access(owner,'youtube',channel)).access_token:undefined}
    }
    const assigned=await assignedGrant(owner,channel,oauth)
    if(!assigned)return null
    if(!verify)return {source:'category',accessToken:undefined}
    const reply=await socialRequest('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({client_id:app.client_id,client_secret:app.client_secret,refresh_token:assigned.grant.refresh_token,grant_type:'refresh_token'})})
    if(!reply.access_token||!SOCIAL_SCOPES.youtube.every(s=>String(reply.scope||'').split(' ').includes(s)))throw Error('서버 업로드 권한을 확인하세요.')
    if((await oauth.identity('youtube',reply.access_token)).id!==channel)throw Error('대상 채널이 일치하지 않습니다.')
    return {source:'category',accessToken:String(reply.access_token)}
}
