import {commercePrincipal,commerceBody} from '@/lib/stdCommerceIntegration'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {EnglishFortuneService} from '@/lib/englishFortuneService'
import {englishEdition} from '@/lib/englishFortuneContract'
import {socialOrigin} from '@/lib/socialPublishingOAuth'
import {SocialError} from '@/lib/socialPublishing'
import {waitUntil} from '@vercel/functions'
export const dynamic='force-dynamic'
export const maxDuration=300
const headers={'Cache-Control':'private, no-store','Pragma':'no-cache','X-Content-Type-Options':'nosniff'}
async function handle(req:Request,{params}:{params:{path?:string[]}}){try{
    const p=await commercePrincipal(req);if(p.external)return Response.json({error:'AIR 로그인으로 영어 운세를 설정하세요.'},{status:403,headers})
    if(req.method!=='GET'&&!commerceSameOrigin(req))return Response.json({error:'같은 AIR 화면에서 요청하세요.'},{status:403,headers})
    const body=req.method==='POST'?await commerceBody(req):{},url=new URL(req.url),edition=englishEdition(body.edition||url.searchParams.get('edition')),service=new EnglishFortuneService(edition),path=(params.path||[]).join('/')
    if(req.method==='GET'&&path==='state')return Response.json(await service.state(p),{headers})
    if(req.method==='POST'&&path==='oauth/start'){
        if(body.expected_app_revision!==((await service.oauth.summary(p.owner,'youtube')).app.revision||0))throw new SocialError('연결 앱 설정이 바뀌었습니다. 다시 확인하세요.',409)
        const app=await service.oauth.summary(p.owner,'youtube')
        if(!app.app.configured)await service.oauth.useManaged(p.owner,{channel:'youtube',expected_revision:0})
        const r=await (service.oauth as any).startFor(p.owner,String(body.handle||''),socialOrigin(req))
        return Response.json({url:r.url},{headers:{...headers,'Set-Cookie':`air_social_oauth_v2=${r.nonce}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=600${socialOrigin(req).startsWith('https:')?'; Secure':''}`}})
    }
    if(req.method==='POST'&&path==='configure')return Response.json(await service.configure(p,body),{headers})
    if(req.method==='POST'&&path==='preview')return Response.json(await service.preview(p,body),{headers})
    if(req.method==='POST'&&path==='process')return Response.json(await service.process(p,body.id),{headers})
    if(req.method==='POST'&&path==='private-test'){const r=await service.privateTest(p,body);waitUntil(service.drain(p,r.job.id).catch(()=>{}));return Response.json(r,{status:202,headers})}
    if(req.method==='POST'&&path==='publish-now'){const r=await service.publishNow(p,body);waitUntil(service.drain(p,r.job.id).catch(()=>{}));return Response.json(r,{status:202,headers})}
    if(req.method==='GET'&&path==='file'){const file=await service.file(p,url.searchParams.get('id')||'',url.searchParams.get('kind')||'');return new Response(new Uint8Array(file.data),{headers:{...headers,'Content-Type':file.mime,'Content-Length':String(file.data.length),'Content-Disposition':`${url.searchParams.get('download')==='1'?'attachment':'inline'}; filename="${file.name}"`}})}
    return Response.json({error:'영어 운세 경로를 확인하세요.'},{status:404,headers})
}catch(e:any){return Response.json({error:e instanceof SocialError?e.message:'영어 운세 설정·제작 상태를 확인하세요.'},{status:e.status||503,headers})}}
export const GET=handle
export const POST=handle
