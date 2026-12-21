import {commerceBody,commercePrincipal} from '@/lib/stdCommerceIntegration'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {CommerceImportService} from '@/lib/commerceImportService'
import {commerceExcelTemplate} from '@/lib/commerceExcel'
import {COMMERCE_EXCEL_LIMITS} from '@/lib/commerceExcelFormat'
export const dynamic='force-dynamic'
export const maxDuration=300
const headers={'Cache-Control':'private, no-store'}
async function handle(req:Request,{params}:{params:{path?:string[]}}){
    try{
        const p=await commercePrincipal(req);if(p.external)return Response.json({error:'엑셀 일괄 등록은 AIR 로그인으로 이용하세요.'},{status:403,headers})
        if(req.method!=='GET'&&!commerceSameOrigin(req))return Response.json({error:'동일한 AIR 화면에서 요청하세요.'},{status:403,headers})
        const service=new CommerceImportService(),path=params.path||[];let result
        if(path.length===1&&path[0]==='template'&&req.method==='GET')return new Response(new Uint8Array(await commerceExcelTemplate()),{headers:{...headers,'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="AIR-commerce-import-v1.xlsx"'}})
        if(!path.length&&req.method==='GET')result=await service.list(p,new URL(req.url).searchParams.get('connection_id')||'')
        else if(!path.length&&req.method==='POST'){
            if(!req.headers.get('content-type')?.startsWith('multipart/form-data'))throw Error('엑셀 파일을 선택하세요.')
            const reader=req.body?.getReader();if(!reader)throw Error('파일을 선택하세요.');const chunks:Uint8Array[]=[];let bytes=0
            while(true){const r=await reader.read();if(r.done)break;bytes+=r.value.length;if(bytes>COMMERCE_EXCEL_LIMITS.fileBytes+64000){await reader.cancel();return Response.json({error:'엑셀은 3MB 이하로 올리세요.'},{status:413,headers})}chunks.push(r.value)}
            const form=await new Response(Buffer.concat(chunks),{headers:{'Content-Type':req.headers.get('content-type')!}}).formData(),file=form.get('file')
            if(!file||typeof file==='string'||!file.name.toLowerCase().endsWith('.xlsx')||file.size>COMMERCE_EXCEL_LIMITS.fileBytes)throw Error('3MB 이하의 XLSX 파일을 선택하세요.')
            result=await service.stage(p,String(form.get('connection_id')||''),Buffer.from(await file.arrayBuffer()))
        }else if(path.length===1&&req.method==='GET')result=await service.status(p,path[0])
        else if(path.length===1&&req.method==='POST'){
            const b=await commerceBody(req)
            if(b.action==='start')result=await service.start(p,path[0],b)
            else if(b.action==='process')result=await service.process(p,path[0])
            else if(b.action==='cancel')result=await service.cancel(p,path[0])
            else if(b.action==='market-preview')result=await service.marketPreview(p,path[0],b)
            else if(b.action==='market-start')result=await service.marketStart(p,path[0],b)
            else return Response.json({error:'엑셀 작업 동작을 확인하세요.'},{status:400,headers})
        }else return Response.json({error:'엑셀 경로를 확인하세요.'},{status:404,headers})
        return Response.json(result,{headers})
    }catch(e:any){return Response.json({error:e.status||/^[가-힣]/.test(e.message||'')?e.message:'엑셀 처리 중 오류가 발생했습니다. 양식과 행별 입력을 확인하세요.'},{status:e.status||400,headers})}
}
export const GET=handle
export const POST=handle
