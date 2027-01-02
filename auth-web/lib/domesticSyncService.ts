import {domeIssues} from './domemeProduct'
import {randomUUID} from 'node:crypto'
import {commerceProduct} from './stdCommerceIntegration'
import {commerceUuid} from './commerceCatalog'
import {DomesticMarketService} from './domesticMarketService'
import {DomesticMarketTransport,DomesticTransportError} from './domesticMarketTransport'
import {DomesticRecordStore,domesticPrefix,domesticHash,type DomesticStored} from './domesticMarketStore'
import {inventoryId,inventoryActions,actionValue,type InventorySnapshot,type InventoryDesired} from './domesticInventory'
import {emptyCommercePricing,validatedCommercePricing,quoteCommercePricing} from './commercePricing'
import {supabaseAdmin} from './supabaseAdmin'

type Principal={owner:string;external:boolean;connection_id?:string}
const decode=(r:DomesticStored)=>JSON.parse(r.value),terminal=['completed','needs_review','cancelled','stale','failed']
function fail(message:string,status=400):never{throw Object.assign(Error(message),{status})}
const safe=(e:any)=>e instanceof DomesticTransportError?e.code:/^[가-힣]/.test(e?.message||'')?e.message.slice(0,350):'동기화 자료·연결을 확인하세요.'
const identity=(r:InventorySnapshot)=>domesticHash({market:r.market,external_id:r.external_id,kind:r.kind,rows:r.rows.map(v=>({variant_id:v.variant_id,sku:v.sku,remote_id:v.remote_id,usable:v.usable}))})
const same=(a:any,b:any)=>domesticHash(a)===domesticHash(b)
function publicJob(j:any){const{owner,actions,remote,fields,desired,...rest}=j;return{...rest,action_count:actions?.length||0,voice_generation:false,video_generation:false}}

