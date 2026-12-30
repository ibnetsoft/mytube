import {requireStdUser} from '@/lib/stdWeb'
import {privateJson} from '@/lib/dailySeriesHttp'
import {scheduleScope,delegatedScheduleRequest} from '@/lib/dailySeriesScope'
import {supabaseAdmin} from '@/lib/supabaseAdmin'
import {parseSnapshot,snapshotKey} from '@/lib/productionCenter'

export const dynamic='force-dynamic'

// Only expose the owner's visible run summary. Settings, drive data, worker
// leases, channel credentials and admin actions stay outside this interface.
export async function GET(req:Request) {
    const auth=await requireStdUser(req)
    if(!auth.ok)return auth.response
    const email=auth.requester.authenticatedEmail?.trim().toLowerCase()
    if(!email || delegatedScheduleRequest(req) || !scheduleScope(email).managed ||
        auth.requester.email.trim().toLowerCase()!==email)
        return privateJson({error:'예약 소유자만 이용할 수 있습니다.'},403)
    try {
        const {data,error}=await supabaseAdmin.from('global_settings').select('value')
            .eq('key',snapshotKey).abortSignal(AbortSignal.timeout(8000)).maybeSingle()
        if(error)throw error
        const parsed=parseSnapshot(data?.value)
        if(!parsed && data)throw Error()
        if(!parsed)return privateJson({snapshot:null})
        const items=parsed.items.map(({id,day,start,starts,status,publish})=>({id,day,start,starts,status,publish}))
        return privateJson({snapshot:{at:parsed.at,items}})
    }catch{
        return privateJson({error:'제작 PC 기록을 불러오지 못했습니다.'},503)
    }
}
