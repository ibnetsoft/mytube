import {z} from 'zod'
import type {OrderSnapshot} from './commerceOrders'

const field=(max=100)=>z.string().trim().min(1).max(max).regex(/^[^\u0000-\u001f\u007f]+$/)
export const buyerSchema=z.object({
    clientId:field(256),clientSecret:field(1024),refreshToken:field(8192),
    group:field(),email:z.string().trim().email().max(240).regex(/^[\x21-\x7e]+$/),
    fullName:field(50),phoneNumber:z.string().regex(/^0\d{9,10}$/),postalCode:z.string().regex(/^\d{7}$/),
    stateOrRegion:field(40),city:field(60),addressLine1:field(80),addressLine2:z.string().trim().max(80),
    easyKey:z.string().trim().max(512).regex(/^[a-zA-Z0-9_-]*$/).default('')
})
export type Buyer=z.infer<typeof buyerSchema>
export const limitSchema=z.object({
    asin:z.string().regex(/^[A-Z0-9]{10}$/),maxQty:z.number().int().min(1).max(20),
    unit:z.number().int().min(1).max(10000000),tax:z.number().int().min(0).max(1000000),
    shipping:z.number().int().min(0).max(1000000),minPayment:z.number().int().min(1).max(999999999)
})
export type Limits=z.infer<typeof limitSchema>
export const parcelSchema=z.object({number:z.string().trim().regex(/^[a-zA-Z0-9-]{5,60}$/),carrier:z.string().trim().regex(/^[a-zA-Z0-9_. -]{2,64}$/)})
export function japanAsin(s:OrderSnapshot){
    return s.market==='naver'&&s.items.length===1?/^amazon-jp-([A-Z0-9]{10})$/.exec(s.items[0].sku)?.[1]:''
}
export function eligibleOrder(s:OrderSnapshot,l:Limits){
    const i=s.items[0]
    if(japanAsin(s)!==l.asin||s.status!=='PAYED'||s.unsupported.length||s.claim||!s.jpEligible||
        !i||i.tracking||i.held||i.cancelled||i.option||!Number.isSafeInteger(i.quantity)||i.quantity<1||i.quantity>l.maxQty||
        !Number.isSafeInteger(s.gross)||s.gross!<l.minPayment||i.id!==s.remote_id)
        throw Error('상품번호·옵션·결제액·수량 또는 취소·배송 보류 여부를 확인하세요.')
    return i.quantity
}
export function buyingPayload(c:Buyer,externalId:string,l:Limits,quantity:number){
    const money=(amount:number)=>({currencyCode:'JPY',amount})
    const charges=[['SUBTOTAL',quantity*l.unit],['TAX',l.tax],['SHIPPING',l.shipping]].map(([source,value])=>({
        expectationType:'ExpectedCharge',source,amount:money(Number(value))
    }))
    return {externalId,lineItems:[{externalId:'1',quantity,attributes:[{attributeType:'SelectedProductReference',
        productReference:{productReferenceType:'ProductIdentifier',id:l.asin}}],
        expectations:[{expectationType:'ExpectedUnitPrice',amount:money(l.unit)},...charges]}],
        attributes:[
            {attributeType:'PurchaseOrderNumber',purchaseOrderNumber:externalId},
            {attributeType:'BuyerReference',userReference:{userReferenceType:'UserEmail',emailAddress:c.email}},
            {attributeType:'BuyingGroupReference',groupReference:{groupReferenceType:'GroupIdentity',identifier:c.group}},
            {attributeType:'Region',region:'JP'},
            {attributeType:'SelectedPaymentMethodReference',paymentMethodReference:{paymentMethodReferenceType:'StoredPaymentMethod'}},
            {attributeType:'ShippingAddress',address:{addressType:'PhysicalAddress',countryCode:'JP',
                fullName:c.fullName,phoneNumber:c.phoneNumber,postalCode:c.postalCode,stateOrRegion:c.stateOrRegion,
                city:c.city,addressLine1:c.addressLine1,...(c.addressLine2?{addressLine2:c.addressLine2}:{})}}
        ],expectations:charges}
}
export type JPBox={order:string;shipment:string;packageId:string;carrier:string;number:string;status:string}
const id=(x:unknown)=>typeof x==='string'&&/^[\w-]{1,80}$/.test(x)?x:''
export function parseBuyingResult(d:any,qty:number){
    const line=d?.lineItems?.[0]
    if(!Array.isArray(d?.lineItems)||d.lineItems.length!==1||line?.externalId!=='1'||!Array.isArray(line.acceptedItems)||!Array.isArray(line.rejectedItems))
        throw Error('아마존 주문 응답 확인이 필요합니다.')
    const accepted=line.acceptedItems,boxes:JPBox[]=[],ids=new Set<string>()
    let count=0,shipped=0
    for(const a of accepted){
        if(!Number.isSafeInteger(a.quantity)||a.quantity<=0||!Array.isArray(a.artifacts))throw Error('아마존 주문 수량을 확인하세요.')
        count+=a.quantity
        const order=id(a.artifacts.find((x:any)=>x.acceptanceArtifactType==='OrderIdentifier')?.identifier)
        if(!order)throw Error('아마존 주문번호 확인 대기 중입니다.')
        ids.add(order)
        for(const g of a.artifacts.filter((x:any)=>x.acceptanceArtifactType==='ShipmentGroup')){
            const shipment=id(g.identifier)
            if(!shipment)continue
            const packages=d.acceptanceArtifacts?.find((x:any)=>x.acceptanceArtifactType==='Shipment'&&x.identifier===shipment)?.packages||[]
            const refs=(g.packageReferences||[]).filter((x:any)=>x.packageReferenceType==='CarrierTrackingNumber'&&id(x.value))
            if(refs.length&&Number.isSafeInteger(g.quantity)&&g.quantity>0)shipped+=g.quantity
            for(const ref of refs){
                if(boxes.some(b=>b.order===order&&b.shipment===shipment&&b.number===ref.value))continue
                const pkg=packages.find((x:any)=>x.packageReference?.value===ref.value)
                const detail=pkg?.packageAttributes?.find((x:any)=>x.packageAttributeType==='PackageTrackingAttribute')
                boxes.push({order,shipment,packageId:id(detail?.packageId),number:ref.value,carrier:String(detail?.carrierName||'').slice(0,80),status:'SHIPPED'})
            }
        }
    }
    const charges=(d.acceptanceArtifacts||[]).filter((x:any)=>x.acceptanceArtifactType==='Charge')
    const yen=charges.length&&charges.every((x:any)=>x.amount?.currencyCode==='JPY'&&Number.isSafeInteger(x.amount.amount))?
        charges.reduce((sum:number,x:any)=>sum+x.amount.amount,0):null
    const rejected=!!(line.rejectedItems.length||d.rejectionArtifacts?.length)
    const state=!count?(rejected?'rejected':'unknown'):rejected||count!==qty?'partial':'accepted'
    return {state,orders:[...ids],boxes,shipped,accepted:count,yen}
}