export class DomesticSyncService{
    constructor(private readonly store=new DomesticRecordStore(),private readonly transport=new DomesticMarketTransport(),private readonly product=commerceProduct,private readonly domestic=new DomesticMarketService(store,transport,product)){}
    private key(p:Principal,kind:string,id:string){return domesticPrefix(p.owner,kind)+id}
    private market(v:any):'naver'|'coupang'{if(!['naver','coupang'].includes(v))fail('네이버·쿠팡 동기화만 지원합니다.');return v}
    private async source(p:Principal,b:any){if(p.external)fail('동기화 설정은 AIR 로그인으로 이용하세요.',403);const market=this.market(b.market),current=await this.product(p,b.product_id);if(market!=='naver'&&current.product.external_id?.startsWith('amazon-jp-'))fail('일본 아마존 상품 동기화는 네이버 전용입니다.');if(current.product.variants.length>20)fail('현재 동기화는 상품당 최대 20개 SKU를 지원합니다.');const suffix=current.id+':'+market,row=await this.store.get(this.key(p,'syncsettings',suffix)),value=row?decode(row):{product_id:current.id,market,revision:0,pricing:emptyCommercePricing(current.product),enabled:false,active_id:null,last_source:null,pause_reason:null};const br=await this.store.get(this.key(p,'syncbindings',suffix));return{current,market,suffix,row,value,binding:br?decode(br):null}}
    private async saveSettings(p:Principal,s:any,next:any){const saved=s.row?await this.store.cas(s.row,next):await this.store.insert(this.key(p,'syncsettings',s.suffix),next);if(!saved)fail('동기화 설정이 먼저 변경됐습니다. 다시 확인하세요.',409);return saved}
    async state(p:Principal,b:any){const s=await this.source(p,b),oldJobs=(await this.domestic.jobs(p)).items.filter((j:any)=>j.product_id===s.current.id&&j.market===s.market&&j.external_id),jobs=(await this.store.list(this.key(p,'syncjobs',''),20)).map(decode).filter(j=>j.product_id===s.current.id&&j.market===s.market).map(publicJob),pricing={...s.value.pricing,costs:s.current.product.variants.map((v:any)=>({variant_id:v.id,purchase_cost:s.value.pricing.costs.find((c:any)=>c.variant_id===v.id)?.purchase_cost||''}))};return{...s.value,pricing,product_revision:s.current.revision,product:s.current.product,binding:s.binding,registration:oldJobs[0]||null,quote:quoteCommercePricing(s.current.product,pricing),jobs}}
    async configure(p:Principal,b:any){const s=await this.source(p,b);if(b.expected_revision!==s.value.revision||b.expected_product_revision!==s.current.revision)fail('상품·동기화 설정 버전이 변경됐습니다.',409);if(typeof b.enabled!=='boolean'||b.confirmed!==true)fail('자동 동기화와 계산 설정을 확인하세요.');const pricing=validatedCommercePricing(b.pricing,s.current.product)
        if(b.enabled&&s.current.product.external_id?.startsWith('amazon-jp-')&&(s.market!=='naver'||pricing.price_source!=='catalog'))fail('일본 아마존 자동 동기화는 네이버 상품원장 판매가만 지원합니다.')
        if(b.enabled){if(!s.binding||!s.value.last_source)fail('기존 상품 연결과 첫 동기화 검증을 완료한 뒤 자동 모드를 켜세요.');await this.domestic.inventoryAccess(p,s.binding.account_id,s.market);this.desired(s.current,pricing)}
        const next={...s.value,pricing,enabled:b.enabled,revision:s.value.revision+1,pause_reason:null};await this.saveSettings(p,s,next)
        if(next.enabled)await this.pointer('domestic_sync_watch_v1:',p,s.suffix,{product_id:s.current.id,market:s.market});return this.state(p,b)
    }
    async quote(p:Principal,b:any){const s=await this.source(p,b);if(b.expected_product_revision!==s.current.revision)fail('상품 버전이 변경됐습니다.',409);return quoteCommercePricing(s.current.product,validatedCommercePricing(b.pricing,s.current.product))}
    private desired(current:any,pricing:any):InventoryDesired[]{const quote=quoteCommercePricing(current.product,pricing);if(pricing.price_source==='target_margin'&&!quote.ready)fail('목표 마진 계산의 누락·범위 오류를 먼저 보완하세요.');const desired=current.product.variants.map((v:any)=>{const price=pricing.price_source==='target_margin'?quote.rows.find(q=>q.variant_id===v.id)!.desired_price:Number(v.price);if(v.currency!=='KRW'||v.price===null||!Number.isSafeInteger(price)||price!<1||price!>999999990||!Number.isSafeInteger(v.stock)||v.stock===null||v.stock<0||v.stock>99999999)fail('SKU별 원화 정수 판매가와 0 이상의 실제 재고를 확인하세요.');if(pricing.min_price&&price!<Number(pricing.min_price)||pricing.max_price&&price!>Number(pricing.max_price))fail('판매가가 설정한 최저·최고 가격 범위를 벗어납니다.');return{variant_id:v.id,sku:v.sku,price:price!,stock:v.stock}});const issues=domeIssues(current.product,desired);if(issues.length)fail(issues.join(' · '));return desired}
    private async pointer(prefix:string,p:Principal,id:string,more:any){const key=prefix+domesticHash(p.owner+':'+id),old=await this.store.get(key),v={owner:p.owner,...more,token:randomUUID()};if(old)await this.store.cas(old,v);else await this.store.insert(key,v)}
    async link(p:Principal,b:any){const s=await this.source(p,b);if(s.value.revision!==b.expected_revision||s.current.revision!==b.expected_product_revision||b.confirmed!==true)fail('최신 상품·기존 판매글 번호를 확인하세요.',409);if(s.value.active_id)fail('진행 중인 동기화 결과를 먼저 확인하세요.',409)
        const external=inventoryId(b.external_id);if(!commerceUuid(b.account_id))fail('판매자 계정을 선택하세요.');if(s.binding&&(s.binding.external_id!==external||s.binding.account_id!==b.account_id))fail('이미 다른 기존 판매글이 연결돼 있습니다. 중복 연결하지 않습니다.',409)
        const registration=(await this.domestic.jobs(p)).items.find((j:any)=>j.product_id===s.current.id&&j.market===s.market&&j.account_id===b.account_id);if(registration&&(!registration.external_id||registration.external_id!==external))fail('기존 등록 작업의 실제 상품번호·상태를 먼저 확인하세요.',409)
        const access=await this.domestic.inventoryAccess(p,b.account_id,s.market),remote=await this.transport.inventory(s.market,access.values,external,s.current.product),fresh=await this.source(p,b),again=await this.domestic.inventoryAccess(p,b.account_id,s.market)
        if(fresh.current.revision!==s.current.revision||fresh.value.revision!==s.value.revision||again.revision!==access.revision)fail('상품·계정·설정이 조회 중 변경됐습니다.',409)
        const identityKey=this.key(p,'marketidentity',s.suffix),identityClaim=await this.store.insert(identityKey,{mode:'binding',account_id:b.account_id,external_id:external}),identityRow=identityClaim||await this.store.get(identityKey)
        if(!identityRow)fail('마켓 상품 연결 확인 실패',503);const identityValue=decode(identityRow)
        if(identityValue.account_id!==b.account_id||identityValue.mode==='binding'&&identityValue.external_id!==external||identityValue.mode==='registration'&&registration?.external_id!==external)fail('다른 등록·연결 작업이 먼저 접수됐습니다. 기존 결과를 확인하세요.',409)
        const claimKey=this.key(p,'syncclaims',domesticHash(b.account_id+':'+s.market+':'+external)),claim=await this.store.get(claimKey);if(claim&&decode(claim).product_id!==s.current.id)fail('이 마켓 상품번호는 이미 다른 원장 상품에 연결돼 있습니다.',409)
        if(!claim&&!await this.store.insert(claimKey,{product_id:s.current.id})){const raced=await this.store.get(claimKey);if(!raced||decode(raced).product_id!==s.current.id)fail('마켓 상품번호가 먼저 연결됐습니다.',409)}
        const bindingKey=this.key(p,'syncbindings',s.suffix),before=await this.store.get(bindingKey),binding={product_id:s.current.id,market:s.market,account_id:b.account_id,external_id:external,identity:identity(remote),verified_at:new Date().toISOString(),revision:(before?decode(before).revision:0)+1}
        if(before){const prev=decode(before);if(prev.account_id!==binding.account_id||prev.external_id!==binding.external_id)fail('기존 연결이 변경됐습니다.',409);if(!await this.store.cas(before,binding))fail('기존 연결 버전이 변경됐습니다.',409)}else if(!await this.store.insert(bindingKey,binding))fail('기존 연결이 먼저 저장됐습니다.',409)
        await this.saveSettings(p,fresh,{...s.value,revision:s.value.revision+1,enabled:false,pause_reason:null,last_source:null});return this.state(p,b)
    }
    async preview(p:Principal,b:any,automatic=false){const s=await this.source(p,b),desired=this.desired(s.current,s.value.pricing),issues:string[]=[],fields:Record<string,{price:boolean;stock:boolean}>={}
        for(const d of desired){const old=s.value.last_source?.find((v:any)=>v.variant_id===d.variant_id&&v.sku===d.sku);fields[d.variant_id]={price:!automatic||!old||old.price!==d.price,stock:!automatic||!old||old.stock!==d.stock};if(s.market==='coupang'&&(d.price<10||d.price%10))issues.push(d.sku+': 쿠팡 가격은 10원 단위여야 합니다.')}
        if(!s.binding)issues.push('기존 마켓 상품번호와 SKU를 먼저 조회·연결하세요.')
        if(s.value.active_id)issues.push('진행 중인 동기화 결과를 먼저 확인하세요.')
        let remote:InventorySnapshot|null=null,access:any=null,actions:any[]=[]
        if(s.binding){access=await this.domestic.inventoryAccess(p,s.binding.account_id,s.market);remote=await this.transport.inventory(s.market,access.values,s.binding.external_id,s.current.product);if(identity(remote)!==s.binding.identity)issues.push('마켓 SKU·옵션 ID·사용 여부가 변경됐습니다. 기존 상품 연결을 재검증하세요.');else {
            if(automatic&&s.market==='naver'&&s.current.product.external_id?.startsWith('amazon-jp-')){
                if(s.value.pricing.price_source!=='catalog')fail('일본 아마존은 상품원장 판매가를 선택하세요.')
                const increase=s.current.product.facts.some((f:any)=>f.field==='source_jp_restock'&&f.value==='allowed')
                for(const row of remote.rows){
                    const d=desired.find(d=>d.variant_id===row.variant_id)!
                    if(d.stock>row.stock&&!increase)fields[d.variant_id].stock=false
                    if(d.stock>row.stock&&remote.status!=='SALE'&&remote.status!=='OUTOFSTOCK')fields[d.variant_id].stock=false
                }
            }
            actions=inventoryActions(remote,desired,fields)
        }}
        const plan={id:randomUUID(),product_id:s.current.id,market:s.market,product_revision:s.current.revision,product_hash:s.current.sha256,settings_revision:s.value.revision,binding_revision:s.binding?.revision,account_revision:access?.revision,external_id:s.binding?.external_id,account_id:s.binding?.account_id,remote,desired,fields,actions,automatic,created_at:new Date().toISOString(),expires_at:new Date(Date.now()+10*60000).toISOString()},preview_hash=domesticHash(plan)
        if(!issues.length)await this.store.insert(this.key(p,'syncreviews',preview_hash),plan)
        return{preview_hash,ready:!issues.length,issues,product_id:s.current.id,product_revision:s.current.revision,settings_revision:s.value.revision,market:s.market,external_id:plan.external_id,rows:desired.map(d=>{const r=remote?.rows.find(r=>r.variant_id===d.variant_id);return{...d,before:r||null,fields:fields[d.variant_id],desired_state:d.stock===0?'품절':r&&!r.on_sale&&remote?.status!=='OUTOFSTOCK'?'기존 판매중지 유지':'재고 있음'}}),actions:actions.map(a=>({kind:a.kind,remote_id:a.remote_id,before:a.before,after:a.after})),automatic,voice_generation:false,video_generation:false}
    }
    async start(p:Principal,b:any){if(b.confirmed!==true||!/^[a-f0-9]{64}$/.test(b.expected_preview_hash||''))fail('가격·재고 변경 요약을 확인하세요.');const review=await this.store.get(this.key(p,'syncreviews',b.expected_preview_hash));if(!review)fail('내 변경 요약을 찾지 못했습니다.',404);const plan=decode(review),s=await this.source(p,plan),id=b.expected_preview_hash,key=this.key(p,'syncjobs',id),prior=await this.store.get(key)
        if(prior&&terminal.includes(decode(prior).state))return{job:await this.finish(p,decode(prior))}
        if(prior&&s.value.active_id===id){await this.pointer('domestic_sync_queue_v1:',p,id,{id});return{job:publicJob(decode(prior))}}
        if(Date.parse(plan.expires_at)<Date.now()||s.current.revision!==plan.product_revision||s.current.sha256!==plan.product_hash||s.value.revision!==plan.settings_revision||s.binding?.revision!==plan.binding_revision)fail('상품·설정·연결이 변경됐습니다. 요약을 갱신하세요.',409)
        if(s.value.active_id)fail('진행 중인 동기화가 있습니다.',409)
        const job=prior?decode(prior):{...plan,id,owner:p.owner,state:'queued',cursor:0,events:[],read_retries:0,lease_until:null,created_at:new Date().toISOString()};if(!prior)await this.store.insert(key,job)
        await this.saveSettings(p,s,{...s.value,active_id:id,pause_reason:null});await this.pointer('domestic_sync_queue_v1:',p,id,{id});return{job:publicJob(job)}
    }
    async cancel(p:Principal,b:any){const s=await this.source(p,b);if(b.expected_revision!==s.value.revision)fail('동기화 버전이 변경됐습니다.',409);await this.saveSettings(p,s,{...s.value,enabled:false,revision:s.value.revision+1,pause_reason:'사용자가 자동 동기화를 중지했습니다.'});return this.state(p,b)}
    private async finish(p:Principal,job:any){const s=await this.source(p,job);if(s.value.active_id===job.id){const completed=job.state==='completed'&&s.value.revision===job.settings_revision,next={...s.value,active_id:null,...(completed?{last_source:job.desired,last_product_revision:job.product_revision,last_synced_at:new Date().toISOString(),pause_reason:null}:{pause_reason:job.error||'동기화 결과를 확인하세요.'})};await this.saveSettings(p,s,next)}return publicJob(job)}
    async process(p:Principal,id:string){if(!/^[a-f0-9]{64}$/.test(id))fail('동기화 요청 번호를 확인하세요.');let row=await this.store.get(this.key(p,'syncjobs',id));if(!row)fail('내 동기화 요청을 찾지 못했습니다.',404);let job=decode(row)
        if(terminal.includes(job.state))return this.finish(p,job)
        if(job.lease_until&&Date.parse(job.lease_until)>Date.now()||job.next_try_at&&Date.parse(job.next_try_at)>Date.now())return publicJob(job)
        const claimed=await this.store.cas(row,{...job,lease_until:new Date(Date.now()+360000).toISOString(),lease_id:randomUUID()});if(!claimed)return publicJob(job);row=claimed;job=decode(row)
        const save=async(next:any)=>{const saved=await this.store.cas(row!,next);if(!saved)fail('동기화 작업 임대가 변경됐습니다.',409);row=saved;job=next}
        try{
            const s=await this.source(p,job);if(s.value.active_id!==id||s.value.revision!==job.settings_revision) {await save({...job,state:'cancelled',error:'설정 변경 또는 중지로 남은 동작을 취소했습니다.',lease_until:null});return this.finish(p,job)}
            if(s.current.revision!==job.product_revision||s.current.sha256!==job.product_hash||s.binding?.revision!==job.binding_revision){await save({...job,state:'stale',error:'상품·연결이 변경됐습니다. 새 요약을 확인하세요.',lease_until:null});return this.finish(p,job)}
            const access=await this.domestic.inventoryAccess(p,job.account_id,job.market);if(access.revision!==job.account_revision)throw Error('판매자 계정 버전이 변경됐습니다.')
            const a=job.actions[job.cursor],remote=await this.transport.inventory(job.market,access.values,job.external_id,s.current.product);if(identity(remote)!==s.binding.identity)throw Error('마켓 SKU·옵션 연결이 변경됐습니다.')
            if(!a){await save({...job,state:'completed',verified_at:new Date().toISOString(),lease_until:null});return this.finish(p,job)}
            let value=actionValue(remote,a)
            if(!same(value,a.after)){
                if(['sending','verify_unknown','verifying'].includes(job.state))throw Error('이전 변경 응답이 불확실하고 재조회 값이 다릅니다. 주문·외부 수정을 확인한 뒤 새 요약으로 진행하세요.')
                if(!same(value,a.before))throw Error('요약 이후 마켓 값이 바뀌었습니다. 주문·외부 수정을 덮어쓰지 않았습니다.')
                const fresh=await this.source(p,job),freshAccess=await this.domestic.inventoryAccess(p,job.account_id,job.market);if(fresh.current.revision!==job.product_revision||fresh.value.revision!==job.settings_revision||fresh.binding?.revision!==job.binding_revision||freshAccess.revision!==job.account_revision)throw Error('전송 전 상품·계정·설정이 변경됐습니다.')
                await save({...job,state:'sending',next_try_at:null});await this.transport.changeInventory(remote,a,access.values);await save({...job,state:'verifying'})
                const actual=await this.transport.inventory(job.market,access.values,job.external_id,s.current.product);if(identity(actual)!==s.binding.identity)throw Error('변경 후 SKU 연결이 달라졌습니다.');value=actionValue(actual,a);if(!same(value,a.after))throw Error('변경 후 실제 값이 목표와 다릅니다. 주문·반영 지연·마켓 오류를 확인하세요.')
            }
            await save({...job,state:job.cursor+1===job.actions.length?'completed':'queued',cursor:job.cursor+1,events:[...job.events,{action_id:a.id,kind:a.kind,remote_id:a.remote_id,actual:value,verified_at:new Date().toISOString()}],read_retries:0,lease_until:null,next_try_at:null,error:null,verified_at:new Date().toISOString()});return job.state==='completed'?this.finish(p,job):publicJob(job)
        }catch(e){
            if((e as any)?.status===409)throw e
            const sent=['sending','verifying','verify_unknown'].includes(job.state),readFailure=e instanceof DomesticTransportError&&(['connection_or_timeout','http_429','http_500','http_502','http_503','http_504'].includes(e.code)||sent&&['invalid_response','empty_response'].includes(e.code)),retries=(job.read_retries||0)+1,retry=readFailure&&retries<=5
            await save({...job,state:retry?(sent?'verify_unknown':'queued'):'needs_review',error:safe(e),read_retries:retries,lease_until:null,next_try_at:retry?new Date(Date.now()+Math.min(900000,30000*2**(retries-1))).toISOString():null});return retry?publicJob(job):this.finish(p,job)
        }
    }
    async automatic(p:Principal,b:any){const s=await this.source(p,b);if(!s.value.enabled)return{state:'disabled'};if(s.value.active_id||s.value.pause_reason)return{state:'idle'};try{const desired=this.desired(s.current,s.value.pricing);if(same(desired,s.value.last_source))return{state:'source_unchanged'};const preview=await this.preview(p,b,true);if(!preview.ready)throw Error(preview.issues.join(' · '));return(await this.start(p,{confirmed:true,expected_preview_hash:preview.preview_hash})).job}catch(e){await this.saveSettings(p,s,{...s.value,pause_reason:safe(e)});return{state:'needs_review'}}}
}
export async function processDomesticSyncQueue(selection?:Record<string,any[]>){const out:any[]=[],db=supabaseAdmin,service=new DomesticSyncService()
    for(const prefix of ['domestic_sync_queue_v1:','domestic_sync_watch_v1:']){
        const q=selection?.[prefix]?{data:selection[prefix],error:null}:await db.from('global_settings').select('key,value').like('key',prefix+'%').order('updated_at').limit(1).abortSignal(AbortSignal.timeout(10000));if(q.error)throw Error('가격·재고 동기화 대기열 조회 실패')
        for(const row of q.data||[]){let remove=false;try{const v=JSON.parse(row.value),p={owner:v.owner,external:false},r=prefix==='domestic_sync_queue_v1:'?await service.process(p,v.id):await service.automatic(p,v);out.push({state:r.state});remove=prefix==='domestic_sync_queue_v1:'?terminal.includes(r.state):r.state==='disabled'}catch{out.push({state:'storage_retry'})}const action=remove?db.from('global_settings').delete():db.from('global_settings').update({updated_at:new Date().toISOString()});await action.eq('key',row.key).eq('value',row.value).abortSignal(AbortSignal.timeout(10000))}
    }return{processed:out}}
