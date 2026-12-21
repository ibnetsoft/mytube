import {commercePrincipal,commerceBody} from '@/lib/stdCommerceIntegration'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {SocialPublishingService} from '@/lib/socialPublishingService'
import {socialProvider} from '@/lib/socialPublishing'
import {socialOrigin} from '@/lib/socialPublishingOAuth'
export const dynamic='force-dynamic'
export const maxDuration=300
const headers={'Cache-Control':'private, no-store','Pragma':'no-cache'}
async function handle(req:Request,{params}:{params:{path?:string[]}}){try{
    const p=await commercePrincipal(req);if(p.external)return Response.json({error:'채널 설정은 AIR 로그인으로 이용하세요.'},{status:403,headers})
    if(req.method!=='GET'&&!commerceSameOrigin(req))return Response.json({error:'같은 AIR 화면에서 요청하세요.'},{status:403,headers})
    const service=new SocialPublishingService(),path=(params.path||[]).join('/'),b=req.method==='POST'?await commerceBody(req):{};let result:any
    if(req.method==='GET'&&path==='state')result=await service.state(p)
    else if(req.method==='GET'&&path==='projects')result=await service.projects(p)
    else if(req.method==='POST'&&path==='configure')result=await service.configure(p,b)
    else if(req.method==='POST'&&path==='app')result=await service.oauth.configure(p.owner,b)
    else if(req.method==='POST'&&path==='app/managed')result=await service.oauth.useManaged(p.owner,b)
    else if(req.method==='POST'&&path==='disconnect'){await service.oauth.disconnect(p.owner,socialProvider(b.channel),b.expected_revision);result={disconnected:true}}
    else if(req.method==='POST'&&path==='oauth/start'){const r=await service.oauth.start(p.owner,socialProvider(b.channel),socialOrigin(req));return Response.json({url:r.url},{headers:{...headers,'Set-Cookie':`air_social_oauth_v2=${r.nonce}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=600${socialOrigin(req).startsWith('https:')?'; Secure':''}`}})}
    else if(req.method==='POST'&&path==='preview')result=await service.preview(p,b)
    else if(req.method==='POST'&&path==='start')result=await service.start(p,b)
    else if(req.method==='POST'&&path==='cancel')result=await service.cancel(p,b)
    else if(req.method==='POST'&&path==='process')result=await service.process(p,b)
    else return Response.json({error:'채널 게시 경로를 확인하세요.'},{status:404,headers})
    return Response.json(result,{headers})
}catch(e:any){return Response.json({error:e.name==='SocialError'||e.name==='SocialRemoteError'?e.message:'채널 연결과 게시 자료를 확인하세요.'},{status:e.status||400,headers})}}
export const GET=handle
export const POST=handle
