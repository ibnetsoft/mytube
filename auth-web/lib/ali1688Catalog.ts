import {load} from 'cheerio'
import {createHash} from 'node:crypto'
import {ProductReadError,publicProductUrl} from './shoppingProductSource'
import {sourceVariant,finishSourceCatalog,type SourceVariantCatalog} from './commerceSourceVariants'
import {productVideoCandidates} from './shoppingSourceVideo'
import {ali1688ItemId} from './ali1688Api'

export type Ali1688Options={country:string;price_mode:'wholesale'|'consign';purchase_quantity:number}
const text=(v:any,max=2400)=>typeof v==='string'||typeof v==='number'?load(String(v)).text().replace(/\s+/g,' ').trim().slice(0,max):''
const id=(v:any)=>typeof v==='number'&&!Number.isSafeInteger(v)?'':text(v,100)
const amount=(v:any)=>/^\d{1,9}(?:\.\d{1,6})?$/.test(String(v??''))&&Number(v)>0?String(v):null
const integer=(v:any)=>/^\d{1,8}$/.test(String(v??''))?Number(v):null
const axis=(v:string)=>/^(color|colour|颜色|色|색상)$/i.test(v)?'color':/^(size|尺码|尺寸|사이즈)$/i.test(v)?'size':v
function fail(message:string,code='response_invalid'):never{throw new ProductReadError(message,'ali1688_'+code)}
export function ali1688Catalog(raw:any,url:string,options:Ali1688Options,at=new Date().toISOString()){
    // Only the official gateway's successful detail envelope is accepted, not third-party wrapper data.
    const r=raw?.result,d=r?.result||r?.data||r
    if(raw?.success===false||r?.success===false||!d||!ali1688ItemId(url)||id(d.offerId)!==ali1688ItemId(url))fail('1688 요청 상품과 응답 상품을 확인하지 못했습니다.','product_mismatch')
    if(d.status&&d.status!=='published')fail('1688에서 판매 중인 상품이 아닙니다.','product_unavailable')
    if(!Array.isArray(d.productSkuInfos)||!d.productSkuInfos.length)fail('1688 전체 SKU 목록이 없습니다. 단일 옵션으로 대체하지 않습니다.','skus_missing')
    if(d.productSkuInfos.length>100)fail('1688 옵션이 100개를 초과합니다. 상품을 나누어 가져오세요.','variant_limit')
    const name=text(d.subjectTrans||d.subject,300);if(!name)fail('1688 상품명이 없습니다.')
    const c:SourceVariantCatalog={adapter:'ali1688_official_api',complete:true,variants:[],photos:[],issues:[]},names=new Map<string,string>()
    for(const a of [...(Array.isArray(d.productAttribute)?d.productAttribute:[]),...d.productSkuInfos.flatMap((s:any)=>Array.isArray(s.skuAttributes)?s.skuAttributes:[])]){const n=text(a.attributeNameTrans||a.attributeName,80);if(id(a.attributeId)&&n)names.set(id(a.attributeId),axis(n))}
    const image=(v:any)=>{try{return typeof v==='string'&&v.trim()?publicProductUrl(new URL(v.trim(),url).href).href:''}catch{return ''}}
    const moq=integer(d.minOrderQuantity),qty=options.purchase_quantity,sale=d.productSaleInfo||{},onePiece=Array.isArray(d.tagInfoList)&&d.tagInfoList.some((t:any)=>t.key==='isOnePsale'&&(t.value===true||t.value==='true'))
    const quantityAllowed=options.price_mode==='consign'?onePiece:moq!==null&&moq>0&&qty>=moq
    let axes:string[]=[];let purchaseReady=quantityAllowed
    for(const s of d.productSkuInfos){
        const sku=id(s.skuId);if(!sku||!Array.isArray(s.skuAttributes))fail('1688 원본 SKU·옵션 연결이 불완전합니다.','skus_missing')
        const attrs=s.skuAttributes.map((a:any)=>({key:id(a.attributeId),name:names.get(id(a.attributeId))||'규격 '+id(a.attributeId),value:text(a.valueTrans||a.value,160),image:image(a.skuImageUrl)}))
        if(attrs.some((a:any)=>!a.key||!a.value)||new Set(attrs.map((a:any)=>a.key)).size!==attrs.length)fail('1688 옵션명·값이 불완전합니다.','skus_missing')
        if(!c.variants.length)axes=attrs.map((a:any)=>a.key)
        if(attrs.length!==axes.length||attrs.some((a:any)=>!axes.includes(a.key)))fail('1688 SKU별 옵션축이 다릅니다.','skus_missing')
        attrs.sort((a:any,b:any)=>axes.indexOf(a.key)-axes.indexOf(b.key))
        let price:string|null=null
        if(options.price_mode==='consign'&&onePiece)price=amount(s.consignPrice)
        if(options.price_mode==='wholesale'&&quantityAllowed){
            price=amount(s.price)
            if(!price&&Array.isArray(sale.priceRangeList)){
                const ranges=sale.priceRangeList.map((p:any)=>({start:integer(p.startQuantity),price:amount(p.price)}))
                if(ranges.some((p:any)=>p.start===null||p.start<1||!p.price)||new Set(ranges.map((p:any)=>p.start)).size!==ranges.length)fail('1688 도매 수량별 단가가 불완전합니다.','price_invalid')
                price=ranges.filter((p:any)=>p.start<=qty).sort((a:any,b:any)=>b.start-a.start)[0]?.price||null
            }
        }
        if(!price)purchaseReady=false
        const v=sourceVariant(ali1688ItemId(url)+':'+sku,'1688-'+sku,attrs.map((a:any)=>({name:a.name,value:a.value})),price,'CNY',s.amountOnSale,undefined,at,'ali1688_official_api')
        c.variants.push(v);for(const a of attrs)if(a.image)c.photos.push({url:a.image,variant_ids:[v.id],role:'variant'})
    }
    if(typeof d.description==='string'&&d.description.length>2000000)fail('1688 상세 자료 용량을 초과했습니다.','detail_limit')
    const $=load(typeof d.description==='string'?d.description:'');$('script,style,iframe').remove()
    const images:any[]=Array.isArray(d.productImage?.images)?[...d.productImage.images]:[];$('img').each((_,el)=>{const v=$(el).attr('src')||$(el).attr('data-src');if(v)images.push(v)})
    for(const value of images){const u=image(value);if(u)c.photos.push({url:u,variant_ids:c.variants.map(v=>v.id),role:'product_overview'})}
    const finished=finishSourceCatalog(c),facts:any[]=[{id:'name',field:'name',value:name},{id:'description',field:'description',value:text($.text())||name},{id:'purchase',field:'source_purchase_status',value:purchaseReady?'ready':'requires_quantity_or_price'},{id:'quantity',field:'source_purchase_quantity',value:String(qty)},{id:'price-mode',field:'source_price_mode',value:options.price_mode},{id:'moq',field:'source_min_order_quantity',value:moq===null?'unknown':String(moq)}].filter(f=>f.value).map(f=>({...f,source:'ali1688_official_api'}))
    for(const a of (Array.isArray(d.productAttribute)?d.productAttribute:[]).slice(0,20)){const n=text(a.attributeNameTrans||a.attributeName,100),value=text(a.valueTrans||a.value,1000);if(n&&value)facts.push({id:'property-'+facts.length,field:/^(brand|品牌|브랜드)$/i.test(n)?'brand':/^(material|fabric name|main fabric composition|面料名称|소재)$/i.test(n)?'material':'specification',value:n+': '+value,source:'ali1688_official_api:attributes'})}
    if(!purchaseReady)finished.issues.push('1688 최소 주문 수량·구매 방식·실제 SKU 단가를 확인해야 합니다. 할인·홍보 가격으로 원가를 대신하지 않습니다.')
    return{source:{requested_url:url,final_url:url,fetched_at:at,content_type:'application/json',acquisition:'ali1688_official_api',sha256:createHash('sha256').update(JSON.stringify(d)).digest('hex'),country:options.country,currency:'CNY',price_mode:options.price_mode,purchase_quantity:qty},product:{name,evidence:facts,video_candidates:productVideoCandidates([d.mainVideo,d.detailVideo],url),images:finished.photos.map(p=>p.url),unknown_fields:[]},variant_catalog:finished}
}
