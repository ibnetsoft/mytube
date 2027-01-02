import {commercePrincipal,commerceConnection,commerceBody} from '@/lib/stdCommerceIntegration'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {generateCopy,aiEnabled} from '@/lib/commerceCopy'
import {z} from 'zod'
export const maxDuration=60
export const dynamic='force-dynamic'
const body=z.object({connection_id:z.string().uuid(),title:z.string().trim().min(1).max(300),facts:z.string().trim().min(1).max(4000)})
export async function POST(req:Request){
    try{
        const p=await commercePrincipal(req)
        if(p.external||!commerceSameOrigin(req))return Response.json({error:'AIR 로그인 후 이용하세요.'},{status:403})
        const input=body.safeParse(await commerceBody(req))
        if(!input.success)return Response.json({error:'상품명과 확인된 규격·특징을 입력하세요.'},{status:400})
        const {connection_id,title,facts}=input.data
        await commerceConnection(p,connection_id)
        if(!aiEnabled())return Response.json({error:'서버에 상세 문구 AI 설정이 필요합니다.'},{status:503})
        return Response.json(await generateCopy({title,facts,option_name:''}),{headers:{'Cache-Control':'private, no-store'}})
    }catch(e:any){return Response.json({error:'문구 생성에 실패했습니다. 로그인과 설정을 확인하세요.'},{status:e.status||400})}
}
