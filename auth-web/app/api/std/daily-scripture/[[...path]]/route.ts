import {commercePrincipal,commerceBody} from '@/lib/stdCommerceIntegration'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {DailyScriptureService} from '@/lib/dailyScriptureService'
import {SocialError} from '@/lib/socialPublishing'
export const dynamic='force-dynamic'
export const maxDuration=300
const headers={'Cache-Control':'private, no-store','Pragma':'no-cache','X-Content-Type-Options':'nosniff'}
async function handle(req:Request,{params}:{params:{path?:string[]}}){try{
    const p=await commercePrincipal(req);if(p.external)return Response.json({error:'내 AIR 계정으로 말씀을 설정하세요.'},{status:403,headers})
    if(req.method!=='GET'&&!commerceSameOrigin(req))return Response.json({error:'같은 AIR 화면에서 요청하세요.'},{status:403,headers})
    const body=req.method==='POST'?await commerceBody(req):{},url=new URL(req.url),service=new DailyScriptureService(),path=(params.path||[]).join('/')
    if(req.method==='GET'&&path==='state')return Response.json(await service.state(p),{headers})
    if(req.method==='POST'&&path==='configure')return Response.json(await service.configure(p,body),{headers})
    if(req.method==='POST'&&path==='preview')return Response.json(await service.preview(p,body),{headers})
    if(req.method==='POST'&&path==='publish-now')return Response.json(await service.publishNow(p,body),{headers})
    if(req.method==='POST'&&path==='process')return Response.json(await service.process(p,body.id),{headers})
    if(req.method==='GET'&&path==='file'){const f=await service.file(p,url.searchParams.get('id')||'',url.searchParams.get('kind')||'');return new Response(new Uint8Array(f.data),{headers:{...headers,'Content-Type':f.mime,'Content-Length':String(f.data.length),'Content-Disposition':`inline; filename="${f.name}"`}})}
    return Response.json({error:'말씀 경로를 확인하세요.'},{status:404,headers})
}catch(e:any){return Response.json({error:e instanceof SocialError?e.message:'말씀 제작·예약 상태를 확인하세요.'},{status:e.status||503,headers})}}
export const GET=handle
export const POST=handle
