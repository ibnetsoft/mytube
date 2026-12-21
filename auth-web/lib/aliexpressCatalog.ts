import {load} from 'cheerio'
import {createHash} from 'node:crypto'
import {ProductReadError,publicProductUrl} from './shoppingProductSource'
import {sourceVariant,finishSourceCatalog,type SourceVariantCatalog} from './commerceSourceVariants'
import {productVideoCandidates} from './shoppingSourceVideo'
import {aliexpressItemId} from './aliexpressApi'

const list=(v:any,k:string)=>Array.isArray(v)?v:Array.isArray(v?.[k])?v[k]:v?.[k]?[v[k]]:[]
const text=(v:any,max=2400)=>typeof v==='string'||typeof v==='number'?load(String(v)).text().replace(/\s+/g,' ').trim().slice(0,max):''
const identifier=(v:any)=>typeof v==='number'&&!Number.isSafeInteger(v)?'':text(v,160)
const axis=(v:any)=>/^(?:color|colour|색상)$/i.test(v)?'color':/^(?:size|사이즈|크기)$/i.test(v)?'size':text(v,80)
const image=(v:any,url:string)=>{try{return typeof v==='string'&&v.trim()&&v.trim()!=='0'?publicProductUrl(new URL(v.trim(),url).href).href:''}catch{return ''}}
export function aliexpressCatalog(response:any,url:string,options:{country:string;currency:string;language:string},at=new Date().toISOString()){
    const item=aliexpressItemId(url),envelope=response?.aliexpress_ds_product_get_response||response,result=envelope?.result
    if(!item||!result||[envelope.rsp_code,envelope.resp_result?.resp_code,result.rsp_code].some(code=>code!=null&&String(code)!=='200')||result.success===false)throw new ProductReadError('AliExpress 상품 조회 권한·배송 국가·응답 결과를 확인하세요.','aliexpress_product_unavailable')
    const base=result.ae_item_base_info_dto;if(!base||identifier(base.product_id)!==item)throw new ProductReadError('AliExpress 요청 상품과 API 응답 상품 번호가 다릅니다.','aliexpress_product_mismatch')
    const skus=list(result.ae_item_sku_info_dtos,'ae_item_sku_info_d_t_o');if(!skus.length)throw new ProductReadError('AliExpress API가 전체 SKU를 반환하지 않았습니다. 앱의 Dropshipping 상품 권한을 확인하세요.','aliexpress_skus_missing')
    if(skus.length>100)throw new ProductReadError('원본 옵션이 100개를 초과합니다. 상품을 나누어 가져오세요.','aliexpress_variant_limit')
    const catalog:SourceVariantCatalog={adapter:'aliexpress_official_api',complete:true,variants:[],photos:[],issues:[]},name=text(base.subject,300);if(!name)throw new ProductReadError('AliExpress 상품명이 없습니다.','aliexpress_response_invalid')
    let axes:string[]=[]
    for(const s of skus){
        const sourceId=identifier(s.sku_id||s.id);if(!sourceId)throw new ProductReadError('AliExpress 원본 SKU ID가 없습니다.','aliexpress_skus_missing')
        const props=list(s.ae_sku_property_dtos,'ae_sku_property_d_t_o'),values=props.map(p=>({key:identifier(p.sku_property_id),name:axis(p.sku_property_name),value:text(p.property_value_definition_name&&p.property_value_definition_name!=='0'?p.property_value_definition_name:p.sku_property_value,160),image:image(p.sku_image,url)}))
        if(values.some(p=>!p.key||!p.name||!p.value)||new Set(values.map(p=>p.key)).size!==values.length)throw new ProductReadError('AliExpress SKU의 옵션명·값 연결이 불완전합니다.','aliexpress_skus_missing')
        if(!axes.length&&catalog.variants.length===0)axes=values.map(p=>p.key)
        if(values.length!==axes.length||values.some(p=>!axes.includes(p.key)))throw new ProductReadError('AliExpress SKU별 옵션축이 다릅니다.','aliexpress_skus_missing')
        values.sort((a,b)=>axes.indexOf(a.key)-axes.indexOf(b.key))
        const v=sourceVariant(item+':'+sourceId,/^\d+$/.test(sourceId)?'AE-'+sourceId:'AE-'+createHash('sha256').update(item+':'+sourceId).digest('hex').slice(0,24).toUpperCase(),values.map(p=>({name:p.name,value:p.value})),s.sku_price,s.currency_code||base.currency_code,s.sku_available_stock,s.sku_stock,at,'aliexpress_official_api')
        catalog.variants.push(v);for(const p of values)if(p.image)catalog.photos.push({url:p.image,variant_ids:[v.id],role:'variant'})
    }
    const all=catalog.variants.map(v=>v.id),images=String(result.ae_multimedia_info_dto?.image_urls||'').split(';')
    if(typeof base.detail==='string'&&base.detail.length>2000000)throw new ProductReadError('AliExpress 상세 자료가 수집 용량을 초과합니다. 상품을 나누어 확인하세요.','aliexpress_detail_limit')
    const $=load(typeof base.detail==='string'?base.detail:'');$('script,style,iframe').remove();$('img').each((_,el)=>{const src=$(el).attr('src')||$(el).attr('data-src');if(src)images.push(src)})
    for(const value of images){const u=image(value,url);if(u)catalog.photos.push({url:u,variant_ids:all,role:'product_overview'})}
    const finished=finishSourceCatalog(catalog),facts:any[]=[{id:'name',field:'name',value:name,source:'aliexpress_official_api:subject'},{id:'description',field:'description',value:text($.text(),2400),source:'aliexpress_official_api:detail'}].filter(f=>f.value)
    for(const p of list(result.ae_item_properties,'ae_item_property').slice(0,20)){const n=text(p.attr_name,100),v=text(p.attr_value,1000);if(n&&v)facts.push({id:'property-'+facts.length,field:/^(?:brand|브랜드)$/i.test(n)?'brand':/^(?:material|소재)$/i.test(n)?'material':'specification',value:/^(?:brand|브랜드|material|소재)$/i.test(n)?v:n+': '+v,source:'aliexpress_official_api:item_properties'})}
    return{source:{requested_url:url,final_url:url,fetched_at:at,content_type:'application/json',acquisition:'aliexpress_official_api',sha256:createHash('sha256').update(JSON.stringify(result)).digest('hex'),country:options.country,currency:options.currency,language:options.language},product:{name,evidence:facts,video_candidates:productVideoCandidates(list(result.ae_multimedia_info_dto?.ae_video_dtos,'ae_video_d_t_o'),url),images:finished.photos.map(p=>p.url),unknown_fields:[]},variant_catalog:finished}
}
