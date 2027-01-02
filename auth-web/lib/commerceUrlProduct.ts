import { domeNumber,domeUrl,domeCatalog,DOME } from './domemeProduct'
import { queryDome,decodeDome,DomeFailure,type DomeSource } from './domemeClient'
import sharp from 'sharp'
import {createHash} from 'node:crypto'
import {publicProductUrl,extractShoppingProduct,fetchPublicProduct,ProductReadError} from './shoppingProductSource'
import {domesticHash} from './domesticMarketStore'
import {validatedCommerceProduct,type CommerceProduct} from './commerceCatalog'
import {classifyCommerceProduct} from './commerceCategoryClassifier'
import {uploadGcsBuffer,createGcsSignedReadUrl} from './gcsStorage'
import {extractCommerceVariants,type SourceVariantCatalog} from './commerceSourceVariants'
import {AliexpressConnection} from './aliexpressConnection'
import {AliexpressError,ALIEXPRESS_READER} from './aliexpressApi'
import {shopifyProductSource} from './shopifyProductSource'
import {pageProductVideos,sourceVideoInfo} from './shoppingSourceVideo'
import {Ali1688Connection} from './ali1688Connection'
import {Ali1688Error,ali1688ItemId,is1688Url} from './ali1688Api'

export async function commerceSourceRevision(owner:string,url:string){if(domeNumber(url))return DOME;return is1688Url(url)?new Ali1688Connection().revision(owner,url):new AliexpressConnection().revision(owner,url)}

