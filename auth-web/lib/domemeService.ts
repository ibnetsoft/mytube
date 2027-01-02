import {z} from 'zod'
import {domesticHash,domesticPrefix,DomesticRecordStore,type DomesticStored} from './domesticMarketStore'
import {commerceConnection,commerceProduct,saveCommerceProduct} from './stdCommerceIntegration'
import {supabaseAdmin} from './supabaseAdmin'
import {importCommerceUrl} from './commerceUrlProduct'
import {DomeFailure,fetchDome,type DomeSource} from './domemeClient'
import {domeUrl,domeValue,refreshDome,holdDome} from './domemeProduct'
import {idList,type DomeSettings} from './domeme'
import type {CommerceProduct} from './commerceCatalog'

type Principal={owner:string;external:boolean}
const configSchema=z.object({
    seller:z.string().trim().min(1).max(100),name:z.string().trim().min(1).max(100),
    contact:z.string().trim().max(100),shipping:z.number().int().min(0).max(9999999),
    keyword:z.string().trim().max(100),product_ids:z.string().max(10000),
    safety:z.number().int().min(0).max(999999),limit:z.number().int().min(1).max(500),
    minutes:z.number().refine(n=>[15,30,60,180].includes(n)),enabled:z.boolean()
}).strict()
type Rule={connection_id:string;config:z.infer<typeof configSchema>;version:number;linked:string[];cursor:number;lease:number;due:number;history:any[]}
const watchPrefix='domeme_watch_v1:'
const watchKey=(key:string)=>watchPrefix+domesticHash(key)
const prefix=(p:Principal)=>domesticPrefix(p.owner,'domeme')
const ruleKey=(p:Principal,c:string,seller:string)=>prefix(p)+domesticHash([c,seller])
const decode=(r:DomesticStored):Rule=>JSON.parse(r.value)
function fail(message:string):never{throw Object.assign(Error(message),{status:400})}
const port={
    connect:commerceConnection,collect:fetchDome,save:saveCommerceProduct,
    async read(p:Principal,connection_id:string,no:string){
        const q=await supabaseAdmin.from('std_commerce_products').select('id').eq('owner_email',p.owner).eq('connection_id',connection_id).eq('external_id','domeme-'+no).abortSignal(AbortSignal.timeout(10000)).maybeSingle()
        if(q.error)throw Error('상품 원장 조회 실패')
        return q.data?await commerceProduct(p,q.data.id):null
    },
    async create(p:Principal,c:string,source:DomeSource,safety:number){
        return (await importCommerceUrl(domeUrl(source.no),c,{owner:p.owner,domeme:source,safety})).product
    }
}
export class DomemeService{
    constructor(private store=new DomesticRecordStore(),private io=port){}
    private async check(p:Principal,c:string){
        if(p.external||!p.owner)fail('AIR 로그인 후 공급처를 관리하세요.')
        await this.io.connect(p,c)
    }
    async state(p:Principal,c:string){
        await this.check(p,c)
        const rules=(await this.store.list(prefix(p),50)).map(decode).filter(v=>v.connection_id===c)
        return {configured:!!process.env.DOMEME_API_KEY?.trim(),rules}
    }
    async save(p:Principal,b:any){
        const c=b.connection_id
        await this.check(p,c)
        const parsed=configSchema.safeParse(b.config)
        if(!parsed.success)fail('공급처명, 판매자 ID, 수량, 주기를 확인하세요.')
        const config=parsed.data,ids=idList(config.product_ids)
        if((!ids.length&&!config.keyword)||ids.some(id=>!(/^[1-9]\d{0,13}$/.test(id))))fail('검색어 또는 숫자 상품번호를 입력하세요.')
        config.product_ids=ids.join(',')
        const key=ruleKey(p,c,config.seller),row=await this.store.get(key),old=row?decode(row):null
        if((old?.version??0)!==b.version||(old?.lease??0)>Date.now())fail('설정 버전이 다르거나 수집 중입니다. 새로고침하세요.')
        if(!old&&(await this.store.list(prefix(p),50)).length>=50)fail('계정별 공급처 50곳까지 지원합니다.')
        if(new Set([...ids,...old?.linked||[]]).size>config.limit)fail('지정 상품과 기존 연결 수보다 수집 한도가 작습니다.')
        const next:Rule={connection_id:c,config,version:b.version+1,linked:old?.linked||[],cursor:0,lease:0,due:0,history:old?.history||[]}
        if(config.enabled)await this.store.insert(watchKey(key),{owner:p.owner,key})
        const saved=row?await this.store.cas(row,next):await this.store.insert(key,next)
        if(!saved)fail('저장 경합 · 최신 설정을 확인하세요.')
        return next
    }
    async run(p:Principal,c:string,seller:string,version:number,automatic=false){
        await this.check(p,c)
        if(!process.env.DOMEME_API_KEY?.trim())fail('서버에 도매매 API 키가 없습니다.')
        const key=ruleKey(p,c,seller),row=await this.store.get(key)
        if(!row)fail('공급처 설정을 먼저 저장하세요.')
        const rule=decode(row),cfg=rule.config
        if(rule.version!==version||rule.lease>Date.now()||automatic&&(!cfg.enabled||rule.due>Date.now()))fail('이미 실행 중이거나 설정이 변경되었습니다.')
        const locked=await this.store.cas(row,{...rule,lease:Date.now()+330000})
        if(!locked)fail('다른 동기화가 시작됐습니다.')
        const linked=new Set(rule.linked),all=[...new Set([...idList(cfg.product_ids),...linked])]
        const start=rule.cursor<all.length?rule.cursor:0,batch=all.slice(start,start+10)
        const more=start+batch.length<all.length
        const request:DomeSettings={...cfg,product_ids:batch.join(','),keyword:start===0?cfg.keyword:'',limit:batch.length+Math.min(5,cfg.limit-all.length)}
        const summary={at:new Date().toISOString(),automatic,created:0,updated:0,same:0,held:0,zeroed:0,issues:[] as string[],more}
        let products:DomeSource[]=[],errors=new Map<string,string>(),failed=false
        try{
            const r=await this.io.collect(request,[],all)
            products=r.products;errors=r.errors;summary.more||=r.more
        }catch(e){
            failed=true
            const reason=e instanceof DomeFailure?e.reason:'도매매 조회 실패'
            summary.issues.push(reason)
            for(const no of batch)errors.set(no,reason)
        }
        const issue=(no:string,message:string)=>{summary.held++;if(summary.issues.length<12)summary.issues.push(no+' · '+message)}
        const work=new Map(products.map(v=>[v.no,v]))
        for(const no of new Set([...batch,...work.keys(),...errors.keys()])){
            if(!work.has(no)&&!batch.includes(no)){issue(no,errors.get(no)||'수집 제외');continue}
            try{
                const source=work.get(no)
                const old=await this.io.read(p,c,no)
                if(old&&(old.connection_id!==c||domeValue(old.product,'source_dome_seller')!==seller)){issue(no,'다른 공급처 또는 수동 상품');continue}
                if(!old&&(!source||source.inactive)){issue(no,errors.get(no)||'공급 중단');continue}
                let product:CommerceProduct
                if(!source)product=holdDome(old.product,'도매매 조회 보류 · '+(errors.get(no)||'응답 누락'))
                else if(old)product=refreshDome(old.product,source,cfg.safety)
                else product=await this.io.create(p,c,source,cfg.safety)
                if(old&&domesticHash(product)===domesticHash(old.product))summary.same++
                else{
                    await this.io.save(p,{connection_id:c,expected_revision:old?.revision??0,product})
                    if(old)summary.updated++;else summary.created++
                    if(old&&product.variants.some(v=>v.stock===0&&old.product.variants.some((x:any)=>x.id===v.id&&x.stock>0)))summary.zeroed++
                }
                linked.add(no)
                const hold=domeValue(product,'source_dome_hold')
                if(hold)issue(no,hold)
            }catch{issue(no,'상품 원장·옵션·버전 확인 필요')}
        }
        const next={...rule,linked:[...linked],lease:0,version:version+1,cursor:failed?start:more?start+batch.length:0,
            due:Date.now()+(more&&!failed?1:cfg.minutes)*60000,history:[summary,...rule.history].slice(0,12)}
        if(!await this.store.cas(locked,next))fail('동기화 결과를 다시 확인하세요.')
        return next
    }
    async scheduled(pointer:DomesticStored){
        const {owner,key}=JSON.parse(pointer.value)
        if(!owner||!key.startsWith(domesticPrefix(owner,'domeme'))||pointer.key!==watchKey(key))return 'invalid'
        if(!await this.store.cas(pointer,{owner,key}))return 'busy'
        const row=await this.store.get(key)
        if(!row)return 'missing'
        const r=decode(row)
        if(!r.config.enabled||r.due>Date.now()||r.lease>Date.now())return 'idle'
        await this.run({owner,external:false},r.connection_id,r.config.seller,r.version,true)
        return 'processed'
    }
}
