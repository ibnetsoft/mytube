import {day,profileItems,type Board,type CoupangRow} from './shoppingOps'
import type {Traffic} from './shopTraffic'

const totals=()=>({click:0,order:0,cancel:0,gmv:0,commission:0})
export type Metrics=ReturnType<typeof totals>
const add=(s:Metrics,x:Metrics)=>{
    s.click+=x.click;s.order+=x.order;s.cancel+=x.cancel;s.gmv+=x.gmv;s.commission+=x.commission
}
export const conversion=(s:Metrics)=>s.click>0?100*s.order/s.click:null
type Card={channel:string;product:string;video:string;name:string;clicks:number;active:boolean;subId?:string;since?:number;metrics:Metrics}
export function shoppingMetrics(b:Board,traffic:Traffic,start:string,end:string){
    const cp=b.cp,r=cp?.report
    const first=r&&r.start>start?r.start:start,last=r&&r.end<end?r.end:end
    const covered=!!r&&first<=last
    const channels=b.channels.map(c=>{
        const row=traffic.channels.find(x=>x.channel===c.id)
        const page=b.profiles?.find(p=>p.id===c.id)
        const shared=cp?.bindings.find(t=>t.channel===c.id)?.subId
        const prior=cp?.priorIds?.filter(x=>x.channel===c.id&&x.page===page?.token).map(x=>x.subId)||[]
        return {id:c.id,name:c.name,page:page?.token,shared,visits:row?.visitors||0,views:row?.views||0,clicks:row?.clicks||0,
            prior,assigned:!!shared||prior.length>0,metrics:totals(),sharedMetrics:totals()}
    })
    const data=new Map<string,Card>()
    function card(channel:string,product:string,video:string){
        const id=JSON.stringify([channel,product,video])
        let row=data.get(id)
        if(!row){
            row={channel,product,video,name:b.products.find(p=>p.id===product)?.name||product,clicks:0,active:false,metrics:totals()}
            data.set(id,row)
        }
        return row
    }
    for(const item of traffic.items)card(item.channel,item.product,item.video).clicks+=item.clicks
    for(const page of b.profiles||[]){
        if(!page.disabled)for(const x of profileItems(b,page)){
            if(!page.hidden.includes(x.id))card(page.id,x.id,x.video).active=true
        }
    }
    const byId=new Map<string,Card>()
    for(const t of cp?.videoTags||[]){
        if(!t.video||!t.product||!t.since||!t.link)continue
        const c=channels.find(c=>c.id===t.channel&&c.page===t.page)
        if(!c)continue
        const x=card(c.id,t.product,t.video)
        x.subId=t.subId;x.since=t.since
        byId.set(t.subId,x)
        if(day(t.since)<=last)c.assigned=true
    }
    const unattributed=totals(),all=totals(),assigned=totals()
    const from=first.replaceAll('-',''),to=last.replaceAll('-','')
    for(const x of (r?.rows||[]) as CoupangRow[]){
        if(!covered||x.date<from||x.date>to)continue
        add(all,x)
        const row=x.subId?byId.get(x.subId):undefined
        const c=x.subId?channels.find(c=>row?c.id===row.channel:c.shared===x.subId||c.prior.includes(x.subId)):undefined
        if(!c||row&&x.date<day(row.since!).replaceAll('-','')){add(unattributed,x);continue}
        add(c.metrics,x);add(assigned,x)
        add(row?row.metrics:c.sharedMetrics,x)
    }
    const items=[...data.values()].sort((a,b)=>b.metrics.commission-a.metrics.commission||b.clicks-a.clicks)
    return {channels,items,unattributed,all,assigned,covered,first,last}
}