export function canonicalCommerceUrl(value:string){const u=publicProductUrl(value);const no=domeNumber(u.href);if(no)return domeUrl(no);if(is1688Url(u.href)){const item=ali1688ItemId(u.href);if(!item)throw new ProductReadError('1688 상세 상품 URL(detail.1688.com/offer/상품번호.html)을 입력하세요.','ali1688_url_invalid');return 'https://detail.1688.com/offer/'+item+'.html'}const ali=/(^|\.)aliexpress\.com$/i.test(u.hostname);for(const k of [...u.searchParams.keys()])if(/^(utm_|fbclid$|gclid$|ref$|ref_$)/i.test(k)||ali&&/^(spm|algo_pvid|algo_exp_id|pdp_ext_f|pdp_npi|curPageLogUid|utparam-url|aff_.*|aff_platform|sk|scm|scm_id|scm-url|gatewayAdapt|traffic_source)$/i.test(k))u.searchParams.delete(k);u.searchParams.sort();return u.href}
export function catalogFromUrl(source:any,photos:any[],inputUrl:string,sourceVideos:any[]=[],videoStatus?:string){
    const p=source.product,facts=p.evidence||[],get=(f:string)=>{const v=[...new Set(facts.filter((r:any)=>r.field===f).map((r:any)=>r.value))];return v.length===1?String(v[0]):''},url=canonicalCommerceUrl(source.source.final_url||inputUrl),selected=p.selected_options||{},options=[{name:'color',value:selected.color_name||selected.color||get('color')},{name:'size',value:selected.size_name||selected.size||get('size')}].filter(v=>typeof v.value==='string'&&v.value)
    const sourceUrl=new URL(url),aliItem=/(^|\.)aliexpress\.com$/i.test(sourceUrl.hostname)&&sourceUrl.pathname.match(/^\/item\/(\d+)\.html$/)?.[1]
    const identity=domesticHash(aliItem?['aliexpress',aliItem]:ali1688ItemId(url)?['1688',ali1688ItemId(url)]:get('sku')?[sourceUrl.host,get('sku'),options]:url),id='source-'+identity.slice(0,24),variant='source-option',price=get('offer_price'),currency=get('offer_currency')
    const catalog:SourceVariantCatalog|undefined=source.variant_catalog,variants=catalog?.variants.length?catalog.variants:[{id:variant,sku:'AIR-'+identity.slice(0,18).toUpperCase(),options,price:price||null,currency:price?currency:null,stock:/^\d+$/.test(get('source_stock'))?Number(get('source_stock')):null}],all=variants.map(v=>v.id)
    const product=validatedCommerceProduct({contract:'commerce_product/v1',external_id:source.source.acquisition===DOME?'domeme-'+domeNumber(url):id,name:p.name,brand:get('brand'),category:get('category'),description:get('description'),facts:[...facts.slice(0,is1688Url(url)?43:catalog?44:46),...(is1688Url(url)?[{id:'source-snapshot',field:'source_snapshot_sha',value:source.source.sha256,source:'ali1688_official_api'}]:[]),{id:'source-url',field:'reference_url',value:url.slice(0,2400),source:'url_import'},...(videoStatus?[{id:'source-video-status',field:'source_video_status',value:videoStatus,source:'url_import'}]:[]),...(catalog?[{id:'source-options',field:'source_options_status',value:catalog.complete?'complete':'incomplete',source:catalog.adapter},{id:'source-checked',field:'source_checked_at',value:source.source.fetched_at,source:catalog.adapter}]:[])],variants,...(videoStatus?{source_videos:sourceVideos}:{}),assets:photos.map((a,i)=>{const mapping=catalog?.photos.find((p:any)=>p.url===a.original_url);const{id,sha256,mime_type,url}=a;return{id,sha256,mime_type,url,variant_ids:mapping?.variant_ids.length?mapping.variant_ids:all,role:mapping?.role||(i?'detail':'product_overview')}})})
    return{product,classification:classifyCommerceProduct(product),source_url:url,source_receipt:{...source.source,...(catalog?{variant_catalog:{adapter:catalog.adapter,complete:catalog.complete,variant_count:catalog.variants.length,exact_stock_count:catalog.variants.filter(v=>v.source_inventory?.stock!==null).length,unknown_stock_count:catalog.variants.filter(v=>v.source_inventory?.stock===null).length}}:{})}}
}
export async function importCommerceUrl(url:string,connectionId:string,context?:{owner:string;publicReader?:typeof fetchPublicProduct;domeme?:DomeSource;safety?:number}){
    url=canonicalCommerceUrl(url)
    const read=context?.publicReader||fetchPublicProduct
    let official:any=null
    const no=domeNumber(url)
    if(no){
        if(!context?.owner)throw new ProductReadError('도매매 상품은 로그인 후 수집하세요.','domeme_login')
        try{
            let source=context.domeme
            if(!source){
                const r=await queryDome({size:1,query:{terms:{no:[Number(no)]}}})
                if(r.list.length!==1)throw Error()
                source=decodeDome(r.list[0])
            }
            if(source.no!==no)throw Error()
            official=domeCatalog(source,context.safety)
        }catch(e){throw new ProductReadError(e instanceof DomeFailure?e.reason:'도매매 상품번호, 판매 상태와 옵션을 확인하세요.','domeme_unavailable')}
    }
    if(is1688Url(url)){if(!context?.owner)throw new ProductReadError('1688 상품은 로그인한 공급처 연결이 필요합니다.','ali1688_authorization_required');try{official=await new Ali1688Connection().product(context.owner,url)}catch(e){if(e instanceof Ali1688Error||e instanceof ProductReadError)throw new ProductReadError(e.message,e.code.startsWith('ali1688_')?e.code:'ali1688_'+e.code);throw e}}
    if(!official&&context?.owner)try{official=await new AliexpressConnection().product(context.owner,url)}catch(e){if(e instanceof AliexpressError)throw new ProductReadError(e.message,e.code);if(e instanceof ProductReadError)throw new ProductReadError(e.message,e.code.startsWith('aliexpress_')?e.code:'aliexpress_'+e.code);throw e}
    if(!official)official=await shopifyProductSource(url,read)
    const page=official?null:await read(url),catalog=official?.variant_catalog||(page?extractCommerceVariants(page.raw,page.source.final_url,page.source.fetched_at):null),source:any=official||{source:page!.source,product:extractShoppingProduct(page!.raw,page!.source.final_url,'',page!.source.content_type,true),...(catalog?{variant_catalog:catalog}:{})}
    const photos:{id:string;sha256:string;mime_type:string;url:string;original_url:string}[]=[];const issues:string[]=[...(catalog?.issues||[])],images=[...new Set([...(catalog?.photos.map((p:any)=>p.url)||[]),...source.product.images])]
    if(images.length>32)throw new ProductReadError('상품 사진이 32장을 초과합니다. 상품을 나누어 가져오세요.',is1688Url(url)?'ali1688_photo_limit':'photo_limit')
    const deadline=Date.now()+120000
    for(const image of images){if(Date.now()>deadline){issues.push('상품 사진 수집 시간이 초과되어 일부 사진 확인이 필요합니다.');break}try{
        const f=await read(String(image),'image'),type=f.source.content_type.split(';')[0],p=sharp(f.raw,{limitInputPixels:32000000}),m=await p.metadata()
        if(!m.width||!m.height||Math.min(m.width,m.height)<256||m.pages&&m.pages>1||!['jpeg','png','webp'].includes(m.format||''))throw Error()
        await p.stats();const mime=m.format==='jpeg'?'image/jpeg':'image/'+m.format;if(mime!==type)throw Error();const sha=createHash('sha256').update(f.raw).digest('hex'),path=`commerce-sources/${connectionId}/${sha}.${m.format==='jpeg'?'jpg':m.format}`
        const same=photos.find(p=>p.sha256===sha);if(same){const a=catalog?.photos.find((p:any)=>p.url===same.original_url),b=catalog?.photos.find((p:any)=>p.url===String(image));if(a&&b){if(b.role==='variant'&&a.role!=='variant'){a.variant_ids=b.variant_ids;a.role=b.role}else if(a.role===b.role)a.variant_ids=[...new Set([...a.variant_ids,...b.variant_ids])]}continue}await uploadGcsBuffer({objectPath:path,buffer:f.raw,contentType:mime});photos.push({id:'upload-'+sha,sha256:sha,mime_type:mime,url:await createGcsSignedReadUrl({objectPath:path,expiresInMinutes:7*24*60}),original_url:String(image)})
    }catch{issues.push('상품 사진 한 장의 실제 파일을 확인하지 못했습니다.')}}

    const candidates=official?official.product.video_candidates:pageProductVideos(page!.raw,page!.source.final_url),sourceVideos:any[]=[],videoIssues:string[]=[]
    for(const candidate of (candidates||[]).slice(0,4))try{
        const f=await read(candidate.url,'video'),info=sourceVideoInfo(f.raw),sha=createHash('sha256').update(f.raw).digest('hex')
        if(sourceVideos.some(v=>v.sha256===sha))continue
        const path=`commerce-sources/${connectionId}/${sha}.mp4`;await uploadGcsBuffer({objectPath:path,buffer:f.raw,contentType:'video/mp4'})
        sourceVideos.push({id:'source-video-'+sha.slice(0,24),sha256:sha,mime_type:'video/mp4',url:await createGcsSignedReadUrl({objectPath:path,expiresInMinutes:7*24*60}),source_url:candidate.url,variant_ids:catalog?.variants.length?catalog.variants.map((v:any)=>v.id):['source-option'],...info})
    }catch(e){videoIssues.push(e instanceof ProductReadError?e.code:'source_video_unavailable')}
    if(!no&&!photos.length&&!sourceVideos.length)throw new ProductReadError('원본 상품 사진을 확보하지 못했습니다. 로그인·차단 또는 사진 URL을 확인하세요.',is1688Url(url)?'ali1688_photos_unavailable':'photos_unavailable')
    const videoStatus=sourceVideos.length?'ready':candidates?.length?'unusable':'not_found'
    if(candidates?.length>4)videoIssues.push('source_video_candidate_limit')
    const result=catalogFromUrl(source,photos,url,sourceVideos,videoStatus);for(const v of result.product.variants)if(!result.product.assets.some(a=>a.variant_ids.includes(v.id)))issues.push(v.sku+': 해당 옵션의 실제 원본 사진 확인 필요')
    return{...result,source_receipt:{...result.source_receipt,reader_contract:ALIEXPRESS_READER,video_detection:{state:videoStatus,candidate_count:candidates?.length||0,usable_count:sourceVideos.length,issues:videoIssues}},issues:[...new Set(issues)]}
}
