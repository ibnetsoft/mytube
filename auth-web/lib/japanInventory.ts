import {japanDefaults,japanPrice,japanRules} from './japanCategory'
import type {CommerceProduct} from './commerceCatalog'

export type JapanPolicy={fx:number;dailyFx:boolean;shipping:number;fee:number;margin:number;minProfit:number;cap:number;safety:number;restock:boolean;hours:number;maxChange:number}
export type JapanOffer={asin:string;yen:number|null;units:number;seller:string;checked:string}
const fact=(product:CommerceProduct,key:string)=>product.facts.find(f=>f.field===key)?.value
export function japanSku(product:CommerceProduct){
    const asin=product.external_id.match(/^amazon-jp-([A-Z0-9]{10})$/)?.[1],v=product.variants[0]
    if(!asin||product.variants.length!==1||v.id!==asin||v.sku!==asin||v.options.length||v.currency!=='KRW'||!Number.isSafeInteger(v.stock)||!Number.isSafeInteger(Number(v.price))||Number(v.price)<10||
        fact(product,'reference_url')!=='https://www.amazon.co.jp/dp/'+asin||!product.facts.some(f=>f.field==='source_jp_review'&&f.source==='seller_confirmed'&&f.value==='confirmed'))
        throw Error('일본 아마존에서 검수한 단일 상품과 ASIN·판매가·할당 재고를 확인하세요.')
    return asin
}
export function defaultJapanPolicy(p:CommerceProduct):JapanPolicy{
    return {fx:Number(fact(p,'source_krw_per_jpy')||0),dailyFx:false,shipping:Number(fact(p,'source_jp_shipping')||0),
        fee:Number(fact(p,'source_jp_fee')||0),margin:Number(fact(p,'source_jp_margin')||0),minProfit:Number(fact(p,'source_jp_profit')||0),
        cap:p.variants[0].stock||0,safety:0,restock:false,hours:24,maxChange:15}
}
export function japanPolicy(input:JapanPolicy):JapanPolicy{
    const {fx,dailyFx,shipping,fee,margin,minProfit,cap,safety,restock,hours,maxChange}=input
    japanRules({...japanDefaults,fx,shipping,fee,margin,minProfit})
    if(typeof dailyFx!=='boolean'||typeof restock!=='boolean'||![1,3,6,12,24].includes(hours)||!Number.isSafeInteger(cap)||cap<1||cap>99999||
        !Number.isSafeInteger(safety)||safety<0||safety>99999||!Number.isFinite(maxChange)||maxChange<1||maxChange>100)
        throw Error('조회 주기·판매 상한·안전재고·변동 허용률을 확인하세요.')
    return {fx,dailyFx,shipping,fee,margin,minProfit,cap,safety,restock,hours,maxChange}
}
export function japanOffer(data:any,asin:string,now=Date.now()):JapanOffer{
    const q=data?.request_parameters,s=data?.stock_estimation,checked=new Date(now).toISOString()
    const processed=data?.request_metadata?.processed_at
    const domain=q?.amazon_domain??(/^https:\/\/(www\.)?amazon\.co\.jp\//.test(data?.request_metadata?.amazon_url||'')?'amazon.co.jp':'')
    if(data?.request_info?.success!==true||domain!=='amazon.co.jp'||q?.asin!==asin||
        processed!=null&&!(Math.abs(now-Date.parse(processed))<=10*60000))throw Error('다른 상품 또는 오래된 조회 응답입니다.')
    if(q.type==='product'){
        const product=data.product,a=product?.buybox_winner?.availability
        if(product?.asin===asin&&a?.type==='out_of_stock'&&a.in_stock!==true)return{asin,units:0,yen:null,seller:'',checked}
        throw Error('품절 여부를 확인할 수 없어 판매 수량과 가격을 유지합니다.')
    }
    if(q.type!=='stock_estimation'||s?.asin!==asin||s.has_stock_estimation!==true||!Number.isSafeInteger(s.stock_level)||s.stock_level<0)
        throw Error('재고 추정치가 없거나 ASIN이 다릅니다.')
    if(s.in_stock===false&&s.stock_level===0)return{asin,units:0,yen:null,seller:'',checked}
    if(s.in_stock!==true||s.stock_level<1||s.stock_level>99999999||s.min_quantity!==1||
        s.price?.currency!=='JPY'||!Number.isSafeInteger(s.price.value)||s.price.value<1||s.price.value>99999999||
        typeof s.seller?.id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(s.seller.id))throw Error('판매자·엔화 가격·재고·최소 주문 수량을 확인하세요.')
    return {asin,units:s.stock_level,yen:s.price.value,seller:s.seller.id,checked}
}
export function japanPlan(product:CommerceProduct,policy:JapanPolicy,offer:JapanOffer,rate?:{fx:number;date:string}){
    const asin=japanSku(product),v=product.variants[0],before={price:Number(v.price),stock:v.stock!}
    if(offer.asin!==asin)throw Error('ASIN이 일치하지 않습니다.')
    const fx=rate?.fx??policy.fx
    const rules=japanRules({...japanDefaults,...policy,fx})
    const quote=offer.yen?japanPrice(offer.yen,rules):null
    const available=Math.max(0,Math.min(policy.cap,offer.units-policy.safety))
    const stock=policy.restock?available:Math.min(available,before.stock)
    const price=quote?.price??before.price
    const large=Math.abs(price-before.price)*100>before.price*policy.maxChange
    if(!Number.isSafeInteger(price)||price>999999990||price<10)throw Error('계산된 가격이 네이버 판매가 범위를 벗어났습니다.')
    return {before,price,stock,available,fx,rateDate:rate?.date||null,profit:quote?.profit??null,large,offer}
}
export type JapanPlan=ReturnType<typeof japanPlan>
export function applyJapanPlan(product:CommerceProduct,plan:JapanPlan,policy:JapanPolicy){
    if(japanSku(product)!==plan.offer.asin)throw Error('원본 연결이 변경됐습니다.')
    const next=structuredClone(product),v=next.variants[0]
    v.price=String(plan.price);v.stock=plan.stock
    const updates:Record<string,string>={source_jp_restock:policy.restock?'allowed':'reduce_only'}
    if(plan.offer.yen)Object.assign(updates,{source_cost_jpy:String(plan.offer.yen),source_krw_per_jpy:String(plan.fx)})
    for(const [field,value] of Object.entries(updates)){
        const f=next.facts.find(x=>x.field===field)
        if(f){if(f.value!==value){f.value=value;f.source='amazon_jp_sync'}}
        else next.facts.push({id:'jp-'+field,field,value,source:'amazon_jp_sync'})
    }
    return next
}
