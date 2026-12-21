import {commerceBody,commercePrincipal} from '@/lib/stdCommerceIntegration'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {socialOrigin} from '@/lib/socialPublishingOAuth'
import {Ali1688Connection} from '@/lib/ali1688Connection'
import {ProductReadError} from '@/lib/shoppingProductSource'
import {Ali1688Error} from '@/lib/ali1688Api'
export const dynamic='force-dynamic'
export const maxDuration=60
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}
const cookiePath='/api/commerce/1688/oauth'
export async function GET(req:Request,{params}:{params:{path?:string[]}}){
    const path=(params.path||[]).join('/'),origin=socialOrigin(req),service=new Ali1688Connection()
    if(path==='oauth/callback'){
        const u=new URL(req.url),nonce=/(?:^|;\s*)air_ali1688_oauth=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.get('cookie')||'')?.[1]||'';let result='failed'
        try{if(u.searchParams.has('error'))result='cancelled';else{await service.finish(u.searchParams.get('state')||'',nonce,u.searchParams.get('code')||'',origin);result='connected'}}catch{}
        return new Response(null,{status:303,headers:{...headers,Location:origin+'/std?tab=settings&settings_tab=suppliers&ali1688_oauth='+result,'Set-Cookie':`air_ali1688_oauth=; Path=${cookiePath}; HttpOnly; SameSite=Lax; Max-Age=0${origin.startsWith('https:')?'; Secure':''}`}})
    }
    try{const p=await commercePrincipal(req);if(p.external)return Response.json({error:'1688 연결은 AIR 로그인으로 이용하세요.'},{status:403,headers});if(path!=='state')return Response.json({error:'1688 연결 경로를 확인하세요.'},{status:404,headers});return Response.json(await service.state(p.owner,origin),{headers})}catch(e){return failure(e)}
}
export async function POST(req:Request,{params}:{params:{path?:string[]}}){
    try{const p=await commercePrincipal(req);if(p.external||!commerceSameOrigin(req))return Response.json({error:'로그인한 같은 AIR 화면에서 연결하세요.'},{status:403,headers})
        const b=await commerceBody(req),path=(params.path||[]).join('/'),origin=socialOrigin(req),service=new Ali1688Connection()
        if(path==='app')return Response.json(await service.configure(p.owner,b,origin),{headers})
        if(path==='oauth/start'){const r=await service.start(p.owner,b.expected_revision,origin);return Response.json({url:r.url},{headers:{...headers,'Set-Cookie':`air_ali1688_oauth=${r.nonce}; Path=${cookiePath}; HttpOnly; SameSite=Lax; Max-Age=600${origin.startsWith('https:')?'; Secure':''}`}})}
        if(path==='disconnect')return Response.json(await service.disconnect(p.owner,b.expected_revision,origin),{headers})
        if(path==='verify')return Response.json(await service.verify(p.owner,b.url,origin),{headers})
        return Response.json({error:'1688 연결 경로를 확인하세요.'},{status:404,headers})
    }catch(e){return failure(e)}
}
function failure(e:any){return Response.json({error:e instanceof Ali1688Error||e instanceof ProductReadError||e.status&&/^[가-힣]/.test(e.message||'')?e.message:'1688 연결 설정·저장소를 확인하세요.',...(e instanceof Ali1688Error||e instanceof ProductReadError?{code:e.code}:{})},{status:e.status||400,headers})}
