import {requireAdmin,isAuthResponse} from '../_auth'
import {controls,seriesDefaults,validatePublication} from '@/lib/dailySeries'
import {listSeries,updateSeries} from '@/lib/dailySeriesStore'
export const dynamic='force-dynamic'
export async function GET(req:Request){
    const user=await requireAdmin(req);if(isAuthResponse(user))return user
    try{return Response.json({series:await listSeries()},{headers:{'Cache-Control':'no-store'}})}
    catch{return Response.json({error:'예약 조회 실패'},{status:503})}
}
export async function PUT(req:Request){
    const user=await requireAdmin(req);if(isAuthResponse(user))return user
    const b=await req.json().catch(()=>null),preset=seriesDefaults.find(c=>c.id===b?.id)
    if(!preset||typeof b.revision!=='string')return Response.json({error:'시리즈 또는 변경 버전을 확인하세요.'},{status:400})
    let value
    try{
        value=controls(b)
        validatePublication(value,preset.zone)
    }catch(e){return Response.json({error:(e as Error).message},{status:400})}
    try{
        if(!await updateSeries(preset.id,b.revision,value))return Response.json({error:'다른 변경이 먼저 저장됐습니다. 새로고침 후 다시 확인하세요.'},{status:409})
        return Response.json({series:await listSeries()})
    }catch{return Response.json({error:'예약 저장 상태를 다시 조회하세요.'},{status:503})}
}
