import ipaddr from 'ipaddr.js'

export const COMMERCE_PRODUCT_CONTRACT='commerce_product/v1'
export const COMMERCE_BRIEF_CONTRACT='commerce_product_brief/v1'
export type CommerceFact={id:string;field:string;value:string;source:string}
export type CommerceSourceInventory={source_id:string;adapter:string;stock:number|null;availability:'in_stock'|'out_of_stock'|'unknown';captured_at:string}
export type CommerceVariant={id:string;sku:string;options:{name:string;value:string}[];price:string|null;currency:string|null;stock:number|null;source_inventory?:CommerceSourceInventory}
export type CommercePhoto={id:string;url:string;sha256:string;mime_type:string;variant_ids:string[];role:string}
export type CommerceSourceVideo={id:string;url:string;source_url:string;sha256:string;mime_type:'video/mp4';variant_ids:string[];duration_seconds:number;width:number;height:number}
export type CommerceProduct={contract:typeof COMMERCE_PRODUCT_CONTRACT;external_id:string;name:string;brand:string;category:string;description:string;facts:CommerceFact[];variants:CommerceVariant[];assets:CommercePhoto[];source_videos?:CommerceSourceVideo[]}
export type CommerceBrief={contract:typeof COMMERCE_BRIEF_CONTRACT;connection_id:string;product_id:string;product_revision:number;variant_id:string;product:CommerceProduct}
export function commerceUuid(value:unknown):value is string{return typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)}
function fail(field:string):never{throw Error('상품 연동 입력을 확인하세요: '+field)}
function obj(v:any,keys:string[],field:string){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))fail(field)}
function text(v:any,max:number,field:string,required=true){if(typeof v!=='string'||v.length>max||required&&!v.trim()||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v))fail(field);return v.trim()}
function list(v:any,max:number,field:string){if(!Array.isArray(v)||v.length>max)fail(field);return v}
function unique(rows:{id:string}[],field:string){if(new Set(rows.map(x=>x.id)).size!==rows.length)fail(field+' 중복 ID')}
export function commercePublicUrl(v:any){
    const value=text(v,2048,'사진 URL');let url:URL
    try{url=new URL(value)}catch{fail('사진 URL')}
    const host=url.hostname.replace(/^\[|\]$/g,'').replace(/\.$/,'').toLowerCase()
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.port||/[\s\\]/.test(value)||!host.includes('.')||/(^|\.)(localhost|local|internal)$/.test(host))fail('공개 사진 URL')
    if(ipaddr.isValid(host)){const ip=ipaddr.parse(host);if(ip.range()!=='unicast'||ip.kind()==='ipv6'&&(ip as ipaddr.IPv6).isIPv4MappedAddress())fail('공개 사진 URL')}
    url.hash='';return url.href
}
export function validatedCommerceProduct(value:any):CommerceProduct{
    obj(value,['contract','external_id','name','brand','category','description','facts','variants','assets','source_videos'],'상품')
    if(value.contract!==COMMERCE_PRODUCT_CONTRACT)fail('contract')
    const variants=list(value.variants,100,'옵션').map((v:any)=>{
        obj(v,['id','sku','options','price','currency','stock','source_inventory'],'옵션')
        const options=list(v.options,8,'옵션 값').map((o:any)=>{obj(o,['name','value'],'옵션 값');return{name:text(o.name,80,'옵션명'),value:text(o.value,160,'옵션값')}})
        if(new Set(options.map(o=>o.name)).size!==options.length)fail('중복 옵션명')
        if(v.price!=null&&(typeof v.price!=='string'||!/^\d{1,12}(?:\.\d{1,6})?$/.test(v.price)))fail('가격')
        if(v.currency!=null&&(typeof v.currency!=='string'||!/^[A-Z]{3}$/.test(v.currency)))fail('통화')
        if((v.price!=null)!==(v.currency!=null))fail('가격·통화')
        if(v.stock!=null&&(!Number.isSafeInteger(v.stock)||v.stock<0))fail('재고')
        let source_inventory:CommerceSourceInventory|undefined
        if(v.source_inventory!==undefined){const s=v.source_inventory;obj(s,['source_id','adapter','stock','availability','captured_at'],'원본 재고');if(s.stock!==null&&(!Number.isSafeInteger(s.stock)||s.stock<0)||!['in_stock','out_of_stock','unknown'].includes(s.availability)||typeof s.captured_at!=='string'||!Number.isFinite(Date.parse(s.captured_at)))fail('원본 재고');source_inventory={source_id:text(s.source_id,160,'원본 SKU'),adapter:text(s.adapter,80,'수집 방식'),stock:s.stock,availability:s.availability,captured_at:s.captured_at}}
        return{id:text(v.id,100,'옵션 ID'),sku:text(v.sku,120,'SKU'),options,price:v.price??null,currency:v.currency??null,stock:v.stock??null,...(source_inventory?{source_inventory}:{})}
    })
    if(!variants.length)fail('최소 1개 옵션');unique(variants,'옵션')
    if(new Set(variants.map(v=>v.sku)).size!==variants.length)fail('중복 SKU')
    const facts=list(value.facts,48,'상품 근거').map((f:any)=>{obj(f,['id','field','value','source'],'상품 근거');return{id:text(f.id,80,'근거 ID'),field:text(f.field,80,'근거 항목'),value:text(f.value,2400,'근거 값'),source:text(f.source,500,'근거 출처')}})
    unique(facts,'근거')
    const assets=list(value.assets,32,'원본 사진').map((a:any)=>{
        obj(a,['id','url','sha256','mime_type','variant_ids','role'],'원본 사진')
        if(typeof a.sha256!=='string'||!/^[a-f0-9]{64}$/.test(a.sha256)||!['image/jpeg','image/png','image/webp'].includes(a.mime_type))fail('원본 사진 해시·형식')
        const ids=list(a.variant_ids,100,'사진 옵션').map((id:any)=>text(id,100,'사진 옵션 ID'))
        if(!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!variants.some(v=>v.id===id)))fail('사진 옵션 연결')
        return{id:text(a.id,100,'사진 ID'),url:commercePublicUrl(a.url),sha256:a.sha256,mime_type:a.mime_type,variant_ids:ids.sort(),role:text(a.role,80,'사진 구도')}
    })
    unique(assets,'사진')
    const source_videos=value.source_videos===undefined?undefined:list(value.source_videos,4,'원본 영상').map((v:any)=>{
        obj(v,['id','url','source_url','sha256','mime_type','variant_ids','duration_seconds','width','height'],'원본 영상')
        if(v.mime_type!=='video/mp4'||!/^[a-f0-9]{64}$/.test(v.sha256||'')||!Number.isFinite(v.duration_seconds)||v.duration_seconds<.5||v.duration_seconds>600||!Number.isInteger(v.width)||!Number.isInteger(v.height)||Math.min(v.width,v.height)<128||v.width*v.height>32000000)fail('원본 영상 파일·길이·화면')
        const ids=list(v.variant_ids,100,'영상 옵션').map((id:any)=>text(id,100,'영상 옵션 ID'));if(!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!variants.some(v=>v.id===id)))fail('영상 옵션 연결')
        return{id:text(v.id,100,'영상 ID'),url:commercePublicUrl(v.url),source_url:commercePublicUrl(v.source_url),sha256:v.sha256,mime_type:'video/mp4' as const,variant_ids:ids.sort(),duration_seconds:v.duration_seconds,width:v.width,height:v.height}
    });if(source_videos)unique(source_videos,'영상')
    return{contract:COMMERCE_PRODUCT_CONTRACT,external_id:text(value.external_id,160,'외부 상품 ID'),name:text(value.name,300,'상품명'),brand:text(value.brand??'',160,'브랜드',false),category:text(value.category??'',200,'카테고리',false),description:text(value.description??'',12000,'상세 설명',false),facts,variants,assets,...(source_videos!==undefined?{source_videos}:{})}
}
export function validatedCommerceBrief(value:any):CommerceBrief{
    obj(value,['contract','connection_id','product_id','product_revision','variant_id','product'],'제작 상품')
    if(value.contract!==COMMERCE_BRIEF_CONTRACT||!commerceUuid(value.connection_id)||!commerceUuid(value.product_id)||!Number.isSafeInteger(value.product_revision)||value.product_revision<1)fail('제작 상품 버전')
    const product=validatedCommerceProduct(value.product),variant_id=text(value.variant_id,100,'선택 옵션')
    if(!product.variants.some(v=>v.id===variant_id)||(!product.assets.some(a=>a.variant_ids.includes(variant_id))&&!product.source_videos?.some(v=>v.variant_ids.includes(variant_id))))fail('선택 옵션의 원본 사진')
    if(product.assets.filter(a=>a.variant_ids.includes(variant_id)).length>8)fail('선택 옵션의 원본 사진은 최대 8개입니다')
    if(!product.description&&!product.facts.length)fail('상품 특징의 근거')
    return{contract:COMMERCE_BRIEF_CONTRACT,connection_id:value.connection_id.toLowerCase(),product_id:value.product_id.toLowerCase(),product_revision:value.product_revision,variant_id,product}
}
// Only the selected variant and its photographs enter the production pipeline.
// Stock and prices remain catalog data, never automatic advertising claims.
export function commerceCreativeSource(brief:CommerceBrief){
    const product=brief.product,variant=product.variants.find(v=>v.id===brief.variant_id)!
    return{name:product.name,brand:product.brand,category:product.category,description:product.description,facts:product.facts.filter(f=>!f.field.startsWith('source_')&&!['offer_price','offer_currency','source_stock','source_options_status','source_checked_at','availability','purchase_cost','margin','commission'].includes(f.field)),
        variant:{id:variant.id,sku:variant.sku,options:variant.options},assets:product.assets.filter(a=>a.variant_ids.includes(variant.id)),...(product.source_videos?{source_videos:product.source_videos.filter(a=>a.variant_ids.includes(variant.id))}:{})}
}
