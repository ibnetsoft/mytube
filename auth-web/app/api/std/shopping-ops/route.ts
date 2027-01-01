import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {commercePrincipal,commerceBody} from '@/lib/stdCommerceIntegration'
import {readOps,writeOps,errorResult} from '@/lib/shoppingOpsService'
export const dynamic='force-dynamic'
export const maxDuration=300
async function handle(req:Request){
    try{
        if(req.method==='POST'&&!commerceSameOrigin(req))return Response.json({error:'AIR Studio 화면에서 요청하세요.'},{status:403})
        if(req.headers.get('x-impersonate-email')||new URL(req.url).searchParams.has('impersonate')||new URL(req.url).searchParams.has('email'))return Response.json({error:'쇼핑쇼츠는 본인 계정으로 이용하세요.'},{status:403})
        const p=await commercePrincipal(req)
        if(p.external)return Response.json({error:'AIR Studio 로그인이 필요합니다.'},{status:403})
        const result=req.method==='GET'?await readOps(p.owner):await writeOps(p.owner,await commerceBody(req))
        return Response.json(result,{headers:{'Cache-Control':'private,no-store'}})
    }catch(e){return errorResult(e)}
}
export {handle as GET,handle as POST}
