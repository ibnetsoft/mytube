import {commercePrincipal,commerceBody} from '@/lib/stdCommerceIntegration'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {DailyFortuneService} from '@/lib/dailyFortuneService'
import {SocialError} from '@/lib/socialPublishing'
import {waitUntil} from '@vercel/functions'
export const dynamic='force-dynamic'
export const maxDuration=300
const headers={'Cache-Control':'private, no-store','Pragma':'no-cache','X-Content-Type-Options':'nosniff'}
async function handle(req:Request,{params}:{params:{path?:string[]}}){
    try{
        const p=await commercePrincipal(req)
        if(p.external)return Response.json({error:'AIR에 로그인한 내 계정으로 이용하세요.'},{status:403,headers})
        if(req.method!=='GET'&&!commerceSameOrigin(req))return Response.json({error:'같은 AIR 화면에서 요청하세요.'},{status:403,headers})
        const service=new DailyFortuneService(),path=(params.path||[]).join('/'),body=req.method==='POST'?await commerceBody(req):{},url=new URL(req.url)
        if(req.method==='GET'&&path==='state')return Response.json(await service.state(p),{headers})
        if(req.method==='GET'&&path==='file'){
            const file=await service.file(p,url.searchParams.get('id')||'',url.searchParams.get('kind')||'')
            return new Response(new Uint8Array(file.data),{headers:{...headers,'Content-Type':file.mime,'Content-Length':String(file.data.length),'Content-Disposition':`${url.searchParams.get('download')==='1'?'attachment':'inline'}; filename="${file.name}"`}})
        }
        if(req.method==='POST'&&path==='configure')return Response.json(await service.configure(p,body),{headers})
        if(req.method==='POST'&&path==='preview')return Response.json(await service.preview(p,body),{headers})
        if(req.method==='POST'&&path==='private-test'){const result=await service.privateTest(p,body);waitUntil(service.drain(p,result.job.id).catch(()=>{}));return Response.json(result,{status:202,headers})}
        if(req.method==='POST'&&path==='process')return Response.json(await service.process(p,body.id),{headers})
        return Response.json({error:'운세 설정 경로를 확인하세요.'},{status:404,headers})
    }catch(e:any){return Response.json({error:e instanceof SocialError?e.message:'운세 설정·제작 상태를 확인해 주세요.'},{status:e.status||503,headers})}
}
export const GET=handle
export const POST=handle
