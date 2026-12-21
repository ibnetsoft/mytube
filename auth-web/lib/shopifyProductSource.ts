import {load} from 'cheerio'
import {fetchPublicProduct,ProductReadError,publicProductUrl} from './shoppingProductSource'
import {shopifyCatalog} from './commerceSourceVariants'
import {productVideoCandidates} from './shoppingSourceVideo'
/** Anonymous, documented Ajax Product API. No admin token, cookies or cart write. */
export async function shopifyProductSource(url:string,read:typeof fetchPublicProduct=fetchPublicProduct){
    const u=publicProductUrl(url),m=u.pathname.match(/^(.*\/products\/)([^/]+)\/?$/);if(!m||m[2].endsWith('.js'))return null
    const api=new URL(u.href);api.pathname=m[1]+m[2]+'.js';api.search=''
    let f;try{f=await read(api.href,'json')}catch{return null}
    let p:any;try{p=JSON.parse(f.raw.toString('utf8'))}catch{return null}
    if(!p?.id||p.handle!==m[2]||typeof p.title!=='string'||!Array.isArray(p.variants)||!Array.isArray(p.options)||!Array.isArray(p.images))return null
    const catalog=shopifyCatalog(p,url,f.source.fetched_at);if(!catalog?.variants.length)throw new ProductReadError('공개 상품 API의 SKU 목록을 확인하지 못했습니다.','shopify_skus_missing')
    const clean=(v:any)=>typeof v==='string'?load(v).text().replace(/\s+/g,' ').trim():''
    const facts=[{id:'name',field:'name',value:clean(p.title).slice(0,300),source:api.href},{id:'brand',field:'brand',value:clean(p.vendor).slice(0,160),source:api.href},{id:'description',field:'description',value:clean(p.description).slice(0,2400),source:api.href},{id:'category',field:'category',value:clean(p.type).slice(0,200),source:api.href}].filter(f=>f.value)
    const media=Array.isArray(p.media)?p.media.filter((v:any)=>v.media_type==='video'):[],videos=media.flatMap((v:any)=>{const sources=(v.sources||[]).filter((s:any)=>s.format==='mp4').sort((a:any,b:any)=>Math.abs((a.height||720)-720)-Math.abs((b.height||720)-720));return sources.length?[{url:sources[0].url,source:'shopify_public_api:product_media'}]:[]})
    for(const v of (p.media||[]).filter((m:any)=>m.media_type==='external_video')){
        if(v.host==='youtube'&&/^[A-Za-z0-9_-]{5,40}$/.test(v.external_id||''))videos.push({url:'https://www.youtube.com/watch?v='+v.external_id,source:'shopify_public_api:external_video'})
        if(v.host==='vimeo'&&/^\d{5,20}$/.test(v.external_id||''))videos.push({url:'https://vimeo.com/'+v.external_id,source:'shopify_public_api:external_video'})
    }
    return{source:{...f.source,requested_url:url,final_url:url,acquisition:'shopify_public_product_api',content_type:'application/json'},product:{name:clean(p.title).slice(0,300),evidence:facts,images:catalog.photos.map(p=>p.url),video_candidates:productVideoCandidates(videos,url),unknown_fields:[]},variant_catalog:catalog}
}
