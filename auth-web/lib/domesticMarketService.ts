import {randomUUID} from 'node:crypto'
import {supabaseAdmin} from './supabaseAdmin'
import {commerceProduct} from './stdCommerceIntegration'
import {commerceUuid} from './commerceCatalog'
import {protectYoutubeCredentials,readYoutubeCredentials} from './stdYoutubeChannelOAuth'
import {ACCOUNT_FIELDS,DOMESTIC_MARKETS,domesticMarket,domesticListingIssues,validatedDomesticListing,type DomesticListing} from './domesticMarketCatalog'
import {DomesticRecordStore,domesticPrefix,domesticHash,type DomesticStored} from './domesticMarketStore'
import {DomesticMarketTransport,DomesticTransportError} from './domesticMarketTransport'
import {loadAutopilotPolicy,adminRegistrationPrices} from './commerceAutopilotPolicy'
import {classifyCommerceProduct,rankNaverCategories} from './commerceCategoryClassifier'
import type {CommerceProduct} from './commerceCatalog'
import {coupangIdentityIssues} from './coupangProductIdentity'
import {domesticDetailHtml} from './domesticMarketCatalog'
import {naverRegistrationExpected} from './naverRegistrationCheck'

type Principal={owner:string;external:boolean;connection_id?:string}
function fail(message:string,status=400):never{throw Object.assign(Error(message),{status})}
const decode=(row:DomesticStored)=>JSON.parse(row.value)
const secret=()=>{const v=process.env.DOMESTIC_MARKET_ENCRYPTION_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;if(!v)fail('마켓 키 암호화 설정이 필요합니다.',503);return v}
function credentials(account:any,owner:string){const v=readYoutubeCredentials(account.credentials,secret());if(v.owner!==owner||v.account_id!==account.id||v.market!==account.market)fail('마켓 계정 연결을 확인하세요.',403);return{...v.values,...(account.market==='naver'?{__air_owner_hash:domesticHash(owner.toLowerCase()),__air_account_id:account.id,__air_account_key:domesticPrefix(owner,'accounts')+account.id,__air_account_revision:String(account.revision)}:{})} as Record<string,string>}
function publicAccount(a:any){return{id:a.id,market:a.market,label:a.label,revision:a.revision,state:a.state,verified_at:a.verified_at||null,revoked_at:a.revoked_at||null,note:DOMESTIC_MARKETS[domesticMarket(a.market)].note}}
function publicJob(j:any){const{snapshot_key,account_key,owner,registration_expectation,...rest}=j;return rest}
function safeError(e:any){return e instanceof DomesticTransportError?e.code:'local_preflight_or_storage_failed'}

