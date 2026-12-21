import {randomUUID} from 'node:crypto'
import {DomesticRecordStore,domesticPrefix,domesticHash,type DomesticStored} from './domesticMarketStore'
import {canonicalCommerceUrl} from './commerceUrlProduct'
import {defaultAutopilotProfile,validateAutopilotProfile} from './commerceAutopilot'
import {loadAutopilotPolicy} from './commerceAutopilotPolicy'

type Principal={owner:string;external:boolean}
function fail(s:string,status=400):never{throw Object.assign(Error(s),{status})}
export function workflowUuid(owner:string,url:string,mode?:string){const h=domesticHash(mode==='market_only'?[owner.toLowerCase(),canonicalCommerceUrl(url),'market_only']:[owner.toLowerCase(),canonicalCommerceUrl(url)]);return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32)}
const key=(owner:string,kind:string,id='main')=>domesticPrefix(owner,kind)+id
const safe=(e:any)=>e?.name==='SocialRemoteError'?'플랫폼 연결 또는 접수 결과를 확인하세요.':e?.name==='ProductReadError'||/^[가-힣]/.test(e?.message||'')?String(e.message).slice(0,500):'연결 또는 상품 처리 중 일시 오류가 발생했습니다. 기존 접수 결과를 보존하고 다시 확인합니다.'
export class CommerceAutopilotService{
    constructor(public readonly store=new DomesticRecordStore(),private ports?:any){}
    private owner(p:Principal){if(p.external||!p.owner)fail('통합 판매는 AIR 로그인으로 이용하세요.',403);return p.owner.toLowerCase()}
    private async runtime(){if(!this.ports)this.ports=(await import('./commerceAutopilotRuntime')).autopilotRuntime(this.store);return this.ports}
    async profile(p:Principal){const owner=this.owner(p),r=await this.store.get(key(owner,'autopilotprofile'));return r?JSON.parse(r.value):defaultAutopilotProfile()}
    async saveProfile(p:Principal,b:any){const owner=this.owner(p),v=validateAutopilotProfile(b),r=await this.store.get(key(owner,'autopilotprofile')),old=r?JSON.parse(r.value):defaultAutopilotProfile();if(b.expected_revision!==old.revision)fail('통합 판매 설정이 변경됐습니다.',409);await(await this.runtime()).validateProfile(p,v);const next={...v,revision:old.revision+1};if(!(r?await this.store.cas(r,next):await this.store.insert(key(owner,'autopilotprofile'),next)))fail('통합 설정 저장이 충돌했습니다.',409);return next}
    async configuration(p:Principal){this.owner(p);const policy=await loadAutopilotPolicy(this.store);const{updated_by,...publicPolicy}=policy;return{profile:await this.profile(p),policy:publicPolicy,...await(await this.runtime()).configuration(p)}}
    async list(p:Principal){const owner=this.owner(p);return{items:(await this.store.list(domesticPrefix(owner,'autopilotjobs'),20)).map(r=>this.publicJob(JSON.parse(r.value)))}}
    async status(p:Principal,id:string){return this.publicJob(JSON.parse((await this.row(this.owner(p),id)).value))}
    private async row(owner:string,id:string):Promise<DomesticStored>{if(!/^[a-f0-9-]{36}$/.test(id))fail('통합 작업을 확인하세요.');const r=await this.store.get(key(owner,'autopilotjobs',id));if(!r)fail('내 통합 작업을 찾지 못했습니다.',404);return r}
    publicJob(j:any){const{owner,profile_snapshot,prepared,lease,lease_until,...v}=j;return v}
    async start(p:Principal,b:any){const owner=this.owner(p),url=canonicalCommerceUrl(b.url),profile=await this.profile(p),policy=await loadAutopilotPolicy(this.store)
        if(b.confirmed!==true||b.expected_profile_revision!==profile.revision||b.expected_policy_revision!==policy.revision)fail('URL과 최종 판매·제작·발행 설정을 확인하고 시작하세요.',409)
        if(b.execution_mode!==undefined&&!['market_only','commerce_and_video'].includes(b.execution_mode))fail('실행 범위를 확인하세요.');const mode=b.execution_mode||'commerce_and_video'
        const id=workflowUuid(owner,url,mode),k=key(owner,'autopilotjobs',id),old=await this.store.get(k);if(old){await this.pointer(owner,id);return{job:this.publicJob(JSON.parse(old.value)),reused:true}}
        const j={id,owner,url,execution_mode:mode,title:new URL(url).hostname,profile_snapshot:profile,profile_revision:profile.revision,policy_revision:policy.revision,state:'queued',revision:1,created_at:new Date().toISOString(),updated_at:new Date().toISOString(),issues:[],markets:[],posts:[],paid_voice_review:false,cancel_requested:false,video_request_id:randomUUID()}
        await this.pointer(owner,id);const saved=await this.store.insert(k,j);if(!saved)return{job:await this.status(p,id),reused:true};await this.pointer(owner,id);return{job:this.publicJob(j)}
    }
    async resume(p:Principal,b:any){const owner=this.owner(p),r=await this.row(owner,b.id),j=JSON.parse(r.value),profile=await this.profile(p),policy=await loadAutopilotPolicy(this.store)
        if(b.confirmed!==true||b.expected_revision!==j.revision||b.expected_profile_revision!==profile.revision||b.expected_policy_revision!==policy.revision)fail('작업과 최종 설정을 다시 확인하세요.',409)
        if(j.lease_until>Date.now())fail('진행 중인 단계가 끝난 뒤 다시 확인하세요.',409)
        if(j.state==='completed')return{job:this.publicJob(j)}
        if((j.markets.length||j.video)&& (j.profile_revision!==profile.revision||j.policy_revision!==policy.revision))fail('이미 접수한 마켓·영상은 기존 설정으로 조회해야 합니다. 기존 설정 복구 또는 개별 결과 관리가 필요합니다.',409)
        const next={...j,profile_snapshot:profile,profile_revision:profile.revision,policy_revision:policy.revision,prepared:j.markets.length||j.video?j.prepared:undefined,source_retry:j.product_id?j.source_retry||0:(j.source_retry||0)+1,state:'queued',issues:[],due_at:0,attempts:0,revision:j.revision+1};if(!await this.store.cas(r,next))fail('작업 상태가 변경됐습니다.',409);await this.pointer(owner,j.id);return{job:this.publicJob(next)}
    }
    async platformConfirmed(p:Principal,id:string){const owner=this.owner(p),r=await this.row(owner,id),j=JSON.parse(r.value);if(j.state!=='action_required'||j.cancel_requested)return;if(await this.store.cas(r,{...j,state:'publishing',due_at:0,revision:j.revision+1}))await this.pointer(owner,id)}
    async cancel(p:Principal,b:any){const owner=this.owner(p),r=await this.row(owner,b.id),j=JSON.parse(r.value);if(b.expected_revision!==j.revision||j.state==='completed')fail('취소할 최신 작업 상태를 확인하세요.',409);const next={...j,cancel_requested:true,state:'cancelling',revision:j.revision+1};if(!await this.store.cas(r,next))fail('작업 상태가 변경됐습니다.',409);await this.pointer(owner,j.id);return{job:this.publicJob(next)}}
    private async pointer(owner:string,id:string){const k='commerce_autopilot_queue_v1:'+domesticHash([owner,id]),r=await this.store.get(k),v={owner,id};if(r)await this.store.cas(r,v);else await this.store.insert(k,v)}
    async tick(p:Principal,id:string){const owner=this.owner(p),runtime=await this.runtime();let row=await this.row(owner,id),j=JSON.parse(row.value)
        if(j.lease_until>Date.now()||j.due_at>Date.now())return{job:this.publicJob(j)}
        if(j.state==='completed'){await runtime.notify(j);return{job:this.publicJob(j)}}
        if(['needs_input','action_required','cancelled'].includes(j.state))return{job:this.publicJob(j)}
        const lease=randomUUID(),locked=await this.store.cas(row,{...j,lease,lease_until:Date.now()+240000,revision:j.revision+1});if(!locked)return{busy:true};row=locked;j=JSON.parse(row.value)
        const save=async(patch:any)=>{const next={...j,...patch,revision:j.revision+1,updated_at:new Date().toISOString()},saved=await this.store.cas(row,next);if(!saved)fail('통합 작업 상태가 변경됐습니다.',409);row=saved;j=next}
        const check=async()=>{const current=JSON.parse((await this.row(owner,id)).value);if(current.lease!==lease)fail('작업 임대가 변경됐습니다.',409);if(current.cancel_requested&&!j.cancel_requested){j={...j,...current};row=await this.row(owner,id)}return!j.cancel_requested}
        try{
            if(!await check()){const result=await runtime.cancel(p,j);await save({state:result.pending?'cancelling':'cancelled',issues:result.issues||[]});return{job:this.publicJob(j)}}
            if(!j.product_id){await save({state:'analyzing'});const imported=await runtime.import(p,j);await save(imported)}
            const profile=await this.profile(p),policy=await loadAutopilotPolicy(this.store)
            if(profile.revision!==j.profile_revision||policy.revision!==j.policy_revision||!profile.enabled||!policy.enabled){await save({state:'needs_input',issues:['관리자 마진 정책과 내 판매자·기준 상품·제작 설정을 저장하고 최신 설정으로 다시 시작하세요.']});await runtime.notify(j);return{job:this.publicJob(j)}}
            if(!j.prepared){const prepared=await runtime.prepare(p,j,profile,policy);if(prepared.issues.length){await save({state:'needs_input',issues:prepared.issues,pricing:prepared.pricing});await runtime.notify(j);return{job:this.publicJob(j)}}await save({prepared,state:'starting',pricing:prepared.pricing,product_revision:prepared.product_revision})}
            // Each branch has stable source/version-bound identifiers before it can write.
            if(!j.markets.length||j.execution_mode!=='market_only'&&!j.video){if(!await check())return{job:this.publicJob(j)}
                const results=await Promise.allSettled([j.markets.length?Promise.resolve(j.markets):runtime.startMarkets(p,j),j.execution_mode==='market_only'?Promise.resolve(null):j.video?Promise.resolve(j.video):runtime.startVideo(p,j)])
                await save({markets:results[0].status==='fulfilled'?results[0].value:j.markets,video:results[1].status==='fulfilled'?results[1].value:j.video,state:'running',issues:results.filter(r=>r.status==='rejected').map((r:any)=>safe(r.reason))})
                if(j.issues.length){await save({state:'needs_input'});await runtime.notify(j);return{job:this.publicJob(j)}}
            }
            const results=await runtime.progress(p,j);await save(results)
            if(j.state==='completed'||j.state==='action_required'||j.state==='needs_input')await runtime.notify(j)
        }catch(e:any){const needs=e?.name==='ProductReadError';await save({state:needs?'needs_input':'retry_wait',issues:[safe(e)],attempts:(j.attempts||0)+1,due_at:Date.now()+Math.min(3600000,30000*2**Math.min(j.attempts||0,7))});if(needs)await runtime.notify(j)}
        finally{const fresh=await this.row(owner,id),v=JSON.parse(fresh.value);if(v.lease===lease)await this.store.cas(fresh,{...v,lease:null,lease_until:0})}
        return{job:await this.status(p,id)}
    }
}
