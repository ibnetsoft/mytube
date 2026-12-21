import {commerceBody,commercePrincipal,commerceConnection,commerceProduct} from '@/lib/stdCommerceIntegration'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {acquireCommerceProduct,CommerceSourcePending} from '@/lib/commerceProductAcquisition'
import {supabaseAdmin} from '@/lib/supabaseAdmin'
export const dynamic='force-dynamic'
export const maxDuration=300
const headers={'Cache-Control':'private, no-store'}
export async function POST(req:Request){
    try{
        const p=await commercePrincipal(req);if(p.external)return Response.json({error:'상품 URL 수집은 AIR 로그인으로 이용하세요.'},{status:403,headers})
        if(!commerceSameOrigin(req))return Response.json({error:'같은 AIR 화면에서 요청하세요.'},{status:403,headers})
        const b=await commerceBody(req);if(!Number.isSafeInteger(b.capture_at)||b.capture_at<Date.now()-10*60000||b.capture_at>Date.now()+60000)throw Error('상품 수집 시각을 확인하고 다시 시작하세요.')
        const c=await commerceConnection(p,b.connection_id),imported=await acquireCommerceProduct({owner:p.owner,url:b.url,connection_id:c.id,retry:b.capture_at})
        const q=await supabaseAdmin.from('std_commerce_products').select('id').eq('owner_email',p.owner).eq('connection_id',c.id).eq('external_id',imported.product.external_id).abortSignal(AbortSignal.timeout(10000)).maybeSingle();if(q.error)throw Error('상품 원장 중복 조회 실패')
        // Fresh source data is a reviewable draft. Never overwrite an existing
        // seller's quantities, margin prices, disclosures or images automatically.
        const existing=q.data?await commerceProduct(p,q.data.id):null
        return Response.json({...imported,existing:existing?{id:existing.id,revision:existing.revision,product:existing.product}:null},{headers})
    }catch(e:any){if(e instanceof CommerceSourcePending)return Response.json({pending:true,message:e.message},{status:202,headers});return Response.json({error:e.status||e.name==='ProductReadError'||/^[가-힣]/.test(e.message||'')?e.message:'상품 URL 수집 경로를 확인하세요.',code:e.code||undefined},{status:e.status||400,headers})}
}