export class DomesticMarketService{
    constructor(private readonly store=new DomesticRecordStore(),private readonly transport=new DomesticMarketTransport(),private readonly product=commerceProduct){}
    async accounts(p:Principal){return{items:(await this.store.list(domesticPrefix(p.owner,'accounts'))).map(r=>publicAccount(decode(r)))}}
    private async account(p:Principal,id:string){if(!commerceUuid(id))fail('마켓 계정을 선택하세요.');const row=await this.store.get(domesticPrefix(p.owner,'accounts')+id);if(!row)fail('내 마켓 계정을 찾지 못했습니다.',404);const value=decode(row);if(value.revoked_at)fail('해제된 마켓 계정입니다.',409);return{row,value}}
    // Server-only access for the separate existing-listing update worker. Never returned by a route.
    async inventoryAccess(p:Principal,id:string,market:string){const{value}=await this.account(p,id);if(value.market!==market||value.state!=='authenticated')fail('이 마켓의 판매자 API 인증을 확인하세요.',409);return{revision:value.revision,values:credentials(value,p.owner)}}
    async brands(p:Principal,b:any){const current=await this.product(p,b.product_id);if(current.revision!==b.expected_product_revision)fail('상품 버전이 변경됐습니다.',409);const access=await this.inventoryAccess(p,b.account_id,'coupang'),items=b.brand_id?[await this.transport.coupangBrand(access.values,b.brand_id)]:await this.transport.coupangBrands(access.values,b.query);const fresh=await this.inventoryAccess(p,b.account_id,'coupang');if(fresh.revision!==access.revision)fail('브랜드 조회 중 계정이 변경됐습니다.',409);return{items,account_revision:access.revision}}
    private async cachedBrand(p:Principal,account:any,id:string){const key=domesticPrefix(p.owner,'brandcache')+account.id+':'+account.revision+':'+id,row=await this.store.get(key),prior=row?decode(row):null;if(prior&&Date.now()-Date.parse(prior.at)<600000)return prior.brand;const brand=await this.transport.coupangBrand(credentials(account,p.owner),id),v={at:new Date().toISOString(),brand};if(row)await this.store.cas(row,v);else await this.store.insert(key,v);return brand}
    async saveAccount(p:Principal,b:any){
        if(b.action==='verify'||b.action==='revoke'||b.action==='store'||b.action==='registration-context'){
            const{row,value}=await this.account(p,b.id);if(b.expected_revision!==value.revision)fail('마켓 계정 버전이 변경되었습니다.',409)
            if(b.action==='store'){if(value.market!=='naver'||value.state!=='authenticated')fail('네이버 API 인증을 먼저 확인하세요.',409);return this.transport.naverStores(credentials(value,p.owner))}
            if(b.action==='registration-context'){if(value.market!=='naver'||value.state!=='authenticated')fail('네이버 API 인증을 먼저 확인하세요.',409);return this.transport.naverRegistrationContext(credentials(value,p.owner))}
            if(b.action==='revoke'){if(!await this.store.cas(row,{...value,state:'revoked',revoked_at:new Date().toISOString(),revision:value.revision+1}))fail('마켓 계정이 변경되었습니다.',409);return{success:true}}
            await this.transport.verify(value.market,credentials(value,p.owner));const next={...value,state:'authenticated',verified_at:new Date().toISOString(),revision:value.revision+1};if(!await this.store.cas(row,next))fail('마켓 계정이 변경되었습니다.',409);return{account:publicAccount(next)}
        }
        const market=domesticMarket(b.market),id=b.id||randomUUID(),prior=b.id?await this.account(p,b.id):null
        if(prior&&(b.expected_revision!==prior.value.revision||prior.value.market!==market))fail('마켓 계정 버전을 확인하세요.',409)
        if(!commerceUuid(id)||typeof b.label!=='string'||!b.label.trim()||b.label.length>120)fail('마켓 계정 이름을 입력하세요.')
        if(!b.credentials||typeof b.credentials!=='object'||Array.isArray(b.credentials)||Object.keys(b.credentials).some(k=>!ACCOUNT_FIELDS[market].some(f=>f.key===k)))fail('이 마켓의 연결 정보만 입력하세요.')
        const values:Record<string,string>={};for(const f of ACCOUNT_FIELDS[market]){const v=b.credentials[f.key];if(typeof v!=='string'||!v.trim()||v.length>512||/[\r\n\x00]/.test(v))fail(f.label+'를 확인하세요.');values[f.key]=v.trim()}
        const next={id,market,label:b.label.trim(),revision:(prior?.value.revision||0)+1,state:'saved',credentials:protectYoutubeCredentials({owner:p.owner,account_id:id,market,values},secret()),created_at:prior?.value.created_at||new Date().toISOString(),verified_at:null,revoked_at:null}
        const saved=prior?await this.store.cas(prior.row,next):await this.store.insert(domesticPrefix(p.owner,'accounts')+id,next);if(!saved)fail('같은 계정 요청이 먼저 저장됐습니다. 목록을 갱신하세요.',409);return{account:publicAccount(next)}
    }
    async listings(p:Principal,productId:string){await this.product(p,productId);const items=[];for(const market of Object.keys(DOMESTIC_MARKETS)){const r=await this.store.get(domesticPrefix(p.owner,'listings')+productId+':'+market);if(r)items.push(decode(r))}return{items}}
    async saveListing(p:Principal,b:any){
        const current=await this.product(p,b.product_id),config=validatedDomesticListing(b.config),key=domesticPrefix(p.owner,'listings')+current.id+':'+config.market,row=await this.store.get(key),prior=row?decode(row):null
        if(b.expected_product_revision!==undefined&&b.expected_product_revision!==current.revision)fail('상품 버전이 변경됐습니다. 판매글 설정을 다시 확인하세요.',409)
        if(b.expected_revision!==(prior?.revision||0))fail('판매글 설정이 변경됐습니다. 다시 불러오세요.',409)
        if(b.account_id){const a=await this.account(p,b.account_id);if(a.value.market!==config.market)fail('선택 마켓과 판매자 계정이 다릅니다.')}
        let registration_pricing:any=null
        if(b.use_admin_pricing===true){if(!['naver','coupang'].includes(config.market))fail('관리자 가격 정책의 지원 마켓을 확인하세요.');const q=adminRegistrationPrices(current.product,config.market as 'naver'|'coupang',await loadAutopilotPolicy(this.store),b.purchase_costs);registration_pricing={costs:b.purchase_costs,policy_revision:q.policy_revision,policy_hash:q.policy_hash}}
        const next={product_id:current.id,market:config.market,account_id:b.account_id||null,revision:(prior?.revision||0)+1,product_revision:current.revision,config,registration_pricing}
        const saved=row?await this.store.cas(row,next):await this.store.insert(key,next);if(!saved)fail('판매글 설정이 먼저 변경됐습니다.',409)
        return{listing:next,issues:domesticListingIssues(current.product,config)}
    }
    async preview(p:Principal,b:any){
        const current=await this.product(p,b.product_id);if(!Array.isArray(b.markets)||!b.markets.length||b.markets.length>4||new Set(b.markets).size!==b.markets.length)fail('등록할 국내 마켓을 선택하세요.')
        const targets:any[]=[]
        for(const name of b.markets){const market=domesticMarket(name),row=await this.store.get(domesticPrefix(p.owner,'listings')+current.id+':'+market)
            if(!row){targets.push({market,name:DOMESTIC_MARKETS[market].name,issues:['마켓 판매글 설정 저장 필요']});continue}
            const listing=decode(row),pricing=listing.registration_pricing?adminRegistrationPrices(current.product,market as 'naver'|'coupang',await loadAutopilotPolicy(this.store),listing.registration_pricing.costs):null,priced=pricing?.product||current.product,issues=domesticListingIssues(priced,listing.config),account=listing.account_id?await this.account(p,listing.account_id):null
            if(!account)issues.push('판매자 계정 연결 필요');else if(account.value.market!==market||account.value.state!=='authenticated')issues.push('판매자 API 인증 확인 필요')
            if(listing.product_revision!==current.revision)issues.push('상품이 변경됐습니다. 최신 상품으로 판매글 설정을 다시 저장하세요.')
            if(market==='coupang'&&listing.config.coupang?.brand_mode==='named'&&listing.config.coupang.brand_id&&account?.value.state==='authenticated'){try{const brand=await this.cachedBrand(p,account.value,listing.config.coupang.brand_id);issues.push(...coupangIdentityIssues(current.product,listing.config.coupang,brand))}catch{issues.push('쿠팡 공식 브랜드·필수 식별코드 정책 조회 필요')}}
            targets.push({market,name:DOMESTIC_MARKETS[market].name,account_id:listing.account_id,account_revision:account?.value.revision||null,listing_revision:listing.revision,title:listing.config.title,category_id:listing.config.category_id,issues,config:listing.config,...(market==='naver'?{detail_preview:domesticDetailHtml(priced),source_image_count:priced.assets.length,variants:priced.variants.map((v:any)=>({sku:v.sku,options:v.options,price:v.price,stock:v.stock})),detail_note:'상세 이미지는 원본 비율로 네이버에 업로드합니다. 조합형 옵션의 사용자 사진 연결은 상세 사진 안내로 제공합니다.'}:{}),...(pricing?{priced_product:priced,pricing:{costs:listing.registration_pricing.costs,policy_revision:pricing.policy_revision,policy_hash:pricing.policy_hash,quote:pricing.quote}}:{})})
        }
        const body={product_id:current.id,product_revision:current.revision,product_hash:current.sha256,targets}
        return{...body,preview_hash:domesticHash(body),ready:targets.every(t=>!t.issues.length),summary:{product_name:current.product.name,sku_count:current.product.variants.length,total_stock:current.product.variants.reduce((n:any,v:any)=>n+(v.stock||0),0),variants:current.product.variants.map((v:any)=>({sku:v.sku,options:v.options,price:v.price,currency:v.currency,stock:v.stock})),public_registration:true,voice_generation:false,video_generation:false,video_attachment:'마켓별 영상 첨부는 별도 지원 확인 필요'}}
    }
    async publish(p:Principal,b:any){
        if(b.confirmed!==true)fail('마켓별 판매글·가격·재고를 확인하고 등록 시작을 누르세요.')
        const preview=await this.preview(p,b);if(!preview.ready)fail('등록 전 누락 항목을 확인하세요.',409);if(b.expected_preview_hash!==preview.preview_hash)fail('상품·판매글·마켓 계정이 변경됐습니다. 등록 요약을 갱신하세요.',409)
        const current=await this.product(p,b.product_id),items=[]
        for(const target of preview.targets){
            const id=domesticHash(target.account_id+':'+current.id),key=domesticPrefix(p.owner,'jobs')+id,existing=await this.store.get(key),prior=existing?decode(existing):null
            const linked=await this.store.get(domesticPrefix(p.owner,'syncbindings')+current.id+':'+target.market)
            if(linked&&(!prior?.external_id||prior.external_id!==decode(linked).external_id))fail('기존 마켓 상품이 연결돼 있습니다. 가격·재고 동기화를 이용하세요. 중복 신규 등록은 하지 않습니다.',409)
            const identityKey=domesticPrefix(p.owner,'marketidentity')+current.id+':'+target.market,identityClaim=await this.store.insert(identityKey,{mode:'registration',account_id:target.account_id}),identityRow=identityClaim||await this.store.get(identityKey)
            if(!identityRow||decode(identityRow).account_id!==target.account_id||decode(identityRow).mode==='binding'&&(!prior?.external_id||prior.external_id!==decode(identityRow).external_id))fail('기존 판매글 등록·연결이 있습니다. 중복 생성 대신 기존 결과를 확인하세요.',409)
            const content_hash=domesticHash({product_hash:current.sha256,config:target.config,account_id:target.account_id,account_revision:target.account_revision,...(target.pricing?{pricing:target.pricing}:{})})
            const mayRetry=prior?.state==='failed'&&!prior.external_id&&b.retry_failed===true
            if(prior&&!mayRetry){if(prior.content_hash!==content_hash)fail('이 상품·마켓에 기존 등록 요청이 있습니다. 결과를 확인하세요. 중복 신규 등록은 하지 않습니다.',409);if(['queued','preparing','submitted'].includes(prior.state))await this.store.insert('domestic_market_queue_v1:'+id,{key});items.push(publicJob(prior));continue}
            const snapshot_key=domesticPrefix(p.owner,'snapshots')+id+':'+content_hash,account_key=domesticPrefix(p.owner,'accounts')+target.account_id
            const snapshot={owner:p.owner,product:target.priced_product||current.product,product_id:current.id,product_revision:current.revision,product_hash:current.sha256,config:target.config,account_id:target.account_id,account_revision:target.account_revision,...(target.pricing?{pricing:target.pricing}:{})}
            const frozen=await this.store.insert(snapshot_key,{encrypted:protectYoutubeCredentials(snapshot,secret())});if(!frozen){const old=await this.store.get(snapshot_key);if(!old)fail('상품 원본 저장 확인 실패',503);const saved=readYoutubeCredentials(decode(old).encrypted,secret());if(domesticHash(saved)!==domesticHash(snapshot))fail('기존 등록 스냅샷과 다릅니다. 등록 이력을 확인하세요.',409)}
            const job={id,owner:p.owner,product_id:current.id,product_revision:current.revision,market:target.market,account_id:target.account_id,account_revision:target.account_revision,snapshot_key,account_key,content_hash,preview_hash:preview.preview_hash,state:'queued',attempt:(prior?.attempt||0)+1,external_id:null,channel_id:null,created_at:new Date().toISOString(),error_code:null}
            if(mayRetry)await this.store.insert(domesticPrefix(p.owner,'history')+id+':'+prior.attempt,prior)
            const saved=existing?await this.store.cas(existing,job):await this.store.insert(key,job);if(!saved){const previous=await this.store.get(key);if(!previous)fail('마켓 요청 저장 확인 실패',503);items.push(publicJob(decode(previous)));continue}
            await this.store.insert('domestic_market_queue_v1:'+id,{key});items.push(publicJob(job))
        }
        return{items}
    }
    async jobs(p:Principal){return{items:(await this.store.list(domesticPrefix(p.owner,'jobs'))).map(r=>publicJob(decode(r)))}}
    async cancelPending(p:Principal,id:string){if(!/^[a-f0-9]{64}$/.test(id))fail('등록 요청을 확인하세요.');const r=await this.store.get(domesticPrefix(p.owner,'jobs')+id);if(!r)fail('내 등록 요청을 찾지 못했습니다.',404);const v=decode(r);if(v.external_id)return{pending:false,accepted:true};if(['sending','needs_reconcile'].includes(v.state))return{pending:true};if(['queued','preparing'].includes(v.state))return{pending:!await this.store.cas(r,{...v,state:'cancelled',cancel_requested:true,lease_until:null})};return{pending:false}}
    async publicationReceipt(p:Principal,id:string){if(!/^[a-f0-9]{64}$/.test(id))fail('상품 등록 작업을 확인하세요.');const row=await this.store.get(domesticPrefix(p.owner,'jobs')+id);if(!row)fail('내 등록 작업을 찾지 못했습니다.',404);const job=decode(row);if(!job.external_id||!job.verified_at)return{ready:false,reason:'마켓 실제 등록 결과 확인 대기'};if(job.registration_expectation&&!job.registration_verification?.complete)return{ready:false,reason:'네이버 상세페이지·옵션·판매 조건 대조 확인 필요'};const account=await this.account(p,job.account_id),frozen=await this.store.get(job.snapshot_key);if(!frozen||account.value.revision!==job.account_revision)fail('등록 당시 계정·상품 버전을 확인하세요.',409);const source=readYoutubeCredentials(decode(frozen).encrypted,secret());return this.transport.publicationReceipt(job.market,credentials(account.value,p.owner),job.external_id,source.product)}
    async reconcile(p:Principal,b:any){
        if(!/^[a-f0-9]{64}$/.test(b.id||'')||!/^\d{1,25}$/.test(b.external_id||''))fail('등록 요청과 실제 마켓 상품번호를 확인하세요.')
        const row=await this.store.get(domesticPrefix(p.owner,'jobs')+b.id);if(!row)fail('내 마켓 등록 요청을 찾지 못했습니다.',404);const job=decode(row)
        if(job.state!=='needs_reconcile')fail('전송 결과 확인이 필요한 작업만 연결할 수 있습니다.',409)
        const{value}=await this.account(p,job.account_id);if(value.state!=='authenticated'||value.market!==job.market)fail('마켓 API 인증을 확인하세요.')
        const source=await this.store.get(job.snapshot_key);if(!source)fail('등록 당시 상품 원본을 찾지 못했습니다.',503);const frozen=readYoutubeCredentials(decode(source).encrypted,secret());if(frozen.owner!==p.owner)fail('내 등록 원본을 확인하세요.',403)
        const result=await this.transport.status(job.market,credentials(value,p.owner),b.external_id,frozen.product,job.registration_expectation),next={...job,...result,external_id:b.external_id,error_code:result.state==='needs_reconcile'?'registration_readback_mismatch':null,lease_until:null,reconciled_at:new Date().toISOString()}
        if(!await this.store.cas(row,next))fail('등록 상태가 변경됐습니다. 다시 조회하세요.',409)
        if(next.state!=='on_sale')await this.store.insert('domestic_market_queue_v1:'+job.id,{key:row.key});return{job:publicJob(next)}
    }
    async category(p:Principal,b:any){const{value}=await this.account(p,b.account_id);const data=await this.transport.category(value.market,credentials(value,p.owner),b.category_id);return{market:value.market,category:data}}
    async recommendProductCategory(p:Principal,product:CommerceProduct,marketName:unknown,accountId?:string){
        const market=domesticMarket(marketName),classification=classifyCommerceProduct(product),base={market,classification,candidates:[] as any[],selected_id:null as string|null,category:null as any,account_revision:null as number|null,method:'local_product_family'}
        if(market!=='naver'&&market!=='coupang')return{...base,state:'market_mapping_required',detail:DOMESTIC_MARKETS[market].note}
        if(!accountId)return{...base,state:'account_required',detail:'상품군 분류 완료. 실제 마켓 카테고리 번호는 판매자 API 연결 후 추천합니다.'}
        const{row,value}=await this.account(p,accountId);if(value.market!==market||value.state!=='authenticated')fail('선택 마켓의 API 인증을 먼저 확인하세요.',409)
        const values=credentials(value,p.owner);let candidates:any[]=[],selected_id:string|null=null,meta:any=null
        if(market==='naver'){
            const cacheKey=domesticPrefix(p.owner,'categorycache')+value.id+':'+value.revision,cached=await this.store.get(cacheKey),cache=cached?decode(cached):null
            let leaves=cache&&Date.now()-Date.parse(cache.fetched_at)<6*3600000?cache.leaves:null
            if(!leaves){leaves=await this.transport.naverCategories(values);const entry={fetched_at:new Date().toISOString(),leaves};if(cached)await this.store.cas(cached,entry);else await this.store.insert(cacheKey,entry)}
            candidates=rankNaverCategories(product,leaves)
            for(const c of candidates.slice(0,3)){const checked=await this.transport.category(market,values,c.id);if(checked.last===true){c.verified=true;c.category=checked}}
            candidates=candidates.filter(c=>c.verified)
            if(classification.state==='classified'&&candidates[0]?.score>=10&&(candidates.length===1||candidates[0].score-candidates[1].score>=4)){selected_id=candidates[0].id;meta=candidates[0].category}
        }else{
            const c=await this.transport.predictCoupangCategory(values,product)
            if(c){meta=await this.transport.category(market,values,c.id);if(Array.isArray(meta?.attributes)&&Array.isArray(meta?.noticeCategories)){candidates=[{...c,verified:true,category:meta}];selected_id=c.id}}
        }
        const refreshed=await this.store.get(row.key);if(!refreshed||decode(refreshed).revision!==value.revision||decode(refreshed).revoked_at)fail('카테고리 조회 중 계정 연결이 변경됐습니다.',409)
        return{...base,candidates,selected_id,category:meta,account_revision:value.revision,method:market==='naver'?'official_leaf_matching':'official_prediction',state:selected_id?'recommended':candidates.length?'review_required':'insufficient_information',detail:selected_id?'실제 카테고리 조회로 확인한 추천입니다. 등록 요약에서 최종 분류를 확인하세요.':'후보를 확인하거나 상품 설명을 보완하세요.'}
    }
    async recommendCategory(p:Principal,b:any){const current=await this.product(p,b.product_id);if(b.expected_product_revision!==current.revision)fail('상품 버전이 변경됐습니다. 다시 불러오세요.',409);const result=await this.recommendProductCategory(p,current.product,b.market,b.account_id),fresh=await this.product(p,b.product_id);if(fresh.revision!==current.revision)fail('카테고리 조회 중 상품 버전이 변경됐습니다. 다시 불러오세요.',409);return{...result,product_id:current.id,product_revision:current.revision}}
    async processOwned(p:Principal,id:string){if(!/^[a-f0-9]{64}$/.test(id))fail('등록 요청 ID를 확인하세요.');return this.process(domesticPrefix(p.owner,'jobs')+id)}
    async process(key:string){
        if(!/^domestic_market_v1:[a-f0-9]{64}:jobs:[a-f0-9]{64}$/.test(key))fail('마켓 작업 범위를 확인하세요.')
        let row=await this.store.get(key);if(!row)return null;let job=decode(row)
        if(job.state==='sending'&&Date.parse(job.lease_until)<Date.now()){const next={...job,state:'needs_reconcile',error_code:'create_result_unknown'};await this.store.cas(row,next);return publicJob(next)}
        if(job.state==='preparing'&&Date.parse(job.lease_until)<Date.now()){const next={...job,state:'queued',lease_until:null};const restored=await this.store.cas(row,next);if(!restored)return null;row=restored;job=next}
        if(!['queued','submitted','on_sale'].includes(job.state))return publicJob(job)
        if(job.lease_until&&Date.parse(job.lease_until)>Date.now())return publicJob(job)
        const claimed=await this.store.cas(row,{...job,state:job.external_id?job.state:'preparing',lease_until:new Date(Date.now()+180000).toISOString(),lease_id:randomUUID()});if(!claimed)return null;row=claimed;job=decode(row)
        const save=async(next:any)=>{const changed=await this.store.cas(row!,next);if(!changed)throw new DomesticTransportError('lease_changed');row=changed;job=next}
        try{
            const source=await this.store.get(job.snapshot_key),account=await this.store.get(job.account_key);if(!source||!account)throw new DomesticTransportError('source_or_account_missing')
            const frozen=readYoutubeCredentials(decode(source).encrypted,secret()),a=decode(account)
            if(domesticPrefix(frozen.owner,'jobs')+job.id!==key||a.id!==job.account_id||a.market!==job.market||a.revoked_at||a.state!=='authenticated'||a.revision!==job.account_revision)throw new DomesticTransportError('account_changed')
            const values=credentials(a,frozen.owner)
            if(!job.external_id){
                if(frozen.pricing){const policy=await loadAutopilotPolicy(this.store);if(!policy.enabled||policy.revision!==frozen.pricing.policy_revision||domesticHash(policy)!==frozen.pricing.policy_hash)throw new DomesticTransportError('pricing_policy_changed')}
                const identityGuard=await this.store.get(domesticPrefix(frozen.owner,'marketidentity')+frozen.product_id+':'+job.market),bound=await this.store.get(domesticPrefix(frozen.owner,'syncbindings')+frozen.product_id+':'+job.market)
                if(bound||identityGuard&&decode(identityGuard).mode==='binding')throw new DomesticTransportError('existing_listing_linked_no_create')
                const current=await this.product({owner:frozen.owner,external:false},frozen.product_id);if(current.revision!==frozen.product_revision||current.sha256!==frozen.product_hash)throw new DomesticTransportError('product_changed')
                if(job.market==='naver'){const duplicates=await this.transport.naverExisting(values,frozen.product);if(duplicates.length){await save({...job,state:'needs_reconcile',duplicate_candidates:duplicates,error_code:'existing_listing_remote_detected',lease_until:null});return publicJob(job)}}
                const prepared=await this.transport.prepare(frozen.product,frozen.config,values,{owner:frozen.owner})
                const refreshed=await this.store.get(job.account_key);if(!refreshed||decode(refreshed).revision!==a.revision||decode(refreshed).revoked_at)throw new DomesticTransportError('account_changed')
                await save({...job,state:'sending',...(job.market==='naver'?{registration_expectation:naverRegistrationExpected(prepared.payload)}:{})});const created=await this.transport.create(job.market,values,prepared)
                await save({...job,...created,state:'submitted',error_code:null})
            }
            const result=await this.transport.status(job.market,values,job.external_id,frozen.product,job.registration_expectation);await save({...job,...result,lease_until:null,error_code:result.state==='needs_reconcile'?'registration_readback_mismatch':null})
        }catch(e){
            const unknown=(e instanceof DomesticTransportError&&e.uncertain)||job.state==='sending';await save({...job,state:job.external_id?'submitted':unknown?'needs_reconcile':'failed',lease_until:null,error_code:safeError(e)})
        }
        return publicJob(job)
    }
}
export async function processDomesticMarketQueue(selection?:any[]){
    const db=supabaseAdmin,result=selection?{data:selection,error:null}:await db.from('global_settings').select('key,value').like('key','domestic_market_queue_v1:%').order('updated_at').limit(1).abortSignal(AbortSignal.timeout(10000));if(result.error)throw Error('국내 마켓 대기열 조회 실패')
    const service=new DomesticMarketService(),out=[]
    for(const entry of result.data||[]){try{const job=await service.process(JSON.parse(entry.value).key);out.push({id:job?.id,state:job?.state});if(!job||['failed','needs_reconcile','on_sale'].includes(job.state)){await db.from('global_settings').delete().eq('key',entry.key)}else await db.from('global_settings').update({updated_at:new Date().toISOString()}).eq('key',entry.key)}catch{out.push({state:'storage_retry'})}}
    return{processed:out}
}
