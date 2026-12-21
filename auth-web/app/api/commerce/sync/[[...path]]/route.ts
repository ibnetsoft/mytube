import {commercePrincipal,commerceBody} from '@/lib/stdCommerceIntegration'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {DomesticSyncService} from '@/lib/domesticSyncService'
export const dynamic='force-dynamic'
export const maxDuration=300
const headers={'Cache-Control':'private, no-store'}
async function handle(req:Request,{params}:{params:{path?:string[]}}){try{
    const p=await commercePrincipal(req);if(p.external)return Response.json({error:'가격·재고 동기화는 AIR 로그인으로 이용하세요.'},{status:403,headers})
    if(req.method!=='GET'&&!commerceSameOrigin(req))return Response.json({error:'같은 AIR 화면에서 요청하세요.'},{status:403,headers})
    const service=new DomesticSyncService(),path=(params.path||[]).join('/'),b=req.method==='POST'?await commerceBody(req):null,url=new URL(req.url);let result
    if(path==='state'&&!b)result=await service.state(p,{product_id:url.searchParams.get('product_id'),market:url.searchParams.get('market')})
    else if(path==='configure'&&b)result=await service.configure(p,b)
    else if(path==='quote'&&b)result=await service.quote(p,b)
    else if(path==='link'&&b)result=await service.link(p,b)
    else if(path==='preview'&&b)result=await service.preview(p,b)
    else if(path==='start'&&b)result=await service.start(p,b)
    else if(path==='process'&&b)result={job:await service.process(p,b.id)}
    else if(path==='cancel'&&b)result=await service.cancel(p,b)
    else return Response.json({error:'동기화 경로를 확인하세요.'},{status:404,headers})
    return Response.json(result,{headers})
}catch(e:any){return Response.json({error:/^[가-힣]/.test(e.message||'')?e.message:'마켓 API 연결·승인·허용 IP를 확인하세요.',...(e.name==='DomesticTransportError'?{code:e.code}:{})},{status:e.status||400,headers})}}
export const GET=handle
export const POST=handle
