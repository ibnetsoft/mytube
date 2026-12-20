import {NextResponse} from 'next/server'
import {commerceBody,commercePrincipal,commerceConnections,commerceProducts,saveCommerceProduct,commerceProduct,commerceVideoPreview,requestCommerceVideo,commerceVideoStatus,commerceVideoRequests,controlCommerceVideo} from '@/lib/stdCommerceIntegration'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
export const dynamic='force-dynamic'
export const maxDuration=60
const headers={'Cache-Control':'private, no-store'}
async function handle(req:Request,{params}:{params:{path?:string[]}}){
    try{
        const p=await commercePrincipal(req),path=params.path||[],url=new URL(req.url),method=req.method
        if(!p.external&&method!=='GET'&&!commerceSameOrigin(req))return NextResponse.json({error:'동일한 AIR Studio 화면에서 요청하세요.'},{status:403,headers})
        const body=method==='POST'?await commerceBody(req):null
        let result:any
        if(path.length===1&&path[0]==='connections')result=await commerceConnections(p,body)
        else if(path.length===1&&path[0]==='products')result=method==='GET'?await commerceProducts(p,url.searchParams.get('connection_id')||undefined):await saveCommerceProduct(p,body)
        else if(path.length===2&&path[0]==='products'&&method==='GET')result=await commerceProduct(p,path[1])
        else if(path.length===3&&path[0]==='products'&&path[2]==='video-plan'&&method==='POST')result=await commerceVideoPreview(p,path[1],body)
        else if(path.length===1&&path[0]==='video-requests')result=method==='GET'?await commerceVideoRequests(p,url.searchParams.get('connection_id')||undefined):await requestCommerceVideo(p,body)
        else if(path.length===2&&path[0]==='video-requests')result=method==='GET'?await commerceVideoStatus(p,path[1]):await controlCommerceVideo(p,path[1],body)
        else return NextResponse.json({error:'상품 연동 경로를 확인하세요.'},{status:404,headers})
        return NextResponse.json(result,{headers})
    }catch(e:any){return NextResponse.json({error:e.status||/^(상품|쇼핑|영상|이번|공개)/.test(e.message||'')?e.message:'상품 연동 요청을 처리하지 못했습니다.'},{status:e.status||400,headers})}
}
export const GET=handle
export const POST=handle
