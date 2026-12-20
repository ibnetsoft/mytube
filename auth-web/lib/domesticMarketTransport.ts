import {createHmac} from 'node:crypto'
import {domesticSquarePhoto,publishDomesticPhoto} from './domesticMarketImages'
import {domesticPayload} from './domesticMarketPayloads'
import type {CommerceProduct} from './commerceCatalog'
import type {DomesticListing,DomesticMarket} from './domesticMarketCatalog'

export class DomesticTransportError extends Error{constructor(readonly code:string,readonly uncertain=false){super('마켓 API '+code);this.name='DomesticTransportError'}}
export function coupangAuthorization(method:string,path:string,credentials:Record<string,string>,date=new Date()){
    const [pathname,query='']=path.split('?'),stamp=date.toISOString().slice(2,19).replace(/[-:]/g,'')+'Z',signature=createHmac('sha256',credentials.secret_key).update(stamp+method+pathname+query).digest('hex')
    return`CEA algorithm=HmacSHA256, access-key=${credentials.access_key}, signed-date=${stamp}, signature=${signature}`
}
export class DomesticMarketTransport{
    constructor(private readonly request:typeof fetch=fetch){}
    private async response(url:string,init:RequestInit,creating=false,maxBytes=2*1024*1024):Promise<any>{
        let r:Response;try{r=await this.request(url,{...init,redirect:'error',signal:AbortSignal.timeout(20000),cache:'no-store'})}catch{throw new DomesticTransportError('connection_or_timeout',creating)}
        if(!r.ok)throw new DomesticTransportError('http_'+r.status,creating&&r.status>=500)
        const reader=r.body?.getReader();if(!reader)throw new DomesticTransportError('empty_response',creating);let size=0;const chunks:Uint8Array[]=[]
        try{while(true){const next=await reader.read();if(next.done)break;size+=next.value.length;if(size>maxBytes){await reader.cancel();throw Error()};chunks.push(next.value)}return JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{throw new DomesticTransportError('invalid_response',creating)}
    }
    async naverToken(credentials:Record<string,string>){
        // Naver's documented bcrypt signature. No handwritten cryptography.
        const bcrypt=await import('bcryptjs'),timestamp=Date.now(),signed=await bcrypt.hash(credentials.client_id+'_'+timestamp,credentials.client_secret)
        const body=new URLSearchParams({client_id:credentials.client_id,timestamp:String(timestamp),client_secret_sign:Buffer.from(signed).toString('base64'),grant_type:'client_credentials',type:'SELF'})
        const r=await this.response('https://api.commerce.naver.com/external/v1/oauth2/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body})
        if(typeof r.access_token!=='string')throw new DomesticTransportError('authentication_failed');return r.access_token as string
    }
    private async coupang(path:string,credentials:Record<string,string>,method='GET',body?:any,creating=method==='POST'){return this.response('https://api-gateway.coupang.com'+path,{method,headers:{Authorization:coupangAuthorization(method,path,credentials),'Content-Type':'application/json;charset=UTF-8'},...(body?{body:JSON.stringify(body)}:{})},creating)}
    async naverCategories(credentials:Record<string,string>){
        const token=await this.naverToken(credentials),rows=await this.response('https://api.commerce.naver.com/external/v1/categories?last=true',{headers:{Authorization:'Bearer '+token}},false,8*1024*1024)
        if(!Array.isArray(rows)||rows.length>30000||rows.some(c=>typeof c.id!=='string'||!/^\d{1,20}$/.test(c.id)||typeof c.name!=='string'||typeof c.last!=='boolean'))throw new DomesticTransportError('category_list_invalid')
        return rows.filter(c=>c.last===true).map(c=>({id:c.id,name:c.name,wholeCategoryName:String(c.wholeCategoryName||c.name).slice(0,500),last:true}))
    }
    async predictCoupangCategory(credentials:Record<string,string>,product:CommerceProduct){
        const r=await this.coupang('/v2/providers/openapi/apis/api/v1/categorization/predict',credentials,'POST',{productName:product.name,productDescription:product.description.slice(0,6000),brand:product.brand,sellerSkuCode:product.external_id,attributes:Object.fromEntries(product.facts.slice(0,32).map(f=>[f.field,f.value.slice(0,500)]))},false)
        if(r.code!==200||!r.data||r.data.autoCategorizationPredictionResultType!=='SUCCESS')return null
        const id=String(r.data.predictedCategoryId||'');if(!/^\d{1,20}$/.test(id)||typeof r.data.predictedCategoryName!=='string')throw new DomesticTransportError('category_prediction_invalid')
        return{id,name:r.data.predictedCategoryName.slice(0,200),path:r.data.predictedCategoryName.slice(0,500),source:'coupang_official_prediction' as const}
    }
    async verify(market:DomesticMarket,credentials:Record<string,string>){
        if(market==='naver'){await this.naverToken(credentials);return{authentication:'verified',method:'oauth2_self'}}
        if(market==='coupang'){
            const r=await this.coupang('/v2/providers/marketplace_openapi/apis/api/v2/vendor/shipping-place/outbound?pageNum=1&pageSize=1',credentials)
            // Logistics v2 returns a page directly, unlike seller-product APIs.
            // An empty valid page still proves authenticated read access.
            if(r.code==='ERROR'||!Array.isArray(r.content)||!r.pagination||r.pagination.currentPage!==1||!Number.isSafeInteger(r.pagination.totalElements)||r.pagination.totalElements<0||r.content.some((p:any)=>!Number.isSafeInteger(p?.outboundShippingPlaceCode)||p.outboundShippingPlaceCode<=0))throw new DomesticTransportError('authentication_failed')
            return{authentication:'verified',method:'outbound_shipping_places_read',shipping_locations:r.pagination.totalElements}
        }
        throw new DomesticTransportError('approved_spec_required')
    }
    async category(market:DomesticMarket,credentials:Record<string,string>,id:string){
        if(!/^\d{1,20}$/.test(id))throw new DomesticTransportError('invalid_category')
        if(market==='naver'){const token=await this.naverToken(credentials);return this.response('https://api.commerce.naver.com/external/v1/categories/'+id,{headers:{Authorization:'Bearer '+token}})}
        if(market==='coupang'){const r=await this.coupang('/v2/providers/seller_api/apis/api/v1/marketplace/meta/category-related-metas/display-category-codes/'+id,credentials);if(r.code!=='SUCCESS')throw new DomesticTransportError('category_not_found');return r.data}
        throw new DomesticTransportError('approved_spec_required')
    }
    async prepare(product:CommerceProduct,c:DomesticListing,credentials:Record<string,string>,context?:{owner:string}){
        domesticPayload(product,c,credentials) // Reject unsupported/missing facts before uploads.
        const deadline=Date.now()+90000
        const meta=await this.category(c.market,credentials,c.category_id)
        if(c.market==='naver'&&meta.last!==true)throw new DomesticTransportError('leaf_category_required')
        if(c.market==='coupang'){
            if(!Array.isArray(meta.attributes)||!Array.isArray(meta.noticeCategories))throw new DomesticTransportError('category_schema_unavailable')
            for(const attribute of meta.attributes.filter((a:any)=>a.required==='MANDATORY'))if(product.variants.some(v=>!v.options.some(o=>c.option_names[o.name]===attribute.attributeTypeName)))throw new DomesticTransportError('required_category_attribute_missing')
            const notice=meta.noticeCategories.find((n:any)=>n.noticeCategoryName===c.notice_type);if(!notice||!Array.isArray(notice.noticeCategoryDetailNames))throw new DomesticTransportError('category_notice_mapping_required')
            for(const item of notice.noticeCategoryDetailNames){const name=typeof item==='string'?item:item.noticeCategoryDetailName;if(name&&!c.notices.some(n=>n.name===name&&n.value))throw new DomesticTransportError('required_category_notice_missing')}
        }
        if(c.market==='naver'){
            const token=await this.naverToken(credentials),form=new FormData()
            for(const a of product.assets.slice(0,10)){
                if(Date.now()>deadline)throw new DomesticTransportError('photo_preparation_timeout');const jpg=await domesticSquarePhoto(a);form.append('imageFiles',new Blob([new Uint8Array(jpg)],{type:'image/jpeg'}),a.id.replace(/[^\w-]/g,'_')+'.jpg')
            }
            const r=await this.response('https://api.commerce.naver.com/external/v1/product-images/upload',{method:'POST',headers:{Authorization:'Bearer '+token},body:form})
            if(!Array.isArray(r.images)||r.images.length!==Math.min(10,product.assets.length)||r.images.some((a:any)=>!/^https:\/\//.test(a.url||'')))throw new DomesticTransportError('image_upload_failed')
            return{token,payload:domesticPayload(product,c,credentials,r.images.map((a:any)=>a.url))}
        }
        if(c.market==='coupang'){
            if(!context?.owner)throw new DomesticTransportError('image_owner_required');const images:string[]=[]
            for(const a of product.assets){if(Date.now()>deadline)throw new DomesticTransportError('photo_preparation_timeout');images.push(await publishDomesticPhoto(context.owner,a))}
            const preparedProduct={...product,assets:product.assets.map((a,i)=>({...a,url:images[i]}))};return{payload:domesticPayload(preparedProduct,c,credentials)}
        }
        throw new DomesticTransportError('approved_spec_required')
    }
    async create(market:DomesticMarket,credentials:Record<string,string>,prepared:any){
        if(market==='naver'){const r=await this.response('https://api.commerce.naver.com/external/v2/products',{method:'POST',headers:{Authorization:'Bearer '+prepared.token,'Content-Type':'application/json'},body:JSON.stringify(prepared.payload)},true);if(!r.originProductNo)throw new DomesticTransportError('missing_product_id',true);return{external_id:String(r.originProductNo),channel_id:r.smartstoreChannelProductNo?String(r.smartstoreChannelProductNo):null}}
        if(market==='coupang'){const r=await this.coupang('/v2/providers/seller_api/apis/api/v1/marketplace/seller-products',credentials,'POST',prepared.payload);if(r.code!=='SUCCESS'||!r.data)throw new DomesticTransportError('creation_rejected');return{external_id:String(r.data),channel_id:null}}
        throw new DomesticTransportError('approved_spec_required')
    }
    async status(market:DomesticMarket,credentials:Record<string,string>,externalId:string,product:CommerceProduct){
        if(!/^\d{1,25}$/.test(externalId))throw new DomesticTransportError('invalid_external_id')
        if(market==='naver'){const token=await this.naverToken(credentials),r=await this.response('https://api.commerce.naver.com/external/v2/products/origin-products/'+externalId,{headers:{Authorization:'Bearer '+token}}),p=r.originProduct||r;if(p.detailAttribute?.sellerCodeInfo?.sellerManagementCode!==product.external_id)throw new DomesticTransportError('product_identity_mismatch');return{state:p.statusType==='SALE'?'on_sale':'submitted',remote_status:String(p.statusType||'UNKNOWN'),verified_at:new Date().toISOString()}}
        if(market==='coupang'){const r=await this.coupang('/v2/providers/seller_api/apis/api/v1/marketplace/seller-products/'+externalId,credentials),p=r.data;if(r.code!=='SUCCESS'||!p||String(p.sellerProductId)!==externalId||p.vendorId!==credentials.vendor_id||!Array.isArray(p.items)||product.variants.some(v=>!p.items.some((i:any)=>i.externalVendorSku===v.sku)))throw new DomesticTransportError('product_identity_mismatch');return{state:'submitted',remote_status:String(p.statusName||p.status||'REGISTERED'),verified_at:new Date().toISOString()}}
        throw new DomesticTransportError('approved_spec_required')
    }
}
