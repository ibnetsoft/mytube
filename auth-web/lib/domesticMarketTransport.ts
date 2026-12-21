import {createHmac} from 'node:crypto'
import {domesticNaverPhotos,publishDomesticPhoto} from './domesticMarketImages'
import {naverRegistrationCheck} from './naverRegistrationCheck'
import {domesticPayload} from './domesticMarketPayloads'
import type {CommerceProduct} from './commerceCatalog'
import type {DomesticListing,DomesticMarket} from './domesticMarketCatalog'
import {naverInventory,inventoryId,inventoryInt,type InventorySnapshot,type InventoryAction} from './domesticInventory'
import {coupangIdentityIssues,coupangItemAttributes,type CoupangBrand} from './coupangProductIdentity'
import {naverEgressFetch,naverEgressConfig} from './naverEgress'

export class DomesticTransportError extends Error{constructor(readonly code:string,readonly uncertain=false){super('마켓 API '+code);this.name='DomesticTransportError'}}
export function coupangAuthorization(method:string,path:string,credentials:Record<string,string>,date=new Date()){
    const [pathname,query='']=path.split('?'),stamp=date.toISOString().slice(2,19).replace(/[-:]/g,'')+'Z',signature=createHmac('sha256',credentials.secret_key).update(stamp+method+pathname+query).digest('hex')
    return`CEA algorithm=HmacSHA256, access-key=${credentials.access_key}, signed-date=${stamp}, signature=${signature}`
}
export class DomesticMarketTransport{
    constructor(private readonly request:typeof fetch=fetch){}
    private async naverResponse(credentials:Record<string,string>,url:string,init:RequestInit,creating=false,maxBytes=2*1024*1024):Promise<any>{
        if(!naverEgressConfig(credentials.__air_owner_hash))return this.response(url,init,creating,maxBytes)
        const routed=new DomesticMarketTransport((input,options)=>naverEgressFetch(credentials,String(input),options||{},this.request))
        return routed.response(url,init,creating,maxBytes)
    }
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
        const r=await this.naverResponse(credentials,'https://api.commerce.naver.com/external/v1/oauth2/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body})
        if(typeof r.access_token!=='string')throw new DomesticTransportError('authentication_failed');return r.access_token as string
    }
    private async coupang(path:string,credentials:Record<string,string>,method='GET',body?:any,creating=method==='POST'){return this.response('https://api-gateway.coupang.com'+path,{method,headers:{Authorization:coupangAuthorization(method,path,credentials),'Content-Type':'application/json;charset=UTF-8'},...(body?{body:JSON.stringify(body)}:{})},creating)}
    private brandData(v:any):CoupangBrand{if(!v||typeof v.brandId!=='string'||!/^[A-Za-z0-9-]{1,100}$/.test(v.brandId)||typeof v.brandName!=='string'||v.brandName.length>160||typeof v.isUIDRequired!=='boolean'||!Array.isArray(v.allowedUIDTypes)||v.allowedUIDTypes.length>10||v.allowedUIDTypes.some((t:any)=>typeof t!=='string'||t.length>30))throw new DomesticTransportError('brand_response_invalid');return{brandId:v.brandId,brandName:v.brandName,isUIDRequired:v.isUIDRequired,allowedUIDTypes:v.allowedUIDTypes}}
    async coupangBrands(credentials:Record<string,string>,query:string){if(typeof query!=='string'||!query.trim()||query.length>100)throw new DomesticTransportError('brand_query_invalid');const r=await this.coupang('/v2/providers/seller_api/apis/api/v1/marketplace/brands/search',credentials,'POST',{brandName:query.trim(),countPerPage:10,page:1},false);if(r.code!=='SUCCESS'||!Array.isArray(r.data?.items)||r.data.items.length>10)throw new DomesticTransportError('brand_response_invalid');return r.data.items.map((v:any)=>this.brandData(v))}
    async coupangBrand(credentials:Record<string,string>,id:string){if(!/^[A-Za-z0-9-]{1,100}$/.test(id))throw new DomesticTransportError('brand_id_invalid');const r=await this.coupang('/v2/providers/seller_api/apis/api/v1/marketplace/brands/'+encodeURIComponent(id),credentials);if(r.code!=='SUCCESS')throw new DomesticTransportError('brand_not_found');const brand=this.brandData(r.data);if(brand.brandId!==id)throw new DomesticTransportError('brand_identity_mismatch');return brand}
    async naverCategories(credentials:Record<string,string>){
        const token=await this.naverToken(credentials),rows=await this.naverResponse(credentials,'https://api.commerce.naver.com/external/v1/categories?last=true',{headers:{Authorization:'Bearer '+token}},false,8*1024*1024)
        if(!Array.isArray(rows)||rows.length>30000||rows.some(c=>typeof c.id!=='string'||!/^\d{1,20}$/.test(c.id)||typeof c.name!=='string'||typeof c.last!=='boolean'))throw new DomesticTransportError('category_list_invalid')
        return rows.filter(c=>c.last===true).map(c=>({id:c.id,name:c.name,wholeCategoryName:String(c.wholeCategoryName||c.name).slice(0,500),last:true}))
    }
    async predictCoupangCategory(credentials:Record<string,string>,product:CommerceProduct){
        const r=await this.coupang('/v2/providers/openapi/apis/api/v1/categorization/predict',credentials,'POST',{productName:product.name,productDescription:product.description.slice(0,6000),brand:product.brand,sellerSkuCode:product.external_id,attributes:Object.fromEntries(product.facts.slice(0,32).map(f=>[f.field,f.value.slice(0,500)]))},false)
        if(r.code!==200||!r.data||r.data.autoCategorizationPredictionResultType!=='SUCCESS')return null
        const id=String(r.data.predictedCategoryId||'');if(!/^\d{1,20}$/.test(id)||typeof r.data.predictedCategoryName!=='string')throw new DomesticTransportError('category_prediction_invalid')
        return{id,name:r.data.predictedCategoryName.slice(0,200),path:r.data.predictedCategoryName.slice(0,500),source:'coupang_official_prediction' as const}
    }
    async inventory(market:DomesticMarket,credentials:Record<string,string>,externalId:string,product:CommerceProduct):Promise<InventorySnapshot>{
        const external=inventoryId(externalId);if(product.variants.length>(market==='naver'?100:20))throw new DomesticTransportError(market==='naver'?'read_max_100_skus':'sync_max_20_skus')
        if(market==='naver'){const token=await this.naverToken(credentials),raw=await this.naverResponse(credentials,'https://api.commerce.naver.com/external/v2/products/origin-products/'+external,{headers:{Authorization:'Bearer '+token}});return naverInventory(raw,external,product)}
        if(market!=='coupang')throw new DomesticTransportError('unsupported_sync_market')
        const result=await this.coupang('/v2/providers/seller_api/apis/api/v1/marketplace/seller-products/'+external,credentials),p=result.data
        if(result.code!=='SUCCESS'||!p||inventoryId(p.sellerProductId)!==external||p.vendorId!==credentials.vendor_id||!Array.isArray(p.items)||p.items.length!==product.variants.length)throw new DomesticTransportError('product_identity_mismatch')
        const mapped=p.items.map((i:any)=>{const matches=product.variants.filter(v=>v.sku===i.externalVendorSku);if(matches.length!==1)throw new DomesticTransportError('sku_identity_mismatch');if(i.autoPricingInfo?.active===true)throw new DomesticTransportError('remote_auto_pricing_active');return{variant:matches[0],remote_id:inventoryId(i.vendorItemId)}})
        if(new Set(mapped.map((m:any)=>m.variant.id)).size!==mapped.length||new Set(mapped.map((m:any)=>m.remote_id)).size!==mapped.length)throw new DomesticTransportError('duplicate_remote_sku')
        const rows:InventorySnapshot['rows']=[],deadline=Date.now()+100000;let cursor=0
        await Promise.all(Array.from({length:Math.min(3,mapped.length)},async()=>{while(cursor<mapped.length){const m=mapped[cursor++];if(Date.now()>deadline)throw new DomesticTransportError('inventory_read_timeout');const r=await this.coupang('/v2/providers/seller_api/apis/api/v1/marketplace/vendor-items/'+m.remote_id+'/inventories',credentials),v=r.data;if(r.code!=='SUCCESS'||!v||inventoryId(v.sellerItemId)!==m.remote_id||typeof v.onSale!=='boolean')throw new DomesticTransportError('inventory_response_invalid');rows.push({variant_id:m.variant.id,sku:m.variant.sku,remote_id:m.remote_id,price:inventoryInt(v.salePrice),stock:inventoryInt(v.amountInStock,99999999),on_sale:v.onSale})}}))
        return{market:'coupang',external_id:external,status:String(p.statusName||p.status||'REGISTERED'),kind:'items',base_price:0,rows:rows.sort((a,b)=>a.sku.localeCompare(b.sku))}
    }
    async changeInventory(snapshot:InventorySnapshot,a:InventoryAction,credentials:Record<string,string>){
        inventoryId(snapshot.external_id);inventoryId(a.remote_id)
        if(snapshot.market==='coupang'){
            if(!['price','stock'].includes(a.kind)||!snapshot.rows.some(r=>r.remote_id===a.remote_id))throw new DomesticTransportError('invalid_inventory_action')
            const value=inventoryInt(a.after,a.kind==='stock'?99999999:999999990);if(a.kind==='price'&&(value<10||value%10))throw new DomesticTransportError('price_requires_10_won')
            const path='/v2/providers/seller_api/apis/api/v1/marketplace/vendor-items/'+a.remote_id+(a.kind==='price'?'/prices/':'/quantities/')+value,r=await this.coupang(path,credentials,'PUT',undefined,false)
            if(r.code!=='SUCCESS')throw new DomesticTransportError('inventory_update_rejected');return
        }
        const token=await this.naverToken(credentials),headers={Authorization:'Bearer '+token,'Content-Type':'application/json'}
        if(a.kind==='option_batch'){await this.naverResponse(credentials,'https://api.commerce.naver.com/external/v1/products/origin-products/'+snapshot.external_id+'/option-stock',{method:'PUT',headers,body:JSON.stringify(a.body)});return}
        const data:any={originProductNo:Number(snapshot.external_id),multiUpdateTypes:a.kind==='resume'?['PRODUCT_STATUS_SALE']:a.kind==='price'?['SALE_PRICE']:['STOCK']}
        if(a.kind==='price')data.productSalePrice={salePrice:inventoryInt(a.after)};else if(a.kind==='stock')data.stockQuantity=inventoryInt(a.after,99999999);else if(a.kind!=='resume')throw new DomesticTransportError('invalid_inventory_action')
        await this.naverResponse(credentials,'https://api.commerce.naver.com/external/v1/products/origin-products/multi-update',{method:'PATCH',headers,body:JSON.stringify({multiProductUpdateRequestVos:[data]})})
    }
    async naverExisting(credentials:Record<string,string>,product:CommerceProduct){
        const token=await this.naverToken(credentials),r=await this.naverResponse(credentials,'https://api.commerce.naver.com/external/v1/products/search',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({searchKeywordType:'SELLER_CODE',sellerManagementCode:product.external_id.slice(0,30),page:1,size:100})})
        if(!Array.isArray(r.contents)||r.contents.length>100||!Number.isSafeInteger(r.totalElements)||r.totalElements<0||r.totalElements>r.contents.length||r.contents.some((v:any)=>!Array.isArray(v.channelProducts)))throw new DomesticTransportError('duplicate_search_incomplete')
        return[...new Set<string>(r.contents.filter((v:any)=>v.channelProducts.some((c:any)=>c.sellerManagementCode===product.external_id)).map((v:any)=>inventoryId(v.originProductNo)))]
    }
    async naverRegistrationContext(credentials:Record<string,string>){
        const token=await this.naverToken(credentials),headers={Authorization:'Bearer '+token,'Content-Type':'application/json'},a=await this.naverResponse(credentials,'https://api.commerce.naver.com/external/v1/seller/addressbooks-for-page?page=1',{headers}),r=await this.naverResponse(credentials,'https://api.commerce.naver.com/external/v1/products/search',{method:'POST',headers,body:JSON.stringify({page:1,size:20,orderType:'REG_DATE'})})
        if(!Array.isArray(a.addressBooks)||a.addressBooks.length>100||!Array.isArray(r.contents)||r.contents.length>20||!Number.isSafeInteger(r.totalElements)||r.totalElements<0)throw new DomesticTransportError('registration_context_invalid')
        const addresses=a.addressBooks.map((v:any)=>({id:inventoryId(v.addressBookNo),name:String(v.name||'').slice(0,160),type:String(v.addressType||'').slice(0,60)}))
        const products=r.contents.map((v:any)=>({origin_product_no:inventoryId(v.originProductNo),channels:(v.channelProducts||[]).map((c:any)=>({channel_product_no:inventoryId(c.channelProductNo),name:String(c.name||'').slice(0,180),seller_code:String(c.sellerManagementCode||'').slice(0,160),status:String(c.statusType||'').slice(0,40)}))}))
        return{addresses,address_page:1,address_has_more:a.last===false||a.totalPages>1,products,product_total:r.totalElements,product_page:1,verified_at:new Date().toISOString()}
    }
    async naverStores(credentials:Record<string,string>){
        const token=await this.naverToken(credentials),raw=await this.naverResponse(credentials,'https://api.commerce.naver.com/external/v1/seller/channels',{headers:{Authorization:'Bearer '+token}})
        const rows=Array.isArray(raw)?raw:[raw]
        if(rows.length>50||rows.some(v=>!v||!Number.isSafeInteger(v.channelNo)||v.channelNo<=0||!['STOREFARM','WINDOW'].includes(v.channelType)||typeof v.name!=='string'||!v.name||v.name.length>180))throw new DomesticTransportError('store_response_invalid')
        const items=rows.filter(v=>v.channelType==='STOREFARM').map(v=>({channel_no:String(v.channelNo),name:v.name}))
        if(!items.length)throw new DomesticTransportError('smartstore_not_found')
        return{items,verified_at:new Date().toISOString()}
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
        if(market==='naver'){const token=await this.naverToken(credentials);return this.naverResponse(credentials,'https://api.commerce.naver.com/external/v1/categories/'+id,{headers:{Authorization:'Bearer '+token}})}
        if(market==='coupang'){const r=await this.coupang('/v2/providers/seller_api/apis/api/v1/marketplace/meta/category-related-metas/display-category-codes/'+id,credentials);if(r.code!=='SUCCESS')throw new DomesticTransportError('category_not_found');return r.data}
        throw new DomesticTransportError('approved_spec_required')
    }
    async prepare(product:CommerceProduct,c:DomesticListing,credentials:Record<string,string>,context?:{owner:string}){
        domesticPayload(product,c,credentials) // Reject unsupported/missing facts before uploads.
        const deadline=Date.now()+90000
        const meta=await this.category(c.market,credentials,c.category_id)
        if(c.market==='naver'&&meta.last!==true)throw new DomesticTransportError('leaf_category_required')
        if(c.market==='coupang'){
            if(c.coupang?.brand_mode==='named'){const brand=await this.coupangBrand(credentials,c.coupang.brand_id);if(coupangIdentityIssues(product,c.coupang,brand).length)throw new DomesticTransportError('brand_or_uid_policy_mismatch')}
            if(!Array.isArray(meta.attributes)||!Array.isArray(meta.noticeCategories))throw new DomesticTransportError('category_schema_unavailable')
            for(const attribute of meta.attributes.filter((a:any)=>a.required==='MANDATORY'))if(product.variants.some(v=>!coupangItemAttributes(v,c).some(a=>a.attributeTypeName===attribute.attributeTypeName&&a.attributeValueName)))throw new DomesticTransportError('required_category_attribute_missing')
            const notice=meta.noticeCategories.find((n:any)=>n.noticeCategoryName===c.notice_type);if(!notice||!Array.isArray(notice.noticeCategoryDetailNames))throw new DomesticTransportError('category_notice_mapping_required')
            for(const item of notice.noticeCategoryDetailNames){const name=typeof item==='string'?item:item.noticeCategoryDetailName;if(name&&!c.notices.some(n=>n.name===name&&n.value))throw new DomesticTransportError('required_category_notice_missing')}
        }
        if(c.market==='naver'){
            const token=await this.naverToken(credentials),images:string[]=[],files:Buffer[]=[],gallery:number[]=[],details:{asset_index:number;index:number}[]=[]
            for(let i=0;i<product.assets.length;i++){if(Date.now()>deadline)throw new DomesticTransportError('photo_preparation_timeout');const a=await domesticNaverPhotos(product.assets[i]),index=files.length;gallery.push(index);files.push(a.square);for(const part of a.details){const n=part.equals(a.square)?index:files.length;if(n===files.length)files.push(part);details.push({asset_index:i,index:n})}if(files.length>96)throw new DomesticTransportError('detail_image_limit')}
            for(let offset=0;offset<files.length;){const batch:Buffer[]=[];let bytes=0;while(offset+batch.length<files.length&&batch.length<10&&bytes+files[offset+batch.length].length<=8*1024*1024){const file=files[offset+batch.length];batch.push(file);bytes+=file.length}if(!batch.length)throw new DomesticTransportError('image_upload_size');const form=new FormData()
                for(let i=0;i<batch.length;i++){if(Date.now()>deadline)throw new DomesticTransportError('photo_preparation_timeout');form.append('imageFiles',new Blob([new Uint8Array(batch[i])],{type:'image/jpeg'}),'product-'+(offset+i)+'.jpg')}
                const r=await this.naverResponse(credentials,'https://api.commerce.naver.com/external/v1/product-images/upload',{method:'POST',headers:{Authorization:'Bearer '+token},body:form})
                if(!Array.isArray(r.images)||r.images.length!==batch.length||r.images.some((a:any)=>!/^https:\/\//.test(a.url||'')))throw new DomesticTransportError('image_upload_failed');images.push(...r.images.map((a:any)=>a.url))
                offset+=batch.length
            }
            return{token,payload:domesticPayload(product,c,credentials,gallery.map(i=>images[i]),details.map(a=>({asset_index:a.asset_index,url:images[a.index]})))}
        }
        if(c.market==='coupang'){
            if(!context?.owner)throw new DomesticTransportError('image_owner_required');const images:string[]=[]
            for(const a of product.assets){if(Date.now()>deadline)throw new DomesticTransportError('photo_preparation_timeout');images.push(await publishDomesticPhoto(context.owner,a))}
            const preparedProduct={...product,assets:product.assets.map((a,i)=>({...a,url:images[i]}))};return{payload:domesticPayload(preparedProduct,c,credentials)}
        }
        throw new DomesticTransportError('approved_spec_required')
    }
    async create(market:DomesticMarket,credentials:Record<string,string>,prepared:any){
        if(market==='naver'){const r=await this.naverResponse(credentials,'https://api.commerce.naver.com/external/v2/products',{method:'POST',headers:{Authorization:'Bearer '+prepared.token,'Content-Type':'application/json'},body:JSON.stringify(prepared.payload)},true);if(!r.originProductNo)throw new DomesticTransportError('missing_product_id',true);return{external_id:String(r.originProductNo),channel_id:r.smartstoreChannelProductNo?String(r.smartstoreChannelProductNo):null}}
        if(market==='coupang'){const r=await this.coupang('/v2/providers/seller_api/apis/api/v1/marketplace/seller-products',credentials,'POST',prepared.payload);if(r.code!=='SUCCESS'||!r.data)throw new DomesticTransportError('creation_rejected');return{external_id:String(r.data),channel_id:null}}
        throw new DomesticTransportError('approved_spec_required')
    }
    async publicationReceipt(market:'naver'|'coupang',credentials:Record<string,string>,externalId:string,product:CommerceProduct){
        const inventory=await this.inventory(market,credentials,externalId,product)
        if(!inventory.rows.some(r=>r.on_sale&&r.stock>0)||inventory.rows.some(r=>r.stock>0&&!r.on_sale||r.price!==Number(product.variants.find(v=>v.id===r.variant_id)?.price)))return{ready:false,reason:'승인·판매 상태·재고 또는 관리자 계산 판매가 확인 대기',verified_at:new Date().toISOString()}
        let url=''
        if(market==='naver'){
            const token=await this.naverToken(credentials),headers={Authorization:'Bearer '+token},r=await this.naverResponse(credentials,'https://api.commerce.naver.com/external/v2/products/origin-products/'+externalId,{headers}),c=r.smartstoreChannelProduct
            if(!c?.channelProductNo)throw new DomesticTransportError('channel_product_id_missing')
            const raw=await this.naverResponse(credentials,'https://api.commerce.naver.com/external/v1/seller/channels',{headers}),channels=(Array.isArray(raw)?raw:raw.channels||[raw]).filter((v:any)=>v.channelType==='STOREFARM'&&(!c.channelNo||String(v.channelNo)===String(c.channelNo)))
            if(channels.length!==1)throw new DomesticTransportError('store_url_unverified')
            let base:URL;try{base=new URL(channels[0].url)}catch{throw new DomesticTransportError('store_url_unverified')}
            if(!['http:','https:'].includes(base.protocol)||!['smartstore.naver.com','brand.naver.com'].includes(base.hostname)||base.username||base.password||base.port||base.search||base.hash||!/^\/[a-zA-Z0-9_-]+\/?$/.test(base.pathname)||!Number(c.channelProductNo))throw new DomesticTransportError('store_url_unverified')
            url='https://'+base.hostname+base.pathname.replace(/\/$/,'')+'/products/'+inventoryId(c.channelProductNo)
        }else{
            const r=await this.coupang('/v2/providers/seller_api/apis/api/v1/marketplace/seller-products/'+externalId,credentials),p=r.data,first=p?.items?.find((v:any)=>v.externalVendorSku===product.variants[0].sku)
            if(r.code!=='SUCCESS'||String(p?.sellerProductId)!==externalId||p?.vendorId!==credentials.vendor_id||!first||!Number(p.productId)||!Number(first.itemId)||!Number(first.vendorItemId))throw new DomesticTransportError('public_product_id_missing')
            url=`https://www.coupang.com/vp/products/${inventoryId(p.productId)}?itemId=${inventoryId(first.itemId)}&vendorItemId=${inventoryId(first.vendorItemId)}`
        }
        return{ready:true,url,external_id:externalId,verified_at:new Date().toISOString()}
    }
    async status(market:DomesticMarket,credentials:Record<string,string>,externalId:string,product:CommerceProduct,expected?:any){
        if(!/^\d{1,25}$/.test(externalId))throw new DomesticTransportError('invalid_external_id')
        if(market==='naver'){const token=await this.naverToken(credentials),r=await this.naverResponse(credentials,'https://api.commerce.naver.com/external/v2/products/origin-products/'+externalId,{headers:{Authorization:'Bearer '+token}}),p=r.originProduct||r;if(p.detailAttribute?.sellerCodeInfo?.sellerManagementCode!==product.external_id)throw new DomesticTransportError('product_identity_mismatch');const check=expected?naverRegistrationCheck(r,expected,product,externalId):null;return{state:check&&!check.complete?'needs_reconcile':p.statusType==='SALE'?'on_sale':'submitted',remote_status:String(p.statusType||'UNKNOWN'),verified_at:new Date().toISOString(),...(check?{registration_verification:check,...(!check.complete?{error_code:'registration_readback_mismatch'}:{})}:{})}}
        if(market==='coupang'){const r=await this.coupang('/v2/providers/seller_api/apis/api/v1/marketplace/seller-products/'+externalId,credentials),p=r.data;if(r.code!=='SUCCESS'||!p||String(p.sellerProductId)!==externalId||p.vendorId!==credentials.vendor_id||!Array.isArray(p.items)||product.variants.some(v=>!p.items.some((i:any)=>i.externalVendorSku===v.sku)))throw new DomesticTransportError('product_identity_mismatch');return{state:'submitted',remote_status:String(p.statusName||p.status||'REGISTERED'),verified_at:new Date().toISOString()}}
        throw new DomesticTransportError('approved_spec_required')
    }
}
