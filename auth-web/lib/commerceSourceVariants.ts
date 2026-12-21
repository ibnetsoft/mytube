import {loadBuffer,load} from 'cheerio'
import {createHash} from 'node:crypto'
import {publicProductUrl,ProductReadError} from './shoppingProductSource'
import type {CommerceVariant,CommerceSourceInventory} from './commerceCatalog'

type Photo={url:string;variant_ids:string[];role:string}
export type SourceVariantCatalog={adapter:string;complete:boolean;variants:CommerceVariant[];photos:Photo[];issues:string[]}
const rows=(v:any):any[]=>Array.isArray(v)?v:v==null?[]:[v]
const clean=(v:any,max=160)=>typeof v==='string'||typeof v==='number'?load(String(v)).text().replace(/\s+/g,' ').trim().slice(0,max):''
const id=(v:any)=>typeof v==='number'&&!Number.isSafeInteger(v)?'':clean(v,100)
const digest=(v:any)=>createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0,24)
const amount=(v:any)=>/^\d{1,12}(?:\.\d{1,6})?$/.test(String(v??''))?String(v):null
const quantity=(v:any)=>/^\d{1,8}$/.test(String(v??''))&&Number.isSafeInteger(Number(v))?Number(v):null
const money=(price:any,currency:any)=>({price:amount(price)&&/^[A-Z]{3}$/.test(currency||'')?amount(price):null,currency:amount(price)&&/^[A-Z]{3}$/.test(currency||'')?currency:null})
function photoUrl(v:any,url:string){const value=typeof v==='object'&&v?v.contentUrl||v.url:v;try{return typeof value==='string'?publicProductUrl(new URL(value,url).href).href:''}catch{return ''}}
const axis=(s:any)=>{const name=clean(s).replace(/^https?:\/\/schema.org\//,'');return /^(color|colour|색상)$/i.test(name)?'color':/^(size|사이즈|크기)$/i.test(name)?'size':name}
function state(value:any,stock:number|null):CommerceSourceInventory['availability']{return stock===0||value===false||/^(?:https?:\/\/schema.org\/)?(?:OutOfStock|SoldOut|Discontinued)$/i.test(String(value))?'out_of_stock':stock!==null&&stock>0||value===true||/^(?:https?:\/\/schema.org\/)?InStock$/i.test(String(value))?'in_stock':'unknown'}
function variant(key:string,sku:string,options:any[],price:any,currency:any,stock:any,availability:any,at:string,adapter:string):CommerceVariant{
    const q=quantity(stock),a=state(availability,q),source_stock=a==='out_of_stock'?0:q
    const identity=adapter.startsWith('aliexpress_')?'aliexpress_sku':adapter
    return{id:'source-'+digest([identity,key]),sku:sku||'AIR-'+digest([identity,key]).toUpperCase(),options,...money(price,currency),stock:source_stock,source_inventory:{source_id:key,adapter,stock:source_stock,availability:a,captured_at:at}}
}
export const sourceVariant=variant
function finish(c:SourceVariantCatalog):SourceVariantCatalog{
    if(c.variants.length>100)throw new ProductReadError('상품 옵션이 100개를 초과합니다. 옵션을 나누어 가져오세요.','variant_limit')
    const keys=c.variants.map(v=>v.options.map(o=>[o.name,o.value]));if(new Set(c.variants.map(v=>v.id)).size!==c.variants.length||new Set(c.variants.map(v=>v.sku)).size!==c.variants.length||new Set(keys.map(k=>JSON.stringify(k))).size!==c.variants.length)throw new ProductReadError('원본 SKU 또는 옵션 조합이 중복되어 확인이 필요합니다.','ambiguous_variants')
    const axes=c.variants[0]?.options.map(o=>o.name)||[];if(c.variants.some(v=>v.options.map(o=>o.name).join('|')!==axes.join('|')||v.options.some(o=>!o.name||!o.value)))throw new ProductReadError('원본 옵션별 항목과 조합을 확인하지 못했습니다.','incomplete_variants')
    const photos=new Map<string,Photo>();for(const p of c.photos){const old=photos.get(p.url);if(old){if(old.role==='variant'&&p.role!=='variant')continue;if(p.role==='variant'&&old.role!=='variant'){photos.set(p.url,{...p});continue}old.variant_ids=[...new Set([...old.variant_ids,...p.variant_ids])]}else photos.set(p.url,{...p})}c.photos=[...photos.values()]
    if(c.photos.length>32)throw new ProductReadError('옵션별 원본 사진이 32장을 초과합니다. 상품을 나누어 가져오세요.','photo_limit')
    if(!c.complete)c.issues.push('원본 옵션 전체 목록을 확인하지 못했습니다. 단일 옵션으로 자동 등록하지 않습니다.')
    const unknown=c.variants.filter(v=>v.source_inventory?.stock===null).length;if(unknown)c.issues.push(`옵션 ${unknown}개의 정확한 원본 재고 수량이 공개되지 않았습니다.`)
    return c
}
export const finishSourceCatalog=finish
// Parse only JSON literals from known product data containers. Never execute scripts.
function parse(s:string){return(JSON.parse as any)(s,(_k:string,v:any,c:any)=>typeof v==='number'&&Number.isInteger(v)&&!Number.isSafeInteger(v)&&c?.source?c.source:v)}
function literal(script:string,marker:RegExp){const m=marker.exec(script);if(!m)return null;let start=m.index+m[0].length;while(/\s/.test(script[start]||''))start++;if(script[start]!=='{')return null;let depth=0,quoted=false,escape=false;for(let i=start;i<script.length;i++){const ch=script[i];if(quoted){if(escape)escape=false;else if(ch==='\\')escape=true;else if(ch==='"')quoted=false}else if(ch==='"')quoted=true;else if(ch==='{')depth++;else if(ch==='}'&&!--depth){try{return parse(script.slice(start,i+1))}catch{return null}}}return null}

function aliCatalog(data:any,url:string,at:string):SourceVariantCatalog|null{
    const item=new URL(url).pathname.match(/^\/item\/(\d+)\.html$/)?.[1];if(!item)return null
    const d=data?.data||data?.result||data||{},sku=d.skuComponent||d.skuModule,images=d.imageComponent||d.imageModule||d,photos:Photo[]=[],variants:CommerceVariant[]=[],issues:string[]=[]
    const pageId=d.productInfoComponent?.id||d.productInfoComponent?.productId||d.titleModule?.productId;if(pageId&&id(pageId)!==item)throw new ProductReadError('요청 상품과 원본 SKU의 상품 번호가 다릅니다.','product_identity_mismatch')
    if(sku){
        const props=sku.productSKUPropertyList,list=sku.skuPriceList;if(!Array.isArray(props)||!Array.isArray(list))return null
        if(list.length>100)throw new ProductReadError('상품 옵션이 100개를 초과합니다.','variant_limit')
        const axes=props.map((p:any)=>({id:id(p.skuPropertyId),name:axis(p.skuPropertyName),values:rows(p.skuPropertyValues)}))
        if(axes.some((p:any)=>!p.id||!p.name)||new Set(axes.map((p:any)=>p.id)).size!==axes.length)throw new ProductReadError('원본 옵션 분류를 확인하지 못했습니다.','incomplete_variants')
        for(const s of list){
            const sourceId=id(s.skuId);if(!sourceId)throw new ProductReadError('원본 SKU 번호를 확인하지 못했습니다.','incomplete_variants')
            const pairs=String(s.skuAttr||'').split(';').filter(Boolean).map(p=>p.split(':').map(x=>x.split('#')[0])),options:any[]=[],urls:string[]=[]
            if(pairs.length!==axes.length||new Set(pairs.map(p=>p[0])).size!==pairs.length)throw new ProductReadError('원본 SKU의 옵션축 목록이 완전하지 않습니다.','incomplete_variants')
            for(const p of axes){const pair=pairs.find(x=>x[0]===p.id),v=pair&&p.values.find((x:any)=>id(x.propertyValueId)===pair[1]);if(!v)throw new ProductReadError('원본 SKU와 옵션값 연결이 불완전합니다.','incomplete_variants');options.push({name:p.name,value:clean(v.propertyValueDisplayName||v.propertyValueName)});const u=photoUrl(v.skuPropertyImagePath,url);if(u)urls.push(u)}
            const val=s.skuVal||{},price=val.skuAmount,cur=price?.currency,stock=val.availQuantity,v=variant(item+':'+sourceId,'AE-'+sourceId,options,price?.value,cur,stock,val.availability,at,'aliexpress_public_json')
            variants.push(v);for(const u of urls)photos.push({url:u,variant_ids:[v.id],role:'variant'})
        }
    }
    const all=variants.map(v=>v.id);for(const value of rows(images.imagePathList)){const u=photoUrl(value,url);if(u)photos.push({url:u,variant_ids:all,role:'product_overview'})}
    if(!variants.length&&!photos.length)return null
    return finish({adapter:'aliexpress_public_json',complete:variants.length>0,variants,photos,issues})
}

function jsonldCatalog(product:any,url:string,at:string):SourceVariantCatalog|null{
    const group=rows(product['@type']).some(t=>String(t).endsWith('ProductGroup')),children=rows(product.hasVariant),declared=rows(product.variesBy).map(axis)
    if(!group&&!children.length){const selected=['color','size'].filter(k=>product[k]!=null),wrapped={...product,'@type':'ProductGroup',variesBy:selected,hasVariant:[{...product,url:product.url||url}]},c=jsonldCatalog(wrapped,url,at);if(c&&selected.length){c.complete=false;c.issues.push('선택된 옵션만 공개된 페이지입니다. 전체 SKU 목록 확인이 필요합니다.')}return c}
    const variants:CommerceVariant[]=[],photos:Photo[]=[],issues:string[]=[];let complete=children.length>0
    for(const child of children){
        const p=child?.itemOffered||child;if(!p||typeof p!=='object'){complete=false;continue}
        const offers=rows(p.offers);if(offers.length!==1){complete=false;continue}const offer=offers[0],sourceId=id(p.sku||p.productID||p['@id']||p.url);if(!sourceId){complete=false;continue}
        const names=declared.length?declared:['color','size'].filter(k=>p[k]!=null),options=names.map(k=>({name:k,value:clean(p[k]??rows(p.additionalProperty).find(x=>axis(x?.name)===k)?.value)}))
        if(options.some(o=>!o.value)){complete=false;continue}
        const inventory=offer.inventoryLevel,stock=inventory&&typeof inventory==='object'?inventory.value:inventory,v=variant(sourceId,id(p.sku),options,offer.price,offer.priceCurrency,stock,offer.availability,at,'jsonld_product_group');variants.push(v)
        for(const value of rows(p.image)){const u=photoUrl(value,url);if(u)photos.push({url:u,variant_ids:[v.id],role:'variant'})}
    }
    for(const value of rows(product.image)){const u=photoUrl(value,url);if(u)photos.push({url:u,variant_ids:variants.map(v=>v.id),role:'product_overview'})}
    return finish({adapter:'jsonld_product_group',complete,variants,photos,issues})
}

export function shopifyCatalog(p:any,url:string,at:string):SourceVariantCatalog|null{
    if(!p?.id||!p.title||!Array.isArray(p.variants)||!Array.isArray(p.options))return null
    const names=p.options.map((v:any)=>axis(typeof v==='object'?v.name:v)),variants:CommerceVariant[]=[],photos:Photo[]=[]
    for(const s of p.variants){const key=id(s.id);if(!key)throw new ProductReadError('원본 SKU 번호를 확인하지 못했습니다.','incomplete_variants');const values=Array.isArray(s.options)?s.options:names.map((_:any,i:number)=>s['option'+(i+1)]),options=names.map((name:string,i:number)=>({name,value:clean(values[i])})).filter((o:any)=>!(names.length===1&&o.name==='Title'&&o.value==='Default Title'))
        // Shopify embedded prices use minor units, but page JSON may omit currency.
        // Do not assume KRW or infer inventory from `available: true`.
        const currency=/^[A-Z]{3}$/.test(p.currency||'')?p.currency:null,price=typeof s.price==='number'&&Number.isSafeInteger(s.price)?String(s.price/100):null,v=variant(String(p.id)+':'+key,id(s.sku),options,price,currency,s.inventory_quantity,s.available,at,'shopify_embedded_product')
        variants.push(v);const u=photoUrl(s.featured_image?.src||s.featured_image,url);if(u)photos.push({url:u,variant_ids:[v.id],role:'variant'})
    }
    for(const value of rows(p.images)){const u=photoUrl(value,url);if(u)photos.push({url:u,variant_ids:variants.map(v=>v.id),role:'product_overview'})}
    return finish({adapter:'shopify_embedded_product',complete:p.variants.length>0,variants,photos,issues:[]})
}

export function extractCommerceVariants(raw:Buffer,url:string,at:string):SourceVariantCatalog|null{
    const $=loadBuffer(raw),scripts=$('script').slice(0,64).toArray(),ali=/(^|\.)aliexpress\.com$/i.test(new URL(url).hostname),groups:any[]=[];let aliGallery:SourceVariantCatalog|null=null
    for(const el of scripts){const text=$(el).text();if(text.length>2500000)continue
        if(ali){for(const marker of [/\b(?:window\.)?runParams\s*=\s*/,/\bwindow\._d_c_\.DCData\s*=\s*/]){const d=literal(text,marker);if(d){const c=aliCatalog(d,url,at);if(c?.variants.length)return c;if(c)aliGallery=c}}}
        if($(el).attr('type')==='application/ld+json'){try{const walk=(v:any,depth=0)=>{if(depth>8||!v)return;if(Array.isArray(v)){v.slice(0,100).forEach(x=>walk(x,depth+1));return}if(typeof v!=='object')return;if(rows(v['@type']).some(t=>['Product','ProductGroup'].includes(String(t).split('/').pop()!))||v.hasVariant)groups.push(v);else for(const k of ['@graph','mainEntity'])walk(v[k],depth+1)};walk(parse(text))}catch{/* Invalid JSON is not executed. */}}
        if($(el).attr('type')==='application/json'&&/product/i.test(($(el).attr('id')||'')+' '+Object.keys(el.attribs).join(' '))){try{const c=shopifyCatalog(parse(text),url,at);if(c)return c}catch(e){if(e instanceof ProductReadError)throw e}}
    }
    if(groups.length>1){const matching=groups.filter(p=>{try{return new URL(p.url,url).pathname===new URL(url).pathname}catch{return false}});if(matching.length!==1)throw new ProductReadError('여러 상품의 옵션이 섞인 페이지입니다. 단일 상품 URL을 입력하세요.','ambiguous_variants');return jsonldCatalog(matching[0],url,at)}
    if(groups.length===1&&!(ali&&!groups[0].hasVariant))return jsonldCatalog(groups[0],url,at)
    return aliGallery||(ali?finish({adapter:'aliexpress_public_json',complete:false,variants:[],photos:[],issues:[]}):null)
}
