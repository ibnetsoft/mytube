import {gzipSync,gunzipSync} from 'node:zlib'
import {DomesticRecordStore,domesticHash,type DomesticStored} from './domesticMarketStore'

import {protectYoutubeCredentials,readYoutubeCredentials} from './stdYoutubeChannelOAuth'
import {loadAutopilotPolicy} from './commerceAutopilotPolicy'
import {publicProductUrl} from './shoppingProductSource'
import {CatalogError} from './costcoCatalog'
import {collect,compare,lookup,type Access,type Schedule} from './costcoScan'
import {clearance,estimate,priceQueue,type Book} from './costcoSourcing'

import {manualBook,saveObservations} from './costcoManual'
import {noAlerts,notify,telegramConfig,type Alerts} from './costcoTelegram'
import {costcoControlKey as key} from './costcoSchedule'
const objectPath='commerce/costco/v1/book.json.gz'
type Control=Schedule & {onePhase?:'catalog'|'pricing';revision:number; enabled:boolean; mode:'web'|'feed'|'playwright'; alerts?:Alerts; sealed:string; lease:number; wake:number; stored:boolean; approvedAt:number}
const defaults:Control={revision:0,enabled:false,mode:'playwright',interval:24,next:0,retry:0,message:'',source:domesticHash('playwright:'),
    sealed:'',lease:0,wake:0,stored:false,approvedAt:0}
const config=(row:DomesticStored|null):Control=>row?JSON.parse(row.value):{...defaults}
function secret(){
    const k=process.env.DOMESTIC_MARKET_ENCRYPTION_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY
    if(!k)throw Error('storage unavailable')
    return 'air-costco/v1:'+k
}
function credentials(c:Control):Access{
    return c.sealed?readYoutubeCredentials(c.sealed,secret()):{}
}
async function load(c:Control):Promise<Book>{
    if(!c.stored)return {items:{}}
    const {downloadGcsObject}=await import('./gcsStorage')
    const data=await downloadGcsObject({objectPath})
    return JSON.parse(gunzipSync(data,{maxOutputLength:64*1024*1024}).toString())
}
export async function configure(input:any,store=new DomesticRecordStore()){
    if(input.action==='observe')return saveObservations(input,store)
    const row=await store.get(key),c=config(row), now=Date.now()
    if(now<c.lease)throw new CatalogError('작업 중입니다. 잠시 후 저장하세요.')
    if(input.revision!==c.revision)throw new CatalogError('설정이 변경되었습니다. 새로고침하세요.')
    if(input.action==='once'||input.action==='continueOnce'){
        if(input.action==='continueOnce'&&!c.onePhase)throw new CatalogError('진행 중인 수집이 없습니다.')
        if(c.enabled)throw new CatalogError('정기 확인을 중지한 뒤 1회 수집을 실행하세요.')
        if(c.mode==='feed'&&(!c.approvedAt||!credentials(c).feed))throw new CatalogError('자료 연결에서 피드 주소와 이용 권한을 확인하세요.')
        if(c.message&&c.wake>now)throw new CatalogError('오류 후 대기 중입니다. 잠시 후 다시 시도하세요.')
        // First click initializes only the public catalog. Never grant approval or enable cron.
        const current=row??await store.insert(key,c)
        if(!current)throw new CatalogError('다른 수집 요청이 진행 중입니다. 새로고침하세요.')
        return tick(store,current,true)
    }
    if(input.action==='telegram'){
        const access=credentials(c)
        const telegram=telegramConfig(input,access.telegram)
        access.telegram=telegram.access
        c.alerts=telegram.alerts
        c.sealed=protectYoutubeCredentials(access,secret())
    }else if(input.action==='stop'){
        c.enabled=false
    }else if(input.action==='run'){
        if(!c.enabled||!c.approvedAt)throw new CatalogError('먼저 자료 이용 권한과 정기 확인을 설정하세요.')
        if(c.message&&c.wake>now)throw new CatalogError('재시도 대기 중입니다.')
        c.next=0;c.wake=0
    }else if(input.action==='save'){
        if(!['web','feed','playwright'].includes(input.mode)||![6,12,24].includes(input.interval)||typeof input.enabled!=='boolean')
            throw new CatalogError('자료 출처와 주기를 확인하세요.')
        const access=credentials(c)
        if(input.mode!=='feed')delete access.feed
        else if(input.feed){
            try{
                const url=publicProductUrl(input.feed)
                if(url.protocol!=='https:')throw Error()
                access.feed=url.href
            }catch{throw new CatalogError('접근 가능한 HTTPS 피드 URL을 입력하세요.')}
        }
        if(input.enabled&&input.mode==='feed'&&!access.feed)throw new CatalogError('전체 상품 피드 주소가 필요합니다.')
        if(input.enabled&&input.approved!==true)throw new CatalogError('상업적 자동 수집·이용 권한을 확인하세요.')
        if(input.clear){delete access.id;delete access.secret}
        else if(input.id||input.secret){
            if(![input.id,input.secret].every(v=>typeof v==='string'&&/^[\x21-\x7e]{4,256}$/.test(v)))throw new CatalogError('검색용 ID와 Secret을 함께 입력하세요.')
            access.id=input.id;access.secret=input.secret
            try{await lookup('코스트코',access)}catch(e){throw e instanceof CatalogError?e:new CatalogError('네이버 키 확인 실패')}
        }
        const source=domesticHash(input.mode+':'+(access.feed||''))
        if(c.source!==source||input.enabled||(input.mode==='feed'&&!input.approved))delete c.onePhase
        if(c.source!==source||!c.enabled||c.interval!==input.interval)c.next=0
        c.approvedAt=input.approved===true?now:0
        Object.assign(c,{mode:input.mode,interval:input.interval,enabled:input.enabled,source,
            sealed:protectYoutubeCredentials(access,secret()),wake:0,message:'',retry:0})
    }else throw new CatalogError('지원하지 않는 요청입니다.')
    c.revision++
    if(!(row?await store.cas(row,c):await store.insert(key,c)))throw new CatalogError('작업 상태가 변경되었습니다. 새로고침하세요.')
    return {saved:true}
}

