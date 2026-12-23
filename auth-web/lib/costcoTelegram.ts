import {request} from 'node:https'
import type {CommercePricing} from './commercePricing'
import {CatalogError} from './costcoCatalog'
import {clearance,estimate,type Book} from './costcoSourcing'

export type TelegramAccess={bot:string;chat:string}
export type Alerts={
    enabled:boolean; changes:boolean; profit:boolean; onlyProfit:boolean
    since:number; retry:number; message:string; sent:number
}
type Seen={signal?:number; qualified?:boolean}
export type AlertHistory={since:number;source:string;seen:Record<string,Seen>;sending?:boolean}
export const noAlerts:Alerts={enabled:false,changes:true,profit:true,onlyProfit:false,since:0,retry:0,message:'',sent:0}
export function telegramConfig(input:any,previous?:TelegramAccess){
    if(input.clearTelegram)return {access:undefined,alerts:{...noAlerts}}
    let access=previous
    if(input.bot||input.chat){
        const bot=String(input.bot||'').trim(),chat=String(input.chat||'').trim()
        if(!/^\d{5,16}:[A-Za-z0-9_-]{25,100}$/.test(bot)||!(/^-?[1-9]\d{0,18}$/.test(chat)))
            throw new CatalogError('봇 토큰과 숫자 채팅 ID를 함께 입력하세요.')
        access={bot,chat}
    }
    const enabled=input.alertsEnabled===true,changes=input.changes===true,profit=input.profit===true
    if(enabled&&!access)throw new CatalogError('텔레그램 봇과 수신 채팅을 먼저 설정하세요.')
    if(enabled&&!changes&&!profit)throw new CatalogError('받을 알림을 하나 이상 선택하세요.')
    return {access,alerts:{...noAlerts,enabled,changes,profit,onlyProfit:input.onlyProfit===true,since:Date.now()}}
}

const won=(n:number)=>n.toLocaleString('ko-KR')+'원'
export function digest(book:Book,prefs:Alerts,policy:CommercePricing|null,now:number){
    if(!prefs.enabled||!book.source||!book.last||book.failed||book.errors?.length||book.scan||
        !book.started||now-book.started>=36*3600000||now-book.last>=36*3600000)return null
    const last=book.alerts?.since===prefs.since&&book.alerts.source===book.source?book.alerts:undefined
    if(last?.sending)return null
    const history:AlertHistory={source:book.source,since:prefs.since,seen:{}}
    const entries:{text:string;score:number}[]=[]
    for(const [key,item] of Object.entries(book.items)){
        if(item.at!==book.last||item.stock!=='inStock'||!item.price)continue
        const old=last?.seen[key]||{},next={...old}
        const q=estimate(item,policy,now,book.last)
        const change=prefs.changes&&item.at>=prefs.since&&old.signal!==item.at&&item.signals.length>0
        const freshProfit=prefs.profit&&q.qualified&&!old.qualified&&
            Math.max(item.at,item.checked||0)>=prefs.since
        if(q.profit!==null)next.qualified=q.qualified
        if(Object.keys(next).length)history.seen[key]=next
        if(!(change||freshProfit)||(prefs.onlyProfit&&!q.qualified))continue
        if(change){next.signal=item.at;history.seen[key]=next}
        const tags=change?[...item.signals]:[]
        if(change&&clearance(item.price)&&!tags.includes('신규 끝자리'))tags.push('끝자리 후보')
        if(q.qualified)tags.push('수익 후보')
        const cost=change&&item.previous&&item.previous>item.price?
            won(item.previous)+' → '+won(item.price)+' (−'+won(item.previous-item.price)+')':won(item.price)
        const lines=[tags.join(' · '),item.name.replace(/[\r\n]/g,' ').slice(0,100)+' #'+item.code,'매입 '+cost]
        if(q.market&&q.profit!==null)lines.push('네이버 '+won(q.market)+' / 예상 이익 '+won(q.profit)+' ('+q.margin+'%)')
        if(item.url.length<=240)lines.push(item.url)
        entries.push({text:lines.join('\n'),score:q.profit??0})
    }
    if(!entries.length)return {history,text:''}
    entries.sort((a,b)=>b.score-a.score)
    let text='AIR 코스트코 소싱 · '+entries.length+'건',count=0
    for(const entry of entries.slice(0,8)){
        if(text.length+entry.text.length>3700)break
        text+='\n\n'+entry.text
        count++
    }
    if(count<entries.length)text+='\n\n외 '+(entries.length-count)+'건'
    return {history,text:text+'\n\n전체 보기 https://studio.airing.work/admin/costco'}
}

type Delivery='sent'|'unknown'|'rejected'|{retry:number}
export function delivery(status:number,body:any):Delivery{
    if(status===200&&body?.ok===true&&Number.isInteger(body?.result?.message_id))return 'sent'
    if(status===429&&body?.ok===false)return {retry:Math.max(300,Number(body.parameters?.retry_after)||300)}
    return status>=400&&status<500?'rejected':'unknown'
}

// Keep bot credentials out of fetch URL telemetry, application errors and stored delivery status.
export function sendTelegram(access:TelegramAccess,text:string):Promise<Delivery>{
    return new Promise(resolve=>{
        const body=JSON.stringify({chat_id:access.chat,text,link_preview_options:{is_disabled:true}})
        const req=request({hostname:'api.telegram.org',path:'/bot'+access.bot+'/sendMessage',method:'POST',
            signal:AbortSignal.timeout(9000),headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}},
        res=>{
            let data=''
            res.setEncoding('utf8')
            res.on('data',part=>{data+=part;if(data.length>64000)res.destroy()})
            res.on('error',()=>resolve('unknown'))
            res.on('close',()=>{if(!res.complete)resolve('unknown')})
            res.on('end',()=>{try{resolve(delivery(res.statusCode||0,JSON.parse(data)))}catch{resolve('unknown')}})
        })
        req.on('error',()=>resolve('unknown'))
        req.end(body)
    })
}

export async function notify(book:Book,prefs:Alerts,access:TelegramAccess,policy:CommercePricing|null,
    persist:()=>Promise<void>,send=sendTelegram){
    const now=Date.now()
    if(!prefs.enabled||prefs.retry>now)return
    if(book.alerts?.sending&&book.alerts.since===prefs.since){
        prefs.message='직전 전송 결과 미확인 · 채팅 확인 후 알림 설정을 다시 저장하세요.'
        prefs.enabled=false
        return
    }
    const batch=digest(book,prefs,policy,now)
    if(!batch)return
    const previous=book.alerts
    book.alerts=batch.history
    if(!batch.text){prefs.retry=0;prefs.message='';return}
    // Checkpoint before sending. Never retry an ambiguous network result automatically.
    batch.history.sending=true
    await persist()
    const result=await send(access,batch.text).catch(()=>'unknown' as const)
    if(result==='sent'){
        delete batch.history.sending
        prefs.sent=Date.now();prefs.message='';prefs.retry=0
    }else if(typeof result==='object'){
        book.alerts=previous
        prefs.retry=Date.now()+result.retry*1000
        prefs.message='텔레그램 요청 제한 · 대기 후 다시 시도합니다.'
    }else{
        prefs.enabled=false
        prefs.message=result==='rejected'?'전송 거절 · 봇 토큰과 채팅 ID를 확인하세요.':'전송 결과 미확인 · 중복 방지를 위해 알림을 중지했습니다.'
    }
}
