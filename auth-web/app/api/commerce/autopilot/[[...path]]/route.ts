import {commercePrincipal,commerceBody} from '@/lib/stdCommerceIntegration'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {CommerceAutopilotService} from '@/lib/commerceAutopilotService'
import {waitUntil} from '@vercel/functions'
export const dynamic='force-dynamic'
export const maxDuration=300
const headers={'Cache-Control':'private, no-store'}
async function handle(req:Request,{params}:{params:{path?:string[]}}){try{
    const p=await commercePrincipal(req);if(p.external)return Response.json({error:'통합 판매는 AIR 로그인으로 이용하세요.'},{status:403,headers})
    if(req.method!=='GET'&&!commerceSameOrigin(req))return Response.json({error:'같은 AIR 화면에서 요청하세요.'},{status:403,headers})
    const service=new CommerceAutopilotService(),path=params.path||[],b=req.method==='POST'?await commerceBody(req):null;let result:any
    if(req.method==='GET'&&path.join('/')==='configuration')result=await service.configuration(p)
    else if(req.method==='GET'&&path.join('/')==='jobs')result=await service.list(p)
    else if(req.method==='GET'&&path[0]==='jobs'&&path.length===2)result={job:await service.status(p,path[1])}
    else if(req.method==='POST'&&path.join('/')==='profile')result={profile:await service.saveProfile(p,b)}
    else if(req.method==='POST'&&path.join('/')==='start')result=await service.start(p,b)
    else if(req.method==='POST'&&path.join('/')==='resume')result=await service.resume(p,b)
    else if(req.method==='POST'&&path.join('/')==='cancel')result=await service.cancel(p,b)
    else return Response.json({error:'통합 판매 경로를 확인하세요.'},{status:404,headers})
    if(result.job&&req.method==='POST')waitUntil(service.tick(p,result.job.id).catch(()=>{}))
    return Response.json(result,{headers,status:result.job&&req.method==='POST'?202:200})
}catch(e:any){return Response.json({error:e.status||/^[가-힣]/.test(e.message||'')?e.message:'통합 판매 요청을 확인하세요.'},{headers,status:e.status||400})}}
export const GET=handle
export const POST=handle
