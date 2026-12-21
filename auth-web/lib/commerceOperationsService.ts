import {randomUUID} from 'node:crypto'
import {supabaseAdmin} from './supabaseAdmin'
import {commerceConnection} from './stdCommerceIntegration'
import {commerceUuid} from './commerceCatalog'
import {DomesticRecordStore,domesticPrefix,domesticHash,type DomesticStored} from './domesticMarketStore'
import {DomesticMarketService} from './domesticMarketService'
import {DOMESTIC_MARKETS,domesticMarket,domesticListingIssues} from './domesticMarketCatalog'
import {shippingTemplate,marketFailureHelp} from './commerceOperations'

type Principal={owner:string;external:boolean;connection_id?:string}
const decode=(r:DomesticStored)=>JSON.parse(r.value)
function fail(message:string,status=400):never{throw Object.assign(Error(message),{status})}
async function read(q:any){const r=await q.abortSignal(AbortSignal.timeout(15000));if(r.error)fail('상품 운영 목록 조회 실패',503);return r.data||[]}
export type OperationsPort={connection:typeof commerceConnection;page:(p:Principal,c:string,b:any)=>Promise<any[]>;versions:(rows:any[])=>Promise<any[]>}
const port:OperationsPort={connection:commerceConnection,page:async(p,c,b)=>{let q=supabaseAdmin.from('std_commerce_products').select('id,external_id,name,revision,updated_at').eq('owner_email',p.owner).eq('connection_id',c);if(b.search)q=q.ilike(b.field,'%'+b.search.replace(/[\\%_]/g,(s:string)=>'\\'+s)+'%');return read(q.order('updated_at',{ascending:false}).order('id',{ascending:false}).range(b.page*25,b.page*25+25))},versions:async rows=>rows.length?read(supabaseAdmin.from('std_commerce_product_versions').select('product_id,revision,snapshot').in('product_id',rows.map(r=>r.id)).or(rows.map(r=>'and(product_id.eq.'+r.id+',revision.eq.'+r.revision+')').join(',')).limit(25)):[]}
export class CommerceOperationsService{
    constructor(private readonly store=new DomesticRecordStore(),private readonly catalog:OperationsPort=port,private readonly domestic=new DomesticMarketService()){}
    private own(p:Principal){if(p.external)fail('상품 운영은 AIR 로그인으로 이용하세요.',403)}
    async list(p:Principal,b:any){this.own(p);await this.catalog.connection(p,b.connection_id);const page=Number(b.page??0),search=String(b.search||'').trim(),field=b.field||'name';if(!Number.isSafeInteger(page)||page<0||page>10000||search.length>100||!['name','external_id'].includes(field))fail('상품 목록 검색 범위를 확인하세요.')
        const rows=await this.catalog.page(p,b.connection_id,{page,search,field}),items=rows.slice(0,25);if(items.some(r=>!commerceUuid(r.id)||!Number.isSafeInteger(r.revision)))fail('상품 목록 자료를 확인하세요.',503)
        const markets=Object.keys(DOMESTIC_MARKETS),key=(kind:string,id:string,m:string)=>domesticPrefix(p.owner,kind)+id+':'+m
        const values=await Promise.allSettled([this.catalog.versions(items),this.store.many(items.flatMap(r=>markets.map(m=>key('listings',r.id,m)))),this.store.many(items.flatMap(r=>markets.map(m=>key('syncbindings',r.id,m)))),this.domestic.accounts(p)])
        for(const v of values)if(v.status==='rejected')throw v.reason
        const versions=(values[0] as PromiseFulfilledResult<any[]>).value,listings=(values[1] as PromiseFulfilledResult<DomesticStored[]>).value,bindings=(values[2] as PromiseFulfilledResult<DomesticStored[]>).value,accounts=(values[3] as PromiseFulfilledResult<any>).value.items
        const map=new Map([...listings,...bindings].map(r=>[r.key,decode(r)])),jobKeys=[...new Set(items.flatMap(r=>markets.flatMap(m=>{const a=map.get(key('listings',r.id,m))?.account_id,ba=map.get(key('syncbindings',r.id,m))?.account_id;return[a,ba].filter(commerceUuid).map(id=>domesticPrefix(p.owner,'jobs')+domesticHash(id+':'+r.id))})))],jobs=new Map((await this.store.many(jobKeys)).map(r=>[r.key,decode(r)]))
        return{page,page_size:25,has_more:rows.length>25,scope:'current_page',items:items.map(r=>{const version=versions.find(v=>v.product_id===r.id&&v.revision===r.revision),product=version?.snapshot;return{...r,qa:r.external_id.startsWith('QA-')||r.name.startsWith('[QA'),sku_count:product?.variants?.length??null,photo_count:product?.assets?.length??null,markets:markets.map(m=>{const l=map.get(key('listings',r.id,m)),binding=map.get(key('syncbindings',r.id,m)),account=accounts.find((a:any)=>a.id===(l?.account_id||binding?.account_id)),candidates=[binding?.account_id,l?.account_id].filter(commerceUuid).map(id=>jobs.get(domesticPrefix(p.owner,'jobs')+domesticHash(id+':'+r.id))).filter(Boolean),job=candidates.find(j=>j.external_id)||candidates[0],issues:string[]=[];let state='draft'
                if(!product)issues.push('상품 버전 자료 조회 필요');else if(!l)issues.push('마켓 판매글 설정 저장 필요');else{issues.push(...domesticListingIssues(product,l.config));if(l.product_revision!==r.revision)issues.push('상품 변경 후 최신 판매글 설정 저장 필요')}
                if(!account||account.revoked_at||account.state!=='authenticated')issues.push('해당 마켓 판매자 API 인증 필요')
                const external_id=job?.external_id||binding?.external_id||null
                if(external_id)state=job?.state==='on_sale'?'on_sale':binding?'linked':'submitted';else if(job?.state==='needs_reconcile')state='needs_reconcile';else if(job?.state==='failed')state='failed';else if(job&&['queued','preparing','sending','submitted'].includes(job.state))state='processing';else if(l)state=issues.length?'needs_input':'ready'
                return{market:m,state,external_id,issue_count:issues.length,issues:issues.slice(0,8),verified_at:job?.verified_at||binding?.verified_at||null,error_code:job?.error_code||null,...(job?.error_code?{help:marketFailureHelp(job.error_code)}:{}),job_id:job?.id||null}}
            )}})}
    }
    async templates(p:Principal,market:string){this.own(p);const m=domesticMarket(market);return{items:(await this.store.list(domesticPrefix(p.owner,'shippingtemplates'),50)).map(decode).filter(t=>t.template.market===m)}}
    async saveTemplate(p:Principal,b:any){this.own(p);if(typeof b.name!=='string'||!b.name.trim()||b.name.length>80)fail('배송 템플릿 이름을 입력하세요.');const template=shippingTemplate(b.config);if(!Object.keys(template.shipping).some(k=>template.shipping[k])&&!template.as_phone&&!template.as_description)fail('배송·A/S 값이 있는 설정을 준비하세요.');const id=b.id||randomUUID();if(!commerceUuid(id))fail('템플릿 ID를 확인하세요.');const key=domesticPrefix(p.owner,'shippingtemplates')+id,prior=await this.store.get(key);if(b.expected_revision!==(prior?decode(prior).revision:0))fail('배송 템플릿 버전이 변경됐습니다.',409);if(prior&&decode(prior).template.market!==template.market)fail('기존 템플릿의 마켓을 바꿀 수 없습니다.')
        if(!prior&&(await this.store.list(domesticPrefix(p.owner,'shippingtemplates'),50)).length>=50)fail('배송 템플릿은 최대50개입니다. 기존 템플릿을 수정하세요.')
        const next={id,name:b.name.trim(),revision:(prior?decode(prior).revision:0)+1,template,updated_at:new Date().toISOString()},saved=prior?await this.store.cas(prior,next):await this.store.insert(key,next);if(!saved)fail('배송 템플릿이 먼저 저장됐습니다.',409);return{item:next}
    }
}
