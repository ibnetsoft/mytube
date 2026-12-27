import {requireStdUser} from '@/lib/stdWeb'
import {delegatedScheduleRequest} from '@/lib/dailySeriesScope'
import {privateJson} from '@/lib/dailySeriesHttp'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {listVideoCategories} from '@/lib/videoCategoryStore'
import {webSeriesAccountState} from '@/lib/webSeriesAccountState'
import {saveSchedule} from '@/lib/webSeriesStore'
export const dynamic='force-dynamic'
async function handle(req:Request){
    const auth=await requireStdUser(req)
    if(!auth.ok)return auth.response
    const owner=auth.requester.authenticatedEmail?.trim().toLowerCase()
    if(!owner||delegatedScheduleRequest(req)||!commerceSameOrigin(req))return privateJson({error:'본인 계정에서 이용하세요.'},403)
    try{
        const categories=await listVideoCategories()
        if(req.method==='PUT'){
            const b=await req.json().catch(()=>null)
            const c=categories.find(c=>c.name===b?.selection?.name&&c.format===b?.selection?.format)
            if(!c)return privateJson({error:'카테고리를 다시 선택하세요.'},400)
            await saveSchedule(owner,c,b)
        }
        return privateJson(await webSeriesAccountState(owner,categories))
    }catch(e){return privateJson({error:e instanceof Error?e.message:'내 예약을 확인하세요.'},req.method==='PUT'?409:503)}
}
export {handle as GET,handle as PUT}
