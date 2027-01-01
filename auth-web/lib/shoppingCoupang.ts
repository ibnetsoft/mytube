import {randomUUID,createHash} from 'node:crypto'
import {client,type Access} from './coupangPartners'
import {socialKey,type SocialStore} from './socialPublishingStore'
import {ensure,OpsError,day,str,offer,merge,type Board,type Channel,type CoupangState,type Offer} from './shoppingOps'

type Stored=Access & {connection:string}
const key=(owner:string)=>socialKey(owner,'shoppingcoupang')
const assigned=(c:CoupangState,id:string)=>c.bindings.find(x=>x.channel===id)?.subId||''
const describe=(e:unknown)=>e instanceof OpsError?e.message:'쿠팡 연결 상태를 확인하세요.'
export const scheduled=(b:Board)=>!!(b.cp?.autoReport||b.cp?.autoSearch)
function period(now:number){
    return {start:day(now-30*86400000),end:day(now-86400000)}
}
function remember(b:Board,c:CoupangState,ch:Channel,rows:{url:string;id:string;link:string;name?:string;rank?:number;price?:number;rocket?:boolean}[]){
    const subId=assigned(c,ch.id),items:Offer[]=[]
    for(const v of rows){
        const fingerprint=createHash('sha256').update(JSON.stringify([c.connection,ch.id,subId,v.url])).digest('hex')
        const old=b.products.find(x=>x.cp?.connection===c.connection&&x.cp.channel===ch.id&&x.cp.subId===subId&&x.url===v.url)
        const id=old?.id||'CP'+fingerprint.slice(0,7).toUpperCase()
        if(items.some(x=>x.id===id))continue
        ensure(old||!b.products.some(x=>x.id===id),'기존 상품번호와 충돌합니다.')
        const changed=!!(old&&old.cp?.vendorName&&v.name&&old.cp.vendorName!==v.name)
        const fresh=offer({id,model:'쿠팡 '+v.id,name:v.name||'쿠팡 상품 '+v.id,category:ch.category,url:v.url,link:v.link,stock:v.rank?'in_stock':'unknown'},'coupang')
        const item=old?{...old,stock:v.rank?'in_stock':old.stock,checked:v.rank?Date.now():old.checked}:fresh
        if(changed){item.facts='';item.rights='';item.expires='';item.name=fresh.name}
        item.cp={...old?.cp,connection:c.connection,channel:ch.id,subId,productId:v.id,...(v.rank?{rank:v.rank,price:v.price,rocket:v.rocket,vendorName:v.name}:{})}
        items.push(item)
    }
    const freshCount=items.filter(i=>!b.products.some(p=>p.id===i.id)).length
    // Only expire untouched search suggestions, never edited offers or job inputs.
    const remove=Math.max(0,b.products.length+freshCount-500)
    if(remove){
        const discard=b.products.filter(p=>p.cp?.rank&&!p.rights&&!p.facts&&Date.now()-p.checked>86400000&&!items.some(x=>x.id===p.id)&&!b.jobs.some(j=>j.product.id===p.id)).sort((a,b)=>a.checked-b.checked).slice(0,remove)
        ensure(discard.length===remove,'상품 500개 한도입니다. 미사용 후보를 정리하세요.')
        b.products=b.products.filter(x=>!discard.includes(x))
    }
    merge(b,items)
    return items.length
}
async function api(store:SocialStore,owner:string,c:CoupangState){
    ensure((c.cooldown||0)<=Date.now(),'쿠팡 호출 제한 대기 중입니다. 다음 날 다시 확인하세요.',429)
    const row=await store.get(key(owner)),keys:Stored=row&&store.unpack(row)
    ensure(keys&&keys.connection===c.connection,'쿠팡 파트너스 키를 다시 연결하세요.')
    return client(keys)
}
export function preserveCoupang(b:Board,rows:Offer[]){
    for(const p of rows){
        const old=b.products.find(x=>x.id===p.id)
        if(!old?.cp)continue
        ensure(old.cp.connection===b.cp?.connection&&p.url===old.url&&p.link===old.link,'쿠팡 상품의 원본과 발급 링크를 변경할 수 없습니다. 새로 발급하세요.')
        p.source='coupang';p.cp=old.cp
    }
}
export async function runCoupang(b:Board,store:SocialStore,owner:string,input:any){
    const action=input.action,now=Date.now()
    if(action==='cpConnect'){
        ensure(input.confirmed===true,'본인 파트너스 계정의 API 키 사용을 확인하세요.')
        const keys={accessKey:str(input.accessKey,180,true),secretKey:str(input.secretKey,256,true)}
        const old=await store.get(key(owner)),prev:Stored|null=old?store.unpack(old):null
        ensure(!prev||prev.accessKey===keys.accessKey,'다른 파트너스 계정은 기존 연결을 해제한 뒤 등록하세요.')
        const connection=prev?.connection||randomUUID()
        const {start,end}=period(now)
        const rows=await client(keys).report(start,end)
        const v={...keys,connection}
        ensure(await (old?store.cas(old,v):store.insert(key(owner),v)),'쿠팡 연결 저장에 실패했습니다.',409)
        b.cp={...(b.cp?.connection===connection?b.cp:{connection,autoReport:true,autoSearch:false,bindings:[]}),attempt:now,report:{start,end,updated:now,rows},reportError:'',message:'키 검증 및 최근 30일 실적 조회 완료'}
        return
    }
    if(action==='cpRemove'){
        ensure(input.confirmed===true,'키 제거를 확인하세요.')
        const row=await store.get(key(owner))
        if(row)await store.remove(row)
        for(const p of b.products)if(p.cp)p.stock='unknown'
        delete b.cp
        return
    }
    const c=b.cp
    ensure(c,'운영 설정에서 쿠팡 파트너스를 연결하세요.')
    if(action==='cpConfig'){
        ensure(input.confirmed===true&&Array.isArray(input.bindings),'등록된 채널 ID인지 확인하세요.')
        const seen=new Set<string>()
        const bindings=b.channels.map(ch=>{
            const subId=str(input.bindings.find((x:any)=>x.channel===ch.id)?.subId??'',200)
            ensure(!subId||!seen.has(subId),'쿠팡 채널 ID는 채널별로 다르게 입력하세요.')
            if(subId)seen.add(subId)
            return {channel:ch.id,subId}
        })
        c.bindings=bindings;c.autoSearch=input.autoSearch===true;c.autoReport=input.autoReport===true
        c.message='설정 저장 완료 · 변경된 채널 ID는 이후 발급분부터 적용됩니다.'
        return
    }
    ensure(!b.paused,'신규 처리가 중지되어 있습니다.')
    const cp=await api(store,owner,c)
    if(action==='cpReport'){
        ensure(now-(c.attempt||0)>=30000,'실적은 30초 간격으로 조회하세요.')
        const {start,end}=input
        const rows=await cp.report(start,end)
        c.report={start,end,updated:now,rows};c.attempt=now;c.reportError=''
        c.message='쿠팡 수수료 보고서 동기화 완료'
        return
    }
    const ch=b.channels.find(x=>x.id===input.channel&&x.active)
    ensure(ch,'활성 채널을 선택하세요.')
    const sub=assigned(c,ch.id)
    if(action==='cpLinks'){
        ensure(now-(c.lastLink||0)>=5000,'링크 요청은 5초 간격으로 실행하세요.')
        ensure(Array.isArray(input.urls)&&input.urls.length<=20,'최대 20개의 주소를 입력하세요.')
        const rows=await cp.links(input.urls,sub)
        const count=remember(b,c,ch,rows)
        c.lastLink=now;c.message=ch.name+' · 제휴 링크 '+count+'개 준비 완료. 기존 링크는 유지했습니다.'
    }else if(action==='cpSearch'){
        const calls=(c.searches||[]).filter(t=>t>now-60000)
        ensure(calls.length<45&&now-(calls.at(-1)||0)>=1500,'검색 호출 간격을 확인하세요.')
        const rows=await cp.search(input.keyword,sub)
        c.searches=[...calls,now]
        const count=remember(b,c,ch,rows)
        c.message=ch.name+' · 쿠팡 검색 '+count+'개, 제휴 링크 포함'
    }else throw new OpsError('쿠팡 작업을 확인하세요.')
}
export async function autoCoupang(b:Board,store:SocialStore,owner:string,now=Date.now()){
    const c=b.cp,minute=Math.floor((now+32400000)/60000)%1440
    if(!c||b.paused||!scheduled(b)||(c.cooldown||0)>now)return
    const fail=(e:unknown)=>{
        if(e instanceof OpsError&&e.status===429)c.cooldown=now+86400000
        return describe(e)
    }
    if(c.autoReport&&minute>=915&&((c.attempt||0)<Date.parse(day(now)+'T15:15:00+09:00')||!!c.reportError&&now-(c.attempt||0)>=3600000)){
        c.attempt=now
        try{
            const cp=await api(store,owner,c),{start,end}=period(now)
            const rows=await cp.report(start,end)
            c.report={start,end,updated:now,rows};c.reportError=''
        }catch(e){c.reportError=fail(e)}
    }
    if(!c.autoSearch||minute<360||day(c.lastSearch||0)===day(now)||(c.cooldown||0)>now)return
    c.lastSearch=now
    const active=b.channels.filter(x=>x.active),batch=active.length>30?Array.from({length:30},(_,i)=>active[(Math.floor(now/86400000)*30+i)%active.length]):active
    let total=0,done=0,problem=''
    try{
        const cp=await api(store,owner,c)
        c.searches=(c.searches||[]).filter(t=>t>now-60000)
        for(const ch of batch){
            if(c.searches.length>=45||Date.now()-now>85000){problem='호출 예산 소진';break}
            const terms=ch.keywords.split(',').map(s=>s.trim()).filter(Boolean)
            const keyword=terms[Math.floor((now+32400000)/86400000)%terms.length]
            if(!keyword)continue
            c.searches.push(Date.now())
            const rows=await cp.search(keyword,assigned(c,ch.id))
            total+=remember(b,c,ch,rows)
            done++
        }
    }catch(e){problem=fail(e)}
    c.message='자동 발굴 '+done+'개 채널 · '+total+'개 상품'+(problem?' · '+problem:'')
}
