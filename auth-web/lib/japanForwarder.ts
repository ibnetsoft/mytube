import {z} from 'zod'
import {load} from 'cheerio'
import {domesticHash} from './domesticMarketStore'

const token=z.string().trim().min(8).max(2048).regex(/^[\x21-\x7e]+$/)
const code=z.string().trim().regex(/^[A-Za-z0-9_-]{1,40}$/)
export const waybills=z.array(z.string().trim().regex(/^[A-Za-z0-9-]{5,60}$/)).min(1).max(19)
    .refine(xs=>new Set(xs.map(x=>x.toUpperCase())).size===xs.length)
export const connection=z.object({
    token,account:code,warehouse:code,days:z.number().int().min(0).max(30),
    inspection:z.enum(['BARCODE','CODE','ID','NAME']),auto:z.boolean(),sameAddress:z.boolean(),
    items:z.array(z.object({asin:z.string().regex(/^[A-Z0-9]{10}$/),id:code})).min(1).max(100),
    customsKey:z.union([token,z.literal('')]).default(''),
    carrier:z.string().trim().regex(/^([a-zA-Z0-9_. -]{2,64})?$/).default('')
}).refine(c=>(!c.auto||c.sameAddress)&&new Set(c.items.map(x=>x.asin)).size===c.items.length&&
    c.items.every(x=>x.id.startsWith(c.account+'-I')))
export type ForwardConfig=z.infer<typeof connection>&{from:number}
export const accountScope=(c:ForwardConfig)=>domesticHash([c.account,c.warehouse])
export const booking=(c:ForwardConfig,buy:any,tracking_codes:string[])=>({
    identifier:buy.ref,warehouse:c.warehouse,inspection_type:c.inspection,transport_mode:'HOME_DELIVERY',
    identity_type:'TRACKING_CODE',tracking_codes,arrival_date:new Date(Date.now()+c.days*86400000+9*3600000).toISOString().slice(0,10),
    items:[{id:c.items.find(x=>x.asin===buy.asin)!.id,quantity:buy.quantity}]
})
type Booking=ReturnType<typeof booking>
function valid(ok:unknown):asserts ok{if(!ok)throw Error('물류 응답이 주문과 일치하지 않습니다.')}
async function request(c:ForwardConfig,path:string,body?:Booking){
    const r=await fetch('https://api.openlogi.com/api/'+path,{
        method:body?'POST':'GET',headers:{Authorization:'Bearer '+c.token,'X-Api-Version':'1.6','Content-Type':'application/json',Accept:'application/json'},
        ...(body?{body:JSON.stringify(body)}:{}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6500)
    })
    if(r.status===404&&!body&&path.startsWith('shipments/'))return null
    valid(r.ok)
    return r.json()
}
export async function verifyForwarder(c:ForwardConfig){
    try{
        const list=await request(c,'warehousings?limit=1')
        valid(Array.isArray(list.warehousings)&&list.warehousings.every((x:any)=>x.id.startsWith(c.account+'-')))
    }catch{throw Error('물류 계정 코드와 OPENLOGI 입고 조회 권한을 확인하세요.')}
}
function match(c:ForwardConfig,b:Booking,x:any){
    valid(code.safeParse(x?.id).success&&x.id.startsWith(c.account+'-')&&x.identifier===b.identifier&&
        (x.warehouse??x.warehouse_code)===b.warehouse&&Array.isArray(x.items)&&x.items.length===1&&
        x.items[0].id===b.items[0].id&&x.items[0].quantity===b.items[0].quantity)
}
export async function receipt(c:ForwardConfig,b:Booking,create:boolean,id?:string){
    let result
    if(create)result=await request(c,'warehousings',b)
    else if(id){
        valid(code.safeParse(id).success&&id.startsWith(c.account+'-W'))
        result=await request(c,'warehousings/'+id)
    }else{
        const list=await request(c,'warehousings?limit=100')
        const found=list.warehousings.filter((x:any)=>x.identifier===b.identifier)
        valid(found.length===1)
        result=found[0]
    }
    const x=result.warehousing??result
    match(c,b,x)
    valid(x.id.startsWith(c.account+'-W')&&(!id||x.id===id)&&!x.shipment_return&&
        Array.isArray(x.tracking_codes)&&JSON.stringify([...x.tracking_codes].sort())===JSON.stringify([...b.tracking_codes].sort()))
    const received=x.items[0].received??0
    valid(Number.isSafeInteger(received)&&received>=0&&received<=b.items[0].quantity)
    return {id:x.id as string,received,status:code.parse(x.status)}
}
export async function shipment(c:ForwardConfig,b:Booking){
    const result=await request(c,'shipments/'+c.account+'/'+b.identifier)
    if(!result)return null
    const x=result.shipment??result
    match(c,b,x)
    if(x.status!=='shipped'){
        valid(!/cancel|return|error/i.test(code.parse(x.status)))
        return null
    }
    const country=x.recipient?.country_code??x.recipient?.country??x.shipping_address?.country_code??x.shipping_address?.country??x.shipping_country??x.country_code??x.country
    valid(x.international===true&&['KR','KOR','South Korea','Korea, Republic of','韓国'].includes(country))
    // Never search arbitrary fields for numbers or copy an address/telephone into a shipment.
    const sets=[x.tracking_codes,x.tracking_code,x.tracking_numbers,x.tracking_number,x.tracking_no,
        x.packages?.map((p:any)=>p.tracking_code??p.tracking_number)].filter(v=>v!=null&&v!==''&&v.length!==0)
        .map(v=>waybills.parse(Array.isArray(v)?v:[v]).sort())
    valid(sets.length>0)
    valid(sets.every(s=>JSON.stringify(s)===JSON.stringify(sets[0]))&&
        sets[0].every(n=>!/^TBA/i.test(n)&&!b.tracking_codes.some(t=>t.toUpperCase()===n.toUpperCase())))
    return {id:x.id as string,numbers:sets[0]}
}

export const customsInput=z.object({hbl:z.string().trim().regex(/^[a-zA-Z0-9-]{5,35}$/),year:z.number().int()})
    .refine(x=>[0,1].includes(new Date(Date.now()+9*3600000).getUTCFullYear()-x.year))
export async function clearance(key:string,input:z.infer<typeof customsInput>){
    const query=new URLSearchParams({crkyCn:key,hblNo:input.hbl,blYy:String(input.year)})
    const r=await fetch('https://unipass.customs.go.kr:38010/ext/rest/cargCsclPrgsInfoQry/retrieveCargCsclPrgsInfo?'+query,
        {redirect:'error',cache:'no-store',signal:AbortSignal.timeout(7000)})
    valid(r.ok)
    const xml=await r.text()
    valid(xml.length<1000000&&!/<!DOCTYPE|<!ENTITY/i.test(xml))
    const $=load(xml,{xml:true}),row=$('cargCsclPrgsInfoQryVo')
    valid(row.length===1&&row.children('hblNo').text().trim()===input.hbl&&(!$('tCnt').length||$('tCnt').first().text()==='1'))
    const status=[...new Set(['prgsStts','csclPrgsStts'].map(k=>row.children(k).text().trim()).filter(Boolean))].join(' · ')
    valid(status&&status.length<=100)
    return {...input,status,checked:Date.now()}
}
