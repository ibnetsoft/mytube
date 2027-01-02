import {commerceBody,commerceConnection,commercePrincipal} from '@/lib/stdCommerceIntegration'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {domesticHash} from '@/lib/domesticMarketStore'
import {JapanSyncService} from '@/lib/japanSyncService'
import {japanImport} from '@/lib/japanImport'
import {CommerceImportService} from '@/lib/commerceImportService'
import {collectJapan,japanRate,japanAccess} from '@/lib/japanProvider'

export const dynamic='force-dynamic'
export const maxDuration=300
const headers={'Cache-Control':'private, no-store'}
export async function POST(req:Request){
    try{
        const p=await commercePrincipal(req)
        if(p.external||!commerceSameOrigin(req))return Response.json({error:'AIR 로그인 화면에서 이용하세요.'},{status:403,headers})
        const b=await commerceBody(req)
        if(['inventory','preview','apply','stop'].includes(b.action)){
            const service=new JapanSyncService()
            const result=b.action==='inventory'?await service.state(p,b.product_id):b.action==='stop'?await service.stop(p,b):b.action==='preview'?await service.preview(p,b):await service.apply(p,b)
            return Response.json(result,{headers})
        }
        if(!b.connection_id)throw Error('상품 연결을 선택하세요.')
        await commerceConnection(p,b.connection_id)
        if(b.action==='status')return Response.json(japanAccess(p.owner),{headers})
        if(b.action==='rate')return Response.json(await japanRate(),{headers})
        if(b.action==='collect')return Response.json(await collectJapan(p.owner,b),{headers})
        if(b.action==='stage'){
            const {items,node}=japanImport(b)
            const batch=await new CommerceImportService().stageItems(p,b.connection_id,{items,global_errors:[],file_sha256:domesticHash(items)},node)
            return Response.json(batch,{headers})
        }
        throw Error('요청 유형을 확인하세요.')
    }catch(e:any){
        const error=e.status===401?'AIR Studio 로그인 후 이용하세요.':/^[가-힣]/.test(e?.message||'')?e.message:'수집 요청을 확인하세요. 참고 환율 조회가 어려우면 직접 입력하세요.'
        return Response.json({error},{headers,status:e.status||400})
    }
}
