import {requireSuperAdmin, isAuthResponse} from '../_auth'
import {delegatedScheduleRequest,scheduleScope} from '@/lib/dailySeriesScope'
import {privateJson} from '@/lib/dailySeriesHttp'
import {listSeries} from '@/lib/dailySeriesStore'
import {supabaseAdmin as db} from '@/lib/supabaseAdmin'
import {directions,reportKey,type Series} from '@/lib/channelPerformance'
import {parseSnapshot,performanceFor,snapshotKey,stockKey,stockSetting,stockIds,targetOf} from '@/lib/productionCenter'

export const dynamic='force-dynamic'

async function handle(req:Request) {
    const auth=await requireSuperAdmin(req)
    if(isAuthResponse(auth)) return auth
    const email=auth.user.email
    if(!email || delegatedScheduleRequest(req) || !scheduleScope(email).managed)
        return privateJson({error:'본인 계정만 조회할 수 있습니다.'},403)
    try {
        const series=await listSeries(email)
        const stock=series.filter(s=>stockIds.includes(s.id))
        const secret=process.env.SUPABASE_SERVICE_ROLE_KEY!
        if(req.method==='PUT') {
            const body=await req.json().catch(()=>null)
            const item=stock.find(s=>s.id===body?.id)
            if(!item || ![0,2,3].includes(body.target)) return privateJson({error:'예비 제작 설정을 확인하세요.'},400)
            if(item.revision!==body.revision || (!item.enabled && body.target))
                return privateJson({error:'예약이 변경됐습니다. 다시 조회하세요.'},409)
            const key=stockKey(item.id)
            const value=JSON.stringify(stockSetting(item,body.target,secret))
            const r=await db.from('global_settings').upsert({key,value,updated_at:new Date().toISOString()},{onConflict:'key'})
                .select('value').single()
            if(r.error || r.data?.value!==value) throw Error()
            return privateJson({saved:true})
        }
        const tracked:Series[]=['defense']
        for(const s of series) {
            const id=s.id as Series
            if(directions[id]?.channel===s.channel) tracked.push(id)
        }
        const keys=[snapshotKey,...stock.map(s=>stockKey(s.id)),...tracked.map(id=>reportKey(directions[id].channel))]
        const {data,error}=await db.from('global_settings').select('key,value').in('key',keys).abortSignal(AbortSignal.timeout(8000))
        if(error) throw Error()
        const rows=new Map<string,string>(data.map(r=>[r.key,r.value]))
        return privateJson({
            snapshot:parseSnapshot(rows.get(snapshotKey)),
            settings:stock.map(s=>({id:s.id,enabled:s.enabled,revision:s.revision,target:targetOf(s,rows.get(stockKey(s.id)),secret)})),
            performance:tracked.map(id=>({id,stats:performanceFor(id,rows.get(reportKey(directions[id].channel)))}))
        })
    } catch {return privateJson({error:'관제 데이터를 확인하지 못했습니다. 다시 조회하세요.'},503)}
}
export {handle as GET,handle as PUT}
