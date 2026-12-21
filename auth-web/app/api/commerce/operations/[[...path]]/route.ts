import {commercePrincipal,commerceBody} from '@/lib/stdCommerceIntegration'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {CommerceOperationsService} from '@/lib/commerceOperationsService'
export const dynamic='force-dynamic'
export const maxDuration=300
const headers={'Cache-Control':'private, no-store'}
async function handle(req:Request,{params}:{params:{path?:string[]}}){try{const p=await commercePrincipal(req);if(p.external)return Response.json({error:'상품 운영은 AIR 로그인으로 이용하세요.'},{status:403,headers});if(req.method!=='GET'&&!commerceSameOrigin(req))return Response.json({error:'같은 AIR 화면에서 요청하세요.'},{status:403,headers});const path=(params.path||[]).join('/'),service=new CommerceOperationsService(),u=new URL(req.url);let result
    if(path==='products'&&req.method==='GET')result=await service.list(p,{connection_id:u.searchParams.get('connection_id'),search:u.searchParams.get('search'),field:u.searchParams.get('field')||'name',page:u.searchParams.get('page')||0})
    else if(path==='templates'&&req.method==='GET')result=await service.templates(p,u.searchParams.get('market')||'')
    else if(path==='templates'&&req.method==='POST')result=await service.saveTemplate(p,await commerceBody(req))
    else return Response.json({error:'상품 운영 경로를 확인하세요.'},{status:404,headers})
    return Response.json(result,{headers})
}catch(e:any){return Response.json({error:/^[가-힣]/.test(e.message||'')?e.message:'상품 운영 자료를 확인하세요.'},{status:e.status||400,headers})}}
export const GET=handle
export const POST=handle
