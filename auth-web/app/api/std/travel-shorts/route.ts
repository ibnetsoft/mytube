import {readSelection} from '@/lib/videoCategoryStore'
import {requireStdUser} from '@/lib/stdWeb'
import {commerceBody} from '@/lib/stdCommerceIntegration'
import {commerceSameOrigin} from '@/lib/commerceRequestOrigin'
import {previewTravel,travelUrl} from '@/lib/travelSource'
import {startTravel,travelConnection,travelStatus} from '@/lib/travelProduction'
import {controlShoppingProduction,shoppingProductions} from '@/lib/stdShoppingProduction'
import {ProductionPlanError} from '@/lib/stdAiChatProductionPlans'
import {ProductReadError} from '@/lib/shoppingProductSource'
import {SocialError} from '@/lib/socialPublishing'

export const dynamic='force-dynamic'
export const maxDuration=180
const respond=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})

async function handle(req:Request){
    if(new URL(req.url).searchParams.has('impersonate')||new URL(req.url).searchParams.has('email')||!commerceSameOrigin(req)||req.headers.get('x-impersonate-email')||req.headers.get('authorization')?.startsWith('Bearer air_commerce_'))
        return respond({error:'본인 계정으로 에어스튜디오에서 진행하세요.'},403)
    const auth=await requireStdUser(req)
    if(!auth.ok)return auth.response
    const owner=auth.requester.email.toLowerCase()
    try{
        if(req.method==='GET')return respond(await travelStatus(owner))
        const body=await commerceBody(req)
        if(body.action==='preview'){
            const source=travelUrl(body.url)
            try{return respond(await previewTravel(source.url))}
            catch(e){
                if(!(e instanceof ProductReadError)||e.code==='blocked_address')throw e
                return respond({...source,name:'',description:'',photos:[],warning:'공개 페이지를 읽지 못했습니다. 주소를 확인하거나 사용 가능한 상품 설명과 사진을 직접 추가하세요.'})
            }
        }
        if(body.action==='files'&&body.rights===true)return respond({connection_id:await travelConnection(owner)})
        if(body.action==='start'){
            const selection=body.category_selection
            if(!selection)return respond(await startTravel(owner,body),201)
            let notes:string
            try { notes=(await readSelection(selection,'travel')).notes }
            catch(e){return respond({error:e instanceof Error?e.message:'여행 설정을 확인하세요.'},400)}
            return respond(await startTravel(owner,{...body,seconds:selection.length},undefined,{look:selection.style,notes}),201)
        }
        if(['retry','cancel'].includes(body.action)){
            const {items}=await shoppingProductions(owner,true)
            if(!items.some((r:any)=>r.id===body.id&&r.travel))return respond({error:'내 여행쇼츠 작업을 확인하세요.'},404)
            return respond(await controlShoppingProduction(owner,body))
        }
        return respond({error:'여행쇼츠 요청을 확인하세요.'},400)
    }catch(e){
        if(e instanceof ProductionPlanError||e instanceof SocialError)return respond({error:e.message},e.status)
        if(e instanceof ProductReadError)return respond({error:e.message},400)
        return respond({error:'여행쇼츠 자료를 확인하지 못했습니다. 원본 사진과 연결 상태를 확인한 뒤 다시 시도하세요.'},503)
    }
}
export {handle as GET,handle as POST}
