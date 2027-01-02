import {shoppingMetrics,type Metrics} from './shoppingMetrics'
import {day,ensure,amount,plan,reserve,times,validSource,type Board,type Pick,type PlanStrategy} from './shoppingOps'

const DAY=86400000
const empty={visitors:0,views:0,clicks:0,channels:[],items:[]}
type Evidence={videos:number;click:number;order:number;cancel:number;commission:number}
function collect(map:Map<string,Evidence>,key:string,m:Metrics){
    const s=map.get(key)||{videos:0,click:0,order:0,cancel:0,commission:0}
    if(m.click>0)s.videos++
    s.click+=m.click;s.order+=m.order;s.cancel+=m.cancel;s.commission+=m.commission
    map.set(key,s)
}
const rate=(m:Evidence|Metrics)=>m.click>0?m.order/m.click:0
const epc=(m:Evidence|Metrics)=>m.click>0?m.commission/m.click:0
const ratio=(v:number,reference:number)=>Math.max(0,Math.min(2,v/Math.max(reference,0.00001)))
// Shrink sparse results toward the channel. Negative adjustments stay in the sum.
function evaluate(s:Evidence,c:Metrics,total:Metrics){
    const baseRate=Math.max(.01,rate(c)),baseEpc=Math.max(1,epc(c))
    const conversion=(s.order+20*baseRate)/(s.click+20)
    const revenue=(s.commission+20*baseEpc)/(s.click+20)
    const cancellations=Math.min(1,Math.max(0,s.cancel)/Math.max(1,s.order))
    const value=(.4*ratio(conversion,baseRate)+.6*ratio(revenue,baseEpc))*(1-cancellations)
    const channel=.4*ratio(rate(c),Math.max(.01,rate(total)))+.6*ratio(epc(c),Math.max(1,epc(total)))
    const winner=s.click>=20&&s.order>=2&&s.order>s.cancel&&s.commission>0&&value>=.9
    const bonus=winner?Math.round(12*value+3*channel+Math.min(5,Math.log2(1+s.commission/1000))):
        s.click>=20&&(s.order<=s.cancel||s.commission<=0||value<.5)?-12:0
    return {winner,bonus,value}
}
export function planningReport(b:Board,now=Date.now()){
    return [b.cp?.report,b.cp?.planning].filter(r=>r&&r.end<day(now)&&r.end>=day(now-2*DAY)&&
        Date.parse(r.end)-Date.parse(r.start)>=29*DAY&&r.updated<=now+60000&&r.updated>now-2*DAY)
        .sort((a,b)=>b!.end.localeCompare(a!.end)||b!.updated-a!.updated)[0]
}

export function strategyFor(b:Board,now=Date.now()){
    const strategy:PlanStrategy={products:new Map(),hours:new Map(),excluded:new Set()}
    const cp=b.cp,report=planningReport(b,now)
    for(const page of b.profiles||[]){
        for(const id of page.hidden)strategy.excluded.add(id)
        if(page.disabled)for(const p of b.products)if(p.cp?.channel===page.id)strategy.excluded.add(p.id)
    }
    if(!cp||!report)return strategy
    const end=report.end,start=new Date(Date.parse(end)-29*DAY).toISOString().slice(0,10)
    const metrics=shoppingMetrics({...b,cp:{...cp,report}},empty,start,end)
    const products=new Map(b.products.map(p=>[p.id,p])),byProduct=new Map<string,Evidence>(),byHour=new Map<string,Evidence>()
    const dates=new Map<string,number>()
    for(const j of b.jobs)if(j.listing)dates.set(j.listing.video,j.listing.published)
    for(const page of b.profiles||[])for(const row of page.history?.videos||[])dates.set(row.video,row.published)
    for(const t of cp.videoTags||[])if(t.video&&t.published)dates.set(t.video,t.published)
    for(const x of metrics.items){
        const p=products.get(x.product)
        if(!x.subId||!p?.cp||p.cp.channel!==x.channel||!validSource(b,p)||strategy.excluded.has(p.id))continue
        collect(byProduct,p.id,x.metrics)
        const published=dates.get(x.video)
        if(published&&published<=now)collect(byHour,x.channel+'|'+new Date(published+9*3600000).toISOString().slice(11,13),x.metrics)
    }
    const channels=new Map(metrics.channels.map(c=>[c.id,c.metrics]))
    for(const [id,s] of byProduct){
        const channel=products.get(id)!.cp!.channel,c=channels.get(channel)!
        const {bonus,winner}=evaluate(s,c,metrics.assigned)
        strategy.products.set(id,{...s,bonus,winner,start,end,channelClick:c.click,channelOrder:c.order,channelCommission:c.commission})
    }
    for(const c of b.channels){
        const hours=new Map<string,number>()
        for(const t of times(c.slots)){
            const s=byHour.get(c.id+'|'+t.slice(0,2))
            if(!s||s.videos<2||s.click<30)continue
            const {value,winner}=evaluate(s,channels.get(c.id)!,metrics.assigned)
            if(winner)hours.set(t,value)
        }
        strategy.hours.set(c.id,hours)
    }
    return strategy
}

