import {randomUUID} from 'node:crypto'
import {DomesticRecordStore,domesticHash,domesticPrefix,type DomesticStored} from './domesticMarketStore'
import {commerceProduct,saveCommerceProduct} from './stdCommerceIntegration'
import {protectYoutubeCredentials,readYoutubeCredentials} from './stdYoutubeChannelOAuth'
import {japanAccess,japanRate,readJapanOffer} from './japanProvider'
import {applyJapanPlan,defaultJapanPolicy,japanPlan,japanPolicy,japanSku,type JapanPolicy,type JapanPlan} from './japanInventory'

type Principal={owner:string;external:boolean}
const decode=(row:DomesticStored)=>JSON.parse(row.value)
const secret=()=>{const key=process.env.DOMESTIC_MARKET_ENCRYPTION_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;if(!key)throw Error('마켓 암호화 설정을 확인하세요.');return key}
const watchKey=(key:string)=>'japan_sync_watch_v1:'+domesticHash(key)
const io={read:commerceProduct,save:saveCommerceProduct,rate:japanRate,offer:readJapanOffer}
const stale=()=>{throw Error('상품 또는 동기화 설정이 변경됐습니다. 다시 조회하세요.')}
const safe=(e:any)=>/^[가-힣]/.test(e?.message||'')?e.message.slice(0,180):'공급처 조회 또는 원장 저장 실패'
export class JapanSyncService {
    constructor(private store=new DomesticRecordStore(),private port=io){}
    private async source(p:Principal,id:string){
        if(p.external)throw Error('AIR 로그인으로 이용하세요.')
        const current=await this.port.read(p,id),asin=japanSku(current.product)
        const key=domesticPrefix(p.owner,'jpsync')+current.id,row=await this.store.get(key)
        const value=row?decode(row):{revision:0,enabled:false,policy:defaultJapanPolicy(current.product),history:[]}
        return {current,asin,key,row,value}
    }
    async state(p:Principal,id:string){
        const {value:v,current,asin}=await this.source(p,id)
        return {revision:v.revision,productRevision:current.revision,asin,policy:v.policy,enabled:v.enabled,history:v.history,
            due:v.enabled?v.due:null,shared:japanAccess(p.owner).connected,savedKey:!!v.credentials,legacy:!current.product.facts.some((f:{field:string})=>f.field==='source_jp_fee')}
    }
    private credential(p:Principal,key:string,value:any,provided?:string){
        if(provided){
            if(typeof provided!=='string'||!/^[a-zA-Z0-9._~-]{8,256}$/.test(provided))throw Error('재고 조회 키 형식을 확인하세요.')
            return provided
        }
        if(value.credentials){
            const saved=readYoutubeCredentials(value.credentials,secret())
            if(saved.scope!==key)throw Error('저장된 조회 키의 소유자를 확인하세요.')
            return saved.apiKey as string
        }
        if(japanAccess(p.owner).connected)return process.env.AMAZON_JP_RAINFOREST_KEY!
        throw Error('Rainforest 재고 조회 키가 필요합니다.')
    }
    private async quote(p:Principal,s:Awaited<ReturnType<JapanSyncService['source']>>,policy:JapanPolicy,apiKey:string){
        const offer=await this.port.offer(p.owner,s.asin,apiKey,this.store)
        const rate=policy.dailyFx&&offer.yen?await this.port.rate():undefined
        if(rate&&!(Date.now()-Date.parse(rate.date)>=-86400000&&Date.now()-Date.parse(rate.date)<=7*86400000))throw Error('최신 ECB 기준일을 확인할 수 없습니다.')
        return japanPlan(s.current.product,policy,offer,rate)
    }
    private async idle(p:Principal,id:string){
        const row=await this.store.get(domesticPrefix(p.owner,'syncsettings')+id+':naver')
        if(!row)return
        const v=decode(row)
        if(v.active_id)throw Error('네이버 반영이 진행 중입니다. 완료 후 다시 시도하세요.')
        if(v.enabled&&v.pricing.price_source!=='catalog')throw Error('네이버 자동 모드의 판매가 기준을 상품원장으로 변경하세요.')
    }
    async preview(p:Principal,b:any){
        const s=await this.source(p,b.product_id)
        if(b.confirmed!==true||s.value.lease>Date.now())throw Error('조회 비용과 진행 상태를 확인하세요.')
        if(b.revision!==s.value.revision||b.productRevision!==s.current.revision)stale()
        if(!b.policy||typeof b.policy!=='object')throw Error('가격·재고 기준이 필요합니다.')
        const policy=japanPolicy(b.policy),apiKey=this.credential(p,s.key,s.value,b.providerKey)
        const plan=await this.quote(p,s,policy,apiKey)
        const token=randomUUID(),key=domesticPrefix(p.owner,'jpreview')+s.current.id,old=await this.store.get(key)
        const review={token,plan,policy,revision:s.value.revision,productRevision:s.current.revision,keyHash:domesticHash(apiKey),personal:!!(b.providerKey||s.value.credentials),expires:Date.now()+600000}
        if(!(old?await this.store.cas(old,review):await this.store.insert(key,review)))stale()
        return {plan,token,personal:review.personal}
    }
    async stop(p:Principal,b:any){
        const s=await this.source(p,b.product_id)
        if(!s.row||s.value.revision!==b.revision)stale()
        if(!await this.store.cas(s.row!,{...s.value,enabled:false,lease:0,credentials:null,revision:s.value.revision+1}))stale()
        return this.state(p,b.product_id)
    }
    async apply(p:Principal,b:any){
        const s=await this.source(p,b.product_id)
        const row=await this.store.get(domesticPrefix(p.owner,'jpreview')+s.current.id),r=row&&decode(row)
        if(!r||b.confirmed!==true||typeof b.enabled!=='boolean'||r.token!==b.token||r.expires<Date.now()||s.value.revision!==r.revision||s.current.revision!==r.productRevision||s.value.lease>Date.now())stale()
        const apiKey=this.credential(p,s.key,s.value,b.providerKey)
        if(domesticHash(apiKey)!==r.keyHash)stale()
        if(b.enabled&&(!r.plan.offer.seller||r.personal&&b.saveKey!==true))throw Error('자동 조회에는 판매자 확인과 개인 키 사용 시 암호화 저장 동의가 필요합니다.')
        if(r.plan.large&&b.allowChange!==true)throw Error('허용률 초과 가격을 별도로 확인하세요.')
        const credentials=b.enabled&&r.personal?protectYoutubeCredentials({scope:s.key,apiKey},secret()):null
        const next={...s.value,enabled:b.enabled,policy:r.policy,credentials,seller:r.plan.offer.seller,revision:s.value.revision+1,lease:Date.now()+300000}
        await this.idle(p,s.current.id)
        if(next.enabled){
            const key=watchKey(s.key)
            if(!await this.store.get(key))await this.store.insert(key,{owner:p.owner,id:s.current.id})
        }
        const locked=s.row?await this.store.cas(s.row,next):await this.store.insert(s.key,next)
        if(!locked)stale()
        await this.commit(p,s.current,locked!,r.plan)
        return this.state(p,b.product_id)
    }
    private async commit(p:Principal,current:any,locked:DomesticStored,plan:JapanPlan){
        const v=decode(locked)
        try{
            const next=applyJapanPlan(current.product,plan,v.policy)
            await this.idle(p,current.id)
            const check=await this.store.get(locked.key)
            if(check?.updated_at!==locked.updated_at)stale()
            const changed=domesticHash(current.product)!==domesticHash(next)
            const saved=changed?await this.port.save(p,{connection_id:current.connection_id,expected_revision:current.revision,product:next}):current
            await this.finish(locked,{state:changed?'updated':'same',plan},saved.revision)
        }catch(e){await this.finish(locked,{state:'held',message:safe(e)},current.revision,true);throw e}
    }
    private async finish(locked:DomesticStored,entry:any,productRevision:number,pause=false){
        const v=decode(locked),at=Date.now(),enabled=v.enabled&&!pause
        const next={...v,revision:v.revision+1,productRevision,enabled,lease:0,due:at+v.policy.hours*3600000,
            credentials:enabled?v.credentials:null,history:[{...entry,at},...v.history].slice(0,12)}
        if(!await this.store.cas(locked,next))stale()
    }
    async scheduled(pointer:DomesticStored){
        const {owner,id}=decode(pointer)
        if(!owner||!id)return 'invalid'
        const key=domesticPrefix(owner,'jpsync')+id
        if(pointer.key!==watchKey(key)||!await this.store.cas(pointer,{owner,id}))return 'busy'
        const row=await this.store.get(key),v=row&&decode(row)
        if(!row||!v.enabled||v.due>Date.now()||v.lease>Date.now())return 'idle'
        const locked=await this.store.cas(row,{...v,lease:Date.now()+300000})
        if(!locked)return 'busy'
        const p={owner,external:false}
        let current,plan
        try{
            const s=await this.source(p,id)
            current=s.current
            if(s.row?.updated_at!==locked.updated_at||current.revision!==v.productRevision)stale()
            await this.idle(p,id)
            const apiKey=this.credential(p,key,v)
            plan=await this.quote(p,s,v.policy,apiKey)
            if(plan.offer.seller&&v.seller!==plan.offer.seller)throw Error('아마존 판매자가 변경됐습니다. 다시 검토하세요.')
            if(plan.large)throw Error('가격 변동 허용률 초과 · 다시 검토하세요.')
        }catch(e){
            const message=safe(e)
            const pause=!!plan||/설정이 변경|판매가 기준|조회 키가 필요/.test(message)
            await this.finish(locked,{state:'held',message,plan},v.productRevision,pause)
            return 'held'
        }
        await this.commit(p,current,locked,plan)
        return 'processed'
    }
}
