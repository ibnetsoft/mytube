import {requireStdUser} from '@/lib/stdWeb'
import {privateJson,privateHeaders} from '@/lib/dailySeriesHttp'
import {scheduleScope,delegatedScheduleRequest} from '@/lib/dailySeriesScope'
import {listSeries} from '@/lib/dailySeriesStore'
import {seriesDefaults} from '@/lib/dailySeries'
import {legacySeriesChannel} from '@/lib/legacySeriesChannel'
import {socialKey} from '@/lib/socialPublishingStore'
import {SocialOAuth,socialOrigin} from '@/lib/socialPublishingOAuth'

export const dynamic='force-dynamic'
async function handle(req:Request){
    const auth=await requireStdUser(req)
    if(!auth.ok)return auth.response
    const owner=auth.requester.authenticatedEmail?.trim().toLowerCase()
    if(!owner||!scheduleScope(owner).managed||delegatedScheduleRequest(req))return privateJson({error:'예약 소유자만 이용할 수 있습니다.'},403)
    const oauth=new SocialOAuth()
    try{
        const schedules=(await listSeries(owner)).filter(s=>seriesDefaults.some(d=>d.id===s.id))
        if(req.method==='GET'){
            const selected=schedules.find(s=>s.id===new URL(req.url).searchParams.get('series'))
            if(!selected)return privateJson({error:'예약을 선택하세요.'},400)
            const grant=await legacySeriesChannel(owner,selected.id,selected.channel,true)
            const row=await oauth.store.get(socialKey(owner,'series_migration','staging'))
            const migration=row?oauth.store.unpack(row):null
            const manifest=migration&&await oauth.store.get(migration.manifest)
            const ledger=manifest?oauth.store.unpack(manifest).ledger as {series:string;day:string;release_day:string;phase:string}[]:[]
            const existing=ledger.filter(r=>r.series===selected.id&&r.phase==='registered').sort((a,b)=>b.release_day.localeCompare(a.release_day))
            return privateJson({channels:{[selected.channel]:!!grant},registered:existing.length,lastRelease:existing[0]?.release_day??null})
        }
        const origin=socialOrigin(req)
        if(req.headers.get('origin')!==origin||!req.headers.get('content-type')?.startsWith('application/json'))return privateJson({error:'웹 예약 화면에서 연결하세요.'},403)
        const b=await req.json()
        const target=schedules.find(s=>s.id===b.series&&s.channel===b.channel)
        if(!target)return privateJson({error:'예약 채널이 변경되었습니다. 새로고침하세요.'},409)
        const r=await oauth.start(owner,'youtube',origin,target.channel)
        return Response.json({url:r.url},{headers:{...privateHeaders,'Set-Cookie':'air_social_oauth_v2='+r.nonce+'; Path=/api; HttpOnly; SameSite=Lax; Max-Age=600'+(origin.startsWith('https:')?'; Secure':'')}})
    }catch{return privateJson({error:'예약 채널의 연결 상태를 확인할 수 없습니다.'},503)}
}
export {handle as GET,handle as POST}