export async function tick(store=new DomesticRecordStore(),scheduled?:DomesticStored,once=false){
    const row=scheduled??await store.get(key),c=config(row),now=Date.now()
    if(!row||!c.source||now<c.lease)return {active:false}
    if(once){
        if(c.enabled||(now<c.wake&&c.message)||(!c.approvedAt&&c.mode!=='playwright'&&c.mode!=='web'))return {active:false}
        c.revision++
        if(c.onePhase!=='pricing')c.next=0
        c.onePhase??='catalog'
    }else if(!c.enabled||!c.approvedAt||now<c.wake)return {active:false}
    let progress:{done:number;left:number;count:number;pricing:number;errors:number}|undefined
    let lock=await store.cas(row,{...c,lease:now+330000})
    if(!lock)return {active:false}
    try{
        const book=await load(c),access=credentials(c)
        if(c.mode==='feed'&&!access.feed)throw Error('feed missing')
        if(c.retry<=now)c.message=''
        let changed=false
        try{
            if(once&&c.onePhase==='pricing'){
                // Resume the current snapshot only. Never start another catalog pass for price comparisons.
            }else if(c.mode==='playwright'&&(book.scan||now>=c.next)){
                const {withCatalogBrowser}=await import('./costcoPlaywright')
                changed=await withCatalogBrowser(read=>collect(book,c,access,now+(once?35000:145000),read))
            }else if(c.mode!=='playwright'){
                changed=await collect(book,c,access,now+(once?35000:145000))
            }
        }catch(e){
            book.failed=true
            changed=true
            c.message=e instanceof CatalogError?e.message:'상품 목록을 읽지 못했습니다. 기존 기록을 유지합니다.'
            c.wake=now+6*3600000
        }
        const compared=once&&(book.scan||book.errors?.length)?false:await compare(book,c,access,now+(once?70000:218000))
        const persist=async()=>{
            if(Date.now()>now+255000)throw Error('lease window')
            const json=Buffer.from(JSON.stringify(book))
            if(json.length>64*1024*1024)throw Error('snapshot limit')
            const {uploadGcsBuffer}=await import('./gcsStorage')
            await uploadGcsBuffer({objectPath,data:gzipSync(json),contentType:'application/gzip'})
            if(!c.stored){
                const updated=await store.cas(lock!,{...c,stored:true,lease:now+330000})
                if(!updated)throw Error('storage state changed')
                lock=updated
                c.stored=true
            }
        }
        const retry=!!c.alerts?.retry&&c.alerts.retry<=Date.now()
        if(changed||compared||retry){
            if(!once&&c.alerts?.enabled&&access.telegram&&book.source===c.source&&!book.scan&&!book.failed&&Date.now()<now+231000){
                const policy=access.id?(await loadAutopilotPolicy(store)).markets.naver:null
                await notify(book,c.alerts,access.telegram,policy,persist)
            }
            await persist()
        }
        if(once){
            const scan=book.scan
            const pricing=access.id&&book.last&&now-book.last<36*3600000&&!scan&&!book.failed&&!book.errors?.length?
                priceQueue(book,Date.now()).length:0
            progress={done:scan?.done??book.pages??0,left:scan?.queue.length??0,
                count:Object.keys(scan?.pending??book.items).length-(scan?0:book.missing||0),
                pricing,errors:(scan?.errors??book.errors)?.length||0}
            if(book.failed&&!scan)delete c.onePhase
            if(!book.failed){
                c.wake=c.message?c.retry:0
                if(scan)c.onePhase='catalog'
                else if(pricing)c.onePhase='pricing'
                else delete c.onePhase
            }
        }else if(!book.failed){
            const due=access.id&&book.last?Math.max(c.retry,priceQueue(book,Date.now()).length?0:now+3600000):Infinity
            c.wake=book.scan?0:Math.min(c.next,due,c.alerts?.enabled&&c.alerts.retry?c.alerts.retry:Infinity)
        }
    }catch{
        // Don't persist a moved cursor after a failed save.
        Object.assign(c,config(row),{stored:c.stored,message:'수집 저장소 연결 실패 · 30분 후 다시 시도할 수 있습니다.',wake:now+1800000})
    }
    c.lease=0
    if(!await store.cas(lock,c))throw Error('lock changed')
    if(once)return {active:true,ok:!c.message,revision:c.revision,more:!!c.onePhase,progress,message:c.message}
    return {active:true,ok:!c.message}
}

