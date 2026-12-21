import {commercePrincipal,commerceBody} from '@/lib/stdCommerceIntegration'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {DomesticMarketService} from '@/lib/domesticMarketService'
import {naverEgressStatus} from '@/lib/naverEgress'
export const dynamic='force-dynamic'
export const maxDuration=300
const headers={'Cache-Control':'private, no-store'}
async function handle(req:Request,{params}:{params:{path?:string[]}}){
    try{
        const p=await commercePrincipal(req);if(p.external)return Response.json({error:'국내 마켓 관리는 AIR 로그인으로 이용하세요.'},{status:403,headers})
        if(req.method!=='GET'&&!commerceSameOrigin(req))return Response.json({error:'같은 AIR 화면에서 요청하세요.'},{status:403,headers})
        const service=new DomesticMarketService(),path=(params.path||[]).join('/'),b=req.method==='POST'?await commerceBody(req):null,url=new URL(req.url);let result
        if(path==='egress')result=await naverEgressStatus(p.owner,!!b)
        else if(path==='accounts')result=b?await service.saveAccount(p,b):await service.accounts(p)
        else if(path==='listings')result=b?await service.saveListing(p,b):await service.listings(p,url.searchParams.get('product_id')||'')
        else if(path==='preview'&&b)result=await service.preview(p,b)
        else if(path==='publish'&&b)result=await service.publish(p,b)
        else if(path==='category'&&b)result=await service.category(p,b)
        else if(path==='category-recommend'&&b)result=await service.recommendCategory(p,b)
        else if(path==='brands'&&b)result=await service.brands(p,b)
        else if(path==='jobs'&&!b)result=await service.jobs(p)
        else if(path==='process'&&b)result={job:await service.processOwned(p,b.id)}
        else if(path==='reconcile'&&b)result=await service.reconcile(p,b)
        else return Response.json({error:'국내 마켓 경로를 확인하세요.'},{status:404,headers})
        return Response.json(result,{headers})
    }catch(e:any){const safe=e.status||e.name!=='DomesticTransportError'&&/^[가-힣]/.test(e.message||'');return Response.json({error:safe?e.message:'마켓 API 연결·승인·허용 IP를 확인하세요.',...(e.name==='DomesticTransportError'?{code:e.code}:{})},{status:e.status||400,headers})}
}
export const GET=handle
export const POST=handle