export const pickId=(x:Pick)=>[x.channel.id,x.product.id,x.at].join('|')
export function nextPlan(b:Board,date:string,now=Date.now(),strategy=strategyFor(b,now)){
    return plan(b.channels,b.products.filter(p=>validSource(b,p)),b.jobs,date,now,strategy)
}
export function winners(b:Board,picks:Pick[],limit:number,now=Date.now()){
    const spent=b.jobs.filter(j=>j.state!=='cancelled'&&day(j.created)===day(now)).reduce((n,j)=>n+j.cost,0)
    const capacity=Math.max(0,Math.min(limit,500-b.jobs.length,b.unit?Math.floor((b.budget-spent)/b.unit):limit))
    return picks.filter(x=>x.performance?.winner).sort((a,b)=>b.score-a.score||a.at.localeCompare(b.at)).slice(0,capacity)
}
export function authorizePlan(b:Board,input:any,now=Date.now()){
    if(input.enabled===false){
        if(b.recurring){b.recurring.enabled=false;b.recurring.message='다음 회차부터 중지했습니다. 접수된 작업은 제작 · 검수에서 확인하세요.'}
        return
    }
    ensure(input.enabled===true&&input.confirmed===true&&b.cp?.autoReport&&!b.paused,'쿠팡 자동 갱신과 제작 예약 승인을 확인하세요.')
    ensure(Array.isArray(input.channels)&&input.channels.length,'제작할 채널을 선택하세요.')
    const channels=b.channels.filter(c=>c.active&&c.account&&input.channels.includes(c.id))
    ensure(channels.length===input.channels.length,'활성 채널과 YouTube 계정 연결을 확인하세요.')
    const limit=amount(input.limit,50,1)
    ensure(limit*b.unit<=b.budget,'하루 제작비 한도 내에서 편수를 선택하세요.')
    b.recurring={enabled:true,channels:structuredClone(channels),connection:b.cp.connection,limit,unit:b.unit,budget:b.budget,
        approved:now,last:b.recurring?.last,message:'매일 15시 30분부터 내일 편성을 확인합니다.'}
}
export function validatePlan(b:Board){
    const a=b.recurring
    if(!a?.enabled)return
    if(!b.cp?.autoReport||a.connection!==b.cp.connection||b.unit!==a.unit||b.budget!==a.budget||
        a.channels.some(c=>JSON.stringify(c)!==JSON.stringify(b.channels.find(x=>x.id===c.id)))){
        a.enabled=false
        a.message='채널·예산 또는 쿠팡 설정 변경으로 반복 제작을 중지했습니다. 설정을 검토하고 다시 승인하세요.'
    }
}
export function queueTomorrow(b:Board,uuid:()=>string,now=Date.now()){
    validatePlan(b)
    const a=b.recurring
    if(!a?.enabled||b.paused||a.last===day(now)||now<Date.parse(day(now)+'T15:30:00+09:00'))return 0
    if(planningReport(b,now)?.end!==day(now-DAY)||b.cp?.reportError){
        a.message='어제까지의 30일 실적 갱신을 기다립니다.'
        return 0
    }
    const date=day(now+DAY),scope={...b,channels:a.channels}
    const strategy=strategyFor(b,now)
    const choices=winners(b,nextPlan(scope,date,now,strategy),a.limit,now)
    if(choices.length){
        reserve(scope,date,choices.map(pickId),uuid,now,strategy)
        for(const j of b.jobs.slice(-choices.length)){
            j.automatic=true
            j.detail='승인된 반복 제작 · '+date+' 공개 편성'
        }
    }
    a.last=day(now)
    a.message=date+' 성과 우선 '+choices.length+'편 접수'+(choices.length?'':' · 적격 상품과 빈 시간, 잔여 예산을 확인하세요.')
    b.log=[new Date(now).toISOString()+' '+a.message,...b.log].slice(0,60)
    return choices.length
}