export async function overview(params:URLSearchParams,store=new DomesticRecordStore()){
    const c=config(await store.get(key)),access=credentials(c),now=Date.now()
    const manual=params.get('view')==='manual'
    const [book,policy,notes]=await Promise.all([manual?Promise.resolve<Book>({items:{}}):load(c),loadAutopilotPolicy(store),manual?manualBook(store):null])
    const same=book.source===c.source
    const scan=book.scan?.source===c.source?book.scan:null
    const current=same&&!book.failed&&!book.scan?.errors.length && !book.errors?.length && book.started && now-book.started<36*3600000
    const q=params.get('q')?.slice(0,100).trim().toLowerCase()||'',filter=params.get('filter')||'all'
    const rows=Object.values(notes?.items??book.items).map(i=>{
        const result=estimate(manual||access.id?i:{...i,match:null},policy.markets.naver,now,manual?i.at:current?book.last:undefined)
        return {...i,match:result.market?i.match:null,...result,ending:clearance(i.price)}
    })
    const filters:Record<string,(i:typeof rows[number])=>boolean>={
        all:()=>true,profit:i=>i.qualified,change:i=>!!i.signals.length,ending:i=>i.ending,priced:i=>!!i.market
    }
    const counts=Object.fromEntries(Object.entries(filters).map(([name,f])=>[name,rows.filter(f).length]))
    const selected=rows.filter(i=>(Object.hasOwn(filters,filter)?filters[filter](i):true)&&
        (!q||(i.name+' '+i.code).toLowerCase().includes(q)))
        .sort((a,b)=>Number(b.qualified)-Number(a.qualified)||(b.profit??-Infinity)-(a.profit??-Infinity)||
            b.signals.length-a.signals.length||Number(b.ending)-Number(a.ending)||b.at-a.at||a.name.localeCompare(b.name,'ko'))
    const page=Math.min(Math.max(1,Number.parseInt(params.get('page')||'1')||1),Math.max(1,Math.ceil(selected.length/40)))
    return {manual,manualRevision:notes?.revision,manualLast:notes?.last,config:{onePhase:c.onePhase,revision:c.revision,enabled:c.enabled,mode:c.mode,interval:c.interval,hasFeed:!!access.feed,
        hasTelegram:!!access.telegram,alerts:c.alerts||noAlerts,
        hasKey:!!access.id,approved:!!c.approvedAt,busy:c.lease>now,next:c.enabled?Math.max(c.wake,c.next):null,message:c.message},
        policy:policy.markets.naver.confirmed?policy.markets.naver:null,
        scan:scan?{done:scan.done,left:scan.queue.length,count:Object.keys(scan.pending).length,errors:scan.errors.length}:null,
        last:book.last,pages:book.pages,missing:book.missing,errors:book.errors?.length||0,held:!!book.last&&!current,
        counts,total:selected.length,page,rows:selected.slice((page-1)*40,page*40)}
}
