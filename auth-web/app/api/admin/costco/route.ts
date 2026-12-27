import {requireSuperAdmin,isAuthResponse} from '../_auth'
import {commerceBody} from '@/lib/stdCommerceIntegration'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {configure,overview} from '@/lib/costcoService'
import {CatalogError} from '@/lib/costcoCatalog'

export const dynamic='force-dynamic'
export const maxDuration=300
const headers={'Cache-Control':'private, no-store'}
export async function GET(req:Request){
    const a=await requireSuperAdmin(req)
    if(isAuthResponse(a))return a
    try{return Response.json(await overview(new URL(req.url).searchParams),{headers})}
    catch{return Response.json({error:'소싱 기록을 읽지 못했습니다.'},{status:503,headers})}
}
export async function POST(req:Request){
    const a=await requireSuperAdmin(req)
    if(isAuthResponse(a))return a
    if(!commerceSameOrigin(req))return Response.json({error:'AIR 화면에서 저장하세요.'},{status:403,headers})
    try{return Response.json(await configure(await commerceBody(req)),{headers})}
    catch(e){
        const known=e instanceof CatalogError
        return Response.json({error:known?e.message:'설정을 저장하지 못했습니다.'},{status:known?400:503,headers})
    }
}
