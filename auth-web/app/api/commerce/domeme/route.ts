import {commerceBody,commercePrincipal} from '@/lib/stdCommerceIntegration'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {DomemeService} from '@/lib/domemeService'
export const dynamic='force-dynamic'
export const maxDuration=300
const headers={'Cache-Control':'private, no-store'}
async function handle(req:Request){
    try{
        const p=await commercePrincipal(req)
        if(p.external||req.method==='POST'&&!commerceSameOrigin(req))return Response.json({error:'AIR 로그인 화면에서 이용하세요.'},{status:403,headers})
        const service=new DomemeService()
        if(req.method==='GET')return Response.json(await service.state(p,new URL(req.url).searchParams.get('connection_id')||''),{headers})
        const b=await commerceBody(req)
        if(b.action==='save')return Response.json(await service.save(p,b),{headers})
        if(b.action==='sync')return Response.json(await service.run(p,b.connection_id,b.seller,b.version),{headers})
        return Response.json({error:'수집 요청을 확인하세요.'},{status:400,headers})
    }catch(e:any){return Response.json({error:e.status?e.message:'도매매 설정과 연결 상태를 확인하세요.'},{headers,status:e.status||400})}
}
export {handle as GET,handle as POST}
