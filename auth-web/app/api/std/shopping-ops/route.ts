import {traffic} from '@/lib/shopTraffic'
import {SocialStore,socialKey} from '@/lib/socialPublishingStore'
import {supabaseAdmin} from '@/lib/supabaseAdmin'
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
        const query=new URL(req.url).searchParams
        if(req.method==='GET'&&query.get('stats')==='1'){
            const store=new SocialStore(),row=await store.get(socialKey(p.owner,'shoppingops'))
            if(!row)return Response.json({error:'운영 설정을 먼저 저장하세요.'},{status:404})
            const {board}=store.unpack(row)
            const stats=await traffic(store,supabaseAdmin,board,query.get('start')||'',query.get('end')||'')
            return Response.json(stats,{headers:{'Cache-Control':'private,no-store'}})
        }
        const result=req.method==='GET'?await readOps(p.owner):await writeOps(p.owner,await commerceBody(req))
        return Response.json(result,{headers:{'Cache-Control':'private,no-store'}})
    }catch(e){return errorResult(e)}
}
export {handle as GET,handle as POST}
