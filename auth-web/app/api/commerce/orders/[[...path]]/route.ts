import {commercePrincipal,commerceBody} from '@/lib/stdCommerceIntegration'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {CommerceOrderService} from '@/lib/commerceOrderService'
export const dynamic='force-dynamic'
export const maxDuration=300
const headers={'Cache-Control':'private, no-store','Pragma':'no-cache'}
async function handle(req:Request,{params}:{params:{path?:string[]}}){try{const p=await commercePrincipal(req);if(p.external)return Response.json({error:'주문 관리는 AIR 로그인으로 이용하세요.'},{status:403,headers});if(req.method!=='GET'&&!commerceSameOrigin(req))return Response.json({error:'같은 AIR 화면에서 요청하세요.'},{status:403,headers});const service=new CommerceOrderService(),path=(params.path||[]).join('/'),u=new URL(req.url),b=req.method==='POST'?await commerceBody(req):Object.fromEntries(u.searchParams);let result
    if(req.method==='GET'&&path==='accounts')result=await service.accounts(p)
    else if(req.method==='GET'&&path==='state')result=await service.state(p,b)
    else if(req.method==='GET'&&path==='list')result=await service.list(p,b)
    else if(req.method==='POST'&&path==='configure')result=await service.configure(p,b)
    else if(req.method==='POST'&&path==='japan')result=await service.japan(p,b)
    else if(req.method==='POST'&&path==='purchase')result=await service.purchase(p,b)
    else if(req.method==='POST'&&path==='collect')result=await service.collect(p,b)
    else if(req.method==='POST'&&path==='lookup')result=await service.lookup(p,b)
    else if(req.method==='POST'&&path==='stop')result=await service.stop(p,b)
    else if(req.method==='POST'&&path==='refresh')result=await service.refresh(p,b)
    else if(req.method==='POST'&&path==='details')result=await service.refresh(p,b,true)
    else if(req.method==='POST'&&path==='preview')result=await service.preview(p,b)
    else if(req.method==='POST'&&path==='start')result=await service.start(p,b)
    else if(req.method==='POST'&&path==='cancel')result=await service.cancelAction(p,b)
    else if(req.method==='POST'&&path==='process')result=await service.process(p,b)
    else return Response.json({error:'주문 관리 경로를 확인하세요.'},{status:404,headers})
    return Response.json(result,{headers})
}catch(e:any){return Response.json({error:e.name==='DomesticTransportError'?'주문 API 권한·연결·허용 IP와 판매자센터의 주문 상태를 확인하세요.':/^[가-힣]/.test(e.message||'')?e.message:'주문 처리 자료를 확인하세요.',...(e.name==='DomesticTransportError'?{code:e.code}:{})},{status:e.status||400,headers})}}
export const GET=handle
export const POST=handle
