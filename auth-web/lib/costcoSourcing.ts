import type {Item,Match,Page} from './costcoCatalog'
import {quoteCommercePricing,type CommercePricing} from './commercePricing'
import type {CommerceProduct} from './commerceCatalog'

export type Listing=Item & {
    at:number; history:[number,number|null,Item['stock']][]; low:number|null
    match?:Match|null; checked?:number; signals:string[]; previous:number|null
}
export type Scan={
    started:number; queue:Page[]; pending:Record<string,Item>; done:number; errors:string[]
    sameCategory:string[]; source:string
}
export type Book={
    alerts?:import('./costcoTelegram').AlertHistory
    items:Record<string,Listing>; scan?:Scan; last?:number; started?:number; pages?:number; missing?:number
    errors?:string[]; source?:string; feedTime?:number; failed?:boolean
}
export const clearance=(price:number|null)=>!!price&&(price%100===70||price%1000===700)
export const itemKey=(code:string)=>'id:'+code

export function mergePage(scan:Scan,rows:Item[],next:Page|null){
    const seen=new Set(scan.sameCategory)
    if(rows.some(r=>seen.has(r.code)))throw Error('duplicate page')
    for(const row of rows){
        const key=itemKey(row.code), old=scan.pending[key]
        if(old && (old.price!==row.price||old.stock!==row.stock||old.name!==row.name)){
            scan.pending[key]={...row,price:old.price===row.price?row.price:null,stock:'unknown'}
        }else scan.pending[key]=row
        seen.add(row.code)
    }
    scan.queue.shift()
    if(next)scan.queue.unshift(next)
    scan.sameCategory=next?[...seen]:[]
    scan.done++
}

// Commit only after all pages have been visited. A missing item is never a stock transition.
export function finish(book:Book,scan:Scan,at:number){
    const entries=Object.entries(scan.pending)
    if(!entries.length||scan.queue.length)throw Error('incomplete scan')
    const same=book.source===scan.source, before=same?book.items:{}
    const items:Book['items']={}
    for(const [key,row] of entries){
        const old=before[key],prev=old?.price??null, signals:string[]=[]
        const history=old?.history.slice()||[]
        if(!old||prev!==row.price||old.stock!==row.stock)history.push([at,row.price,row.stock])
        if(row.stock==='inStock'){
            if(!old&&clearance(row.price))signals.push('신규 끝자리')
            if(prev!==null&&row.price!==null&&row.price<prev)signals.push('가격 하락')
            const lastKnown=old?.history.slice().reverse().find(h=>h[2]!=='unknown')
            if(lastKnown?.[2]==='outOfStock')signals.push('재입고')
        }
        if(row.stock==='outOfStock'&&old?.stock==='inStock')signals.push('품절')
        const low=row.price===null?old?.low??null:Math.min(old?.low??row.price,row.price)
        const reuse=old?.name===row.name&&row.stock==='inStock'&&old.stock==='inStock'
        items[key]={...row,at,history:history.slice(-30),low,previous:prev,signals,
            match:reuse?old?.match:null,checked:reuse?old?.checked:undefined}
    }
    let missing=0
    for(const [key,old] of Object.entries(before)){
        if(!items[key]&&at-old.at<=30*86400000){
            items[key]={...old,signals:[],match:null,checked:undefined}
            missing++
        }
    }
    Object.assign(book,{items,missing,last:at,started:scan.started,source:scan.source,pages:scan.done,errors:scan.errors,failed:false})
    delete book.scan
}
export function priceQueue(book:Book,now:number){
    const priority=(i:Listing)=>Number(i.signals.length>0)*2+Number(clearance(i.price))
    return Object.values(book.items).filter(i=>i.at===book.last&&i.stock==='inStock'&&i.price&&(!i.checked||now-i.checked>=86400000))
        .sort((a,b)=>(a.checked||0)-(b.checked||0)||priority(b)-priority(a))
}

export function estimate(item:Listing,policy:CommercePricing|null,now:number,latest:number|undefined){
    const base={profit:null as number|null,margin:null as number|null,target:null as number|null,market:null as number|null,qualified:false}
    if(item.at!==latest||now-item.at>=36*3600000)return {...base,status:'미확인'}
    if(item.stock!=='inStock')return {...base,status:item.stock==='outOfStock'?'품절':'재고 확인'}
    if(!item.price)return {...base,status:'매입가 확인'}
    const price=item.match&&now-item.match.at<86400000?item.match.price:null
    base.market=price
    if(!policy?.confirmed)return {...base,status:'비용 설정'}
    const product={variants:[{id:item.code,sku:item.code,currency:'KRW',price:price===null?null:String(price)}]} as CommerceProduct
    const quote=quoteCommercePricing(product,{...policy,price_source:'catalog',costs:[{variant_id:item.code,purchase_cost:String(item.price)}]})
    const q=quote.rows[0]
    base.target=q.recommended_price
    if(quote.issues.length)return {...base,status:'비용 설정'}
    if(!price)return {...base,status:'비교가 확인'}
    if(!q.current||!base.target)return {...base,status:'판매가 범위'}
    const {profit,margin_percent:margin,revenue}=q.current
    const qualified=profit>0&&profit*100000>=revenue*Math.round(Number(policy.target_margin_rate)*1000)
    return {...base,profit,margin,qualified,status:qualified?'수익 후보':'목표 미달'}
}
