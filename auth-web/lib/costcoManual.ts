import {gzipSync,gunzipSync} from 'node:zlib'
import {CatalogError,type Item} from './costcoCatalog'
import {finish,itemKey,type Book,type Listing} from './costcoSourcing'
import type {DomesticRecordStore,DomesticStored} from './domesticMarketStore'

// Manual observations have their own revision and never enter the scheduled catalog.
const key='commerce_costco_manual_v1'
type ManualBook={revision:number;items:Record<string,Listing>;last?:number}
const origin='https://www.costco.co.kr'
function unpack(row:DomesticStored|null):ManualBook{
    if(!row)return {revision:0,items:{}}
    const {data}=JSON.parse(row.value)
    return JSON.parse(gunzipSync(Buffer.from(data,'base64'),{maxOutputLength:8*1024*1024}).toString())
}
export async function manualBook(store:DomesticRecordStore){return unpack(await store.get(key))}
function parseRow(record:unknown,index:number){
    function invalid(field:string):never{throw new CatalogError((index+1)+'행 · '+field+'을 확인하세요.')}
    if(!Array.isArray(record)||record.length<4||record.length>5||record.some(s=>typeof s!=='string'))return invalid('열 구성')
    const [ref,name,cost,availability,market='']=record.map(s=>s.trim())
    let code=ref,url=origin+'/p/'+ref
    if(ref.includes('/')){
        let u:URL
        try{u=new URL(ref)}catch{return invalid('상품 주소')}
        if(u.origin!==origin||u.username||u.password||u.pathname.length>1024||u.pathname.startsWith('//'))return invalid('코스트코 상품 주소')
        code=u.pathname.match(/\/p\/([^/]+)\/?$/)?.[1]||''
        url=origin+u.pathname.replace(/\/$/,'')
    }
    if(!/^[a-z0-9][\w.-]{0,79}$/i.test(code))return invalid('상품번호 또는 상품 URL')
    if(!name||name.length>400||/[\x00-\x1f]/.test(name))return invalid('상품명')
    function price(s:string,label:string){
        const raw=s.replace(/^₩\s*/,'').replace(/\s*원$/,'')
        if(!/^(?:\d{1,9}|\d{1,3}(?:,\d{3}){1,2})$/.test(raw)||Number(raw.replaceAll(',',''))<1)return invalid(label)
        return Number(raw.replaceAll(',',''))
    }
    const stock=availability==='구매 가능'||availability==='재고있음'||availability==='판매중'||availability==='inStock'?'inStock':
        availability==='품절'||availability==='outOfStock'?'outOfStock':
        availability==='미확인'||availability==='unknown'?'unknown':invalid('재고 상태(구매 가능, 품절, 미확인)')
    const item:Item={code,name,url,stock,price:price(cost,'매입가')}
    return {item,market:market?price(market,'비교가'):null}
}
export async function saveObservations(input:any,store:DomesticRecordStore){
    if(!Array.isArray(input.rows)||!input.rows.length||input.rows.length>200)throw new CatalogError('한 번에 1~200행을 입력하세요.')
    const rows=input.rows.map(parseRow) as ReturnType<typeof parseRow>[]
    if(new Set(rows.map(r=>r.item.code)).size!==rows.length)throw new CatalogError('같은 상품번호가 여러 행에 있습니다. 한 행만 남겨 주세요.')
    const old=await store.get(key),data=unpack(old)
    if(input.manualRevision!==data.revision)throw new CatalogError('수동 기록이 변경됐습니다. 새로고침 후 확인하세요.')
    const at=Date.now()
    let added=0
    for(const {item,market} of rows){
        const id=itemKey(item.code),prev=data.items[id]
        if(!prev)added++
        const partial:Book={source:'manual',items:prev?{[id]:prev}:{}}
        finish(partial,{source:'manual',started:at,done:1,errors:[],queue:[],sameCategory:[],pending:{[id]:item}},at)
        const next=partial.items[id]
        next.match=market?{title:item.name,mall:'직접 입력',price:market,at}:null
        next.checked=market?at:undefined
        data.items[id]=next
    }
    data.revision++
    data.last=at
    const raw=Buffer.from(JSON.stringify(data))
    if(raw.length>8*1024*1024)throw new CatalogError('수동 기록 저장 용량을 초과했습니다.')
    const value={data:gzipSync(raw).toString('base64')}
    if(value.data.length>1000000)throw new CatalogError('수동 기록 저장 용량을 초과했습니다.')
    if(!(old?await store.cas(old,value):await store.insert(key,value)))throw new CatalogError('수동 기록 저장이 충돌했습니다. 새로고침 후 확인하세요.')
    return {added,updated:rows.length-added,manualRevision:data.revision}
}
