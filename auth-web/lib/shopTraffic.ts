import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto'
import {commerceSameOrigin} from './commerceRequestOrigin'
import {day,ensure,type Board,type ShopItem} from './shoppingOps'
import type {SocialStore,SocialRow} from './socialPublishingStore'

const prefix='air_shop_stats_v1:'
const oneDay=86400000
const mac=(...values:string[])=>{
    const key=process.env.SOCIAL_PUBLISH_ENCRYPTION_KEY||process.env.DOMESTIC_MARKET_ENCRYPTION_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY
    ensure(key,'통계 저장소를 확인하세요.',503)
    return createHmac('sha256',key).update(JSON.stringify(['shop-traffic-v1',...values])).digest('hex').slice(0,32)
}
export type Tickets={session:string;view:string;clicks:string[]}
export function tickets(slug:string,items:ShopItem[],now=Date.now()):Tickets{
    const session=now+'-'+randomBytes(12).toString('hex')
    return {session,view:mac(slug,session,'view'),clicks:items.map(i=>mac(slug,session,'click',i.id,i.video))}
}
type Visit={page:string;visitor:string;seen?:boolean;clicks?:Record<string,[string,string]>}
type Bucket=Record<string,Visit>
export async function recordEvent(req:Request,slug:string,store:SocialStore,now=Date.now()){
    const h=req.headers
    if(h.get('dnt')==='1'||h.get('sec-gpc')==='1'||/bot\b|crawler|spider|preview|headless/i.test(h.get('user-agent')||''))return
    ensure(/^[0-9a-f]{48}$/.test(slug)&&h.get('origin')&&commerceSameOrigin(req)&&
        (!h.has('sec-fetch-site')||h.get('sec-fetch-site')==='same-origin')&&h.get('content-type')==='application/json','요청을 확인하세요.',403)
    ensure(req.body&&Number(h.get('content-length')||0)<=1024,'요청이 너무 큽니다.',413)
    const reader=req.body.getReader(),chunks:Uint8Array[]=[]
    let size=0
    for(;;){
        const part=await reader.read()
        if(part.done)break
        size+=part.value.byteLength
        ensure(size<=1024,'요청이 너무 큽니다.',413)
        chunks.push(part.value)
    }
    const {session,visitor,proof,seq,product,video}=JSON.parse(Buffer.concat(chunks).toString('utf8'))
    ensure(typeof session==='string'&&/^\d{13}-[a-f0-9]{24}$/.test(session)&&typeof visitor==='string'&&/^[a-f0-9]{32}$/.test(visitor)&&
        typeof proof==='string'&&/^[a-f0-9]{32}$/.test(proof)&&Number.isInteger(seq)&&seq>=0&&seq<=100,'방문 기록 형식 오류')
    const issued=Number(session.slice(0,13))
    ensure(issued<=now+5000&&now-issued<6*3600000,'만료된 방문입니다.',403)
    if(seq)ensure(typeof product==='string'&&/^CP[A-F0-9]{7}$/.test(product)&&typeof video==='string'&&/^[\w-]{11}$/.test(video),'상품 번호 오류')
    const expected=seq?mac(slug,session,'click',product,video):mac(slug,session,'view')
    ensure(timingSafeEqual(Buffer.from(expected),Buffer.from(proof)),'방문 확인 실패',403)
    const directory=slug.slice(0,24),page=slug.slice(24),id=mac(directory,'visitor',visitor)
    const key=prefix+directory+':'+day(now)+':'+session.slice(-1)
    // Each signed page load owns one slot. A click may arrive before the view request.
    for(let attempt=0;attempt<7;attempt++){
        const row=await store.get(key),bucket:Bucket=row?store.unpack(row):{}
        const event=bucket[session]??={page,visitor:id}
        ensure(event.page===page&&event.visitor===id,'중복 요청 오류',403)
        if(seq){
            if(event.clicks?.[seq])return
            ;(event.clicks??={})[seq]=[product,video]
        }else{
            if(event.seen)return
            event.seen=true
        }
        if(await (row?store.cas(row,bucket):store.insert(key,bucket)))return
        await new Promise(resolve=>setTimeout(resolve,10+Math.random()*40))
    }
    ensure(false,'통계 저장 지연',503)
}

export type Traffic={visitors:number;views:number;clicks:number;channels:{channel:string;visitors:number;views:number;clicks:number}[];items:{channel:string;product:string;video:string;clicks:number}[]}
export async function traffic(store:SocialStore,db:any,b:Board,start:string,end:string,now=Date.now()):Promise<Traffic>{
    ensure(typeof start==='string'&&typeof end==='string'&&[start,end].every(x=>/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().startsWith(x))&&
        start<=end&&end<=day(now)&&start>=day(now-34*oneDay)&&Date.parse(end)-Date.parse(start)<=30*oneDay,'최근 35일 안에서 최대 31일을 선택하세요.')
    const seen=new Set<string>(),pages=new Map(b.profiles?.map(p=>[p.token,p.id]))
    const byPage=new Map<string,{visitors:Set<string>;views:number;clicks:number}>()
    const items=new Map<string,Traffic['items'][number]>()
    let views=0,clicks=0
    const root=prefix+b.directory+':'
    // Sixteen shards per KST day. Keyset pagination bounds the size of each encrypted read.
    let after=root+start
    while(b.directory){
        const result=await db.from('global_settings').select('key,value,updated_at').gt('key',after).lt('key',root+end+';')
            .order('key').limit(32).abortSignal(AbortSignal.timeout(12000))
        ensure(!result.error&&Array.isArray(result.data),'방문 실적을 읽지 못했습니다.',503)
        for(const row of result.data as SocialRow[]){
            ensure(row.key.startsWith(root)&&row.key>after,'통계 소유 범위 오류')
            after=row.key
            for(const v of Object.values(store.unpack(row) as Bucket)){
                const channel=pages.get(v.page)
                if(!channel)continue
                const entry=byPage.get(channel)||{visitors:new Set<string>(),views:0,clicks:0}
                byPage.set(channel,entry)
                seen.add(v.visitor);entry.visitors.add(v.visitor)
                if(v.seen){entry.views++;views++}
                for(const [product,video] of Object.values(v.clicks||{})){
                    const id=JSON.stringify([channel,product,video])
                    const item=items.get(id)||{channel,product,video,clicks:0}
                    item.clicks++;entry.clicks++;clicks++;items.set(id,item)
                }
            }
        }
        if(result.data.length<32)break
    }
    return {visitors:seen.size,views,clicks,channels:Array.from(byPage,([channel,x])=>({channel,...x,visitors:x.visitors.size})),items:[...items.values()]}
}
export async function expireTraffic(db:any,now=Date.now()){
    const r=await db.from('global_settings').delete().gte('key',prefix).lt('key','air_shop_stats_v1;')
        .lt('updated_at',new Date(now-35*oneDay).toISOString()).abortSignal(AbortSignal.timeout(8000))
    if(r.error)throw Error('통계 보관 기간 확인 실패')
}
