import sharp from 'sharp'
import {createHash} from 'node:crypto'
import {publicProductUrl,extractShoppingProduct,fetchPublicProduct,ProductReadError} from './shoppingProductSource'
import {domesticHash} from './domesticMarketStore'
import {validatedCommerceProduct,type CommerceProduct} from './commerceCatalog'
import {classifyCommerceProduct} from './commerceCategoryClassifier'
import {uploadGcsBuffer,createGcsSignedReadUrl} from './gcsStorage'

export function canonicalCommerceUrl(value:string){const u=publicProductUrl(value),ali=/(^|\.)aliexpress\.com$/i.test(u.hostname);for(const k of [...u.searchParams.keys()])if(/^(utm_|fbclid$|gclid$|ref$|ref_$)/i.test(k)||ali&&/^(spm|algo_pvid|algo_exp_id|pdp_ext_f|pdp_npi|curPageLogUid|utparam-url|aff_.*|aff_platform|sk|scm|scm_id|scm-url|gatewayAdapt|traffic_source)$/i.test(k))u.searchParams.delete(k);u.searchParams.sort();return u.href}
export function catalogFromUrl(source:any,photos:any[],inputUrl:string){
    const p=source.product,facts=p.evidence||[],get=(f:string)=>{const v=[...new Set(facts.filter((r:any)=>r.field===f).map((r:any)=>r.value))];return v.length===1?String(v[0]):''},url=canonicalCommerceUrl(source.source.final_url||inputUrl),selected=p.selected_options||{},options=[{name:'color',value:selected.color_name||selected.color||get('color')},{name:'size',value:selected.size_name||selected.size||get('size')}].filter(v=>typeof v.value==='string'&&v.value)
    const sourceUrl=new URL(url),aliItem=/(^|\.)aliexpress\.com$/i.test(sourceUrl.hostname)&&sourceUrl.pathname.match(/^\/item\/(\d+)\.html$/)?.[1]
    const identity=domesticHash(aliItem?['aliexpress',aliItem]:get('sku')?[sourceUrl.host,get('sku'),options]:url),id='source-'+identity.slice(0,24),variant='source-option',price=get('offer_price'),currency=get('offer_currency')
    const product=validatedCommerceProduct({contract:'commerce_product/v1',external_id:id,name:p.name,brand:get('brand'),category:get('category'),description:get('description'),facts:[...facts.slice(0,47),{id:'source-url',field:'reference_url',value:url.slice(0,2400),source:'url_import'}],variants:[{id:variant,sku:'AIR-'+identity.slice(0,18).toUpperCase(),options,price:price||null,currency:price?currency:null,stock:/^\d+$/.test(get('source_stock'))?Number(get('source_stock')):null}],assets:photos.map((a,i)=>({...a,variant_ids:[variant],role:i?'detail':'hero'}))})
    return{product,classification:classifyCommerceProduct(product),source_url:url,source_receipt:source.source}
}
export async function importCommerceUrl(url:string,connectionId:string){
    const page=await fetchPublicProduct(canonicalCommerceUrl(url)),source={source:page.source,product:extractShoppingProduct(page.raw,page.source.final_url,'',page.source.content_type,true)}
    const photos:{id:string;sha256:string;mime_type:string;url:string}[]=[];const issues:string[]=[]
    for(const image of source.product.images.slice(0,4)){try{
        const f=await fetchPublicProduct(String(image),'image'),type=f.source.content_type.split(';')[0],p=sharp(f.raw,{limitInputPixels:32000000}),m=await p.metadata()
        if(!m.width||!m.height||Math.min(m.width,m.height)<256||m.pages&&m.pages>1||!['jpeg','png','webp'].includes(m.format||''))throw Error()
        await p.stats();const mime=m.format==='jpeg'?'image/jpeg':'image/'+m.format;if(mime!==type)throw Error();const sha=createHash('sha256').update(f.raw).digest('hex'),path=`commerce-sources/${connectionId}/${sha}.${m.format==='jpeg'?'jpg':m.format}`
        if(photos.some(p=>p.sha256===sha))continue;await uploadGcsBuffer({objectPath:path,buffer:f.raw,contentType:mime});photos.push({id:'upload-'+sha,sha256:sha,mime_type:mime,url:await createGcsSignedReadUrl({objectPath:path,expiresInMinutes:7*24*60})})
    }catch{issues.push('상품 사진 한 장의 실제 파일을 확인하지 못했습니다.')}}
    if(!photos.length)throw new ProductReadError('원본 상품 사진을 확보하지 못했습니다. 로그인·차단 또는 사진 URL을 확인하세요.','photos_unavailable')
    return{...catalogFromUrl(source,photos,url),issues}
}
