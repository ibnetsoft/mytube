import {availableForProfile,checkLifetime,ensure,productIdentity,validSource,type Board,type Job,type Offer,type ShopHistory,type ShopProfile,type ShopVideo} from './shoppingOps'
import {productURL} from './coupangPartners'

const film=/^[\w-]{11}$/
const hour=3600000
type Access=(account:string)=>Promise<string>
type Video={id:string;snippet:{channelId:string;title:string;description:string;publishedAt:string;liveBroadcastContent?:string};status:{privacyStatus:string;uploadStatus:string};contentDetails?:{duration?:string};fileDetails?:{videoStreams?:{widthPixels:number;heightPixels:number;rotation?:string}[]}}
type Request=(path:string,params:Record<string,string>)=>Promise<any>
const norm=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,'')
const source=(b:Board,page:ShopProfile)=>b.products.filter(p=>p.cp?.channel===page.id&&validSource(b,p))

// Use exact identifiers first. All explicit references must agree on the same variant.
export function matchProduct(products:Offer[],text:string){
    const hints:{method:string;matches:Offer[]}[]=[]
    const links=text.match(/https:\/\/[^\s<>"']+/gi)||[]
    for(const raw of links){
        const url=raw.replace(/[.,;!?)\]]+$/,'')
        let u:URL
        try{u=new URL(url)}catch{continue}
        if(['coupa.ng','link.coupang.com'].includes(u.hostname))
            hints.push({method:'제휴 링크',matches:products.filter(p=>p.link===u.href)})
        else if(['www.coupang.com','coupang.com','m.coupang.com'].includes(u.hostname)&&u.pathname.includes('/products/')){
            try{
                const clean=productURL(url)
                hints.push({method:'쿠팡 상품 주소',matches:products.filter(p=>p.url===clean.url)})
            }catch{return {method:'상품 주소 확인'}}
        }
    }
    const plain=text.replace(/https:\/\/\S+/gi,' ')
    for(const code of new Set(plain.toUpperCase().match(/\bCP[0-9A-F]{7}\b/g)||[]))
        hints.push({method:'상품번호',matches:products.filter(p=>p.id===code)})
    const lines=new Set(plain.split(/\r?\n/).map(norm))
    const names=products.filter(p=>norm(p.name).length>=8&&lines.has(norm(p.name)))
    if(names.length)hints.push({method:'상품명 일치',matches:names})
    const first=hints[0]?.matches[0]
    if(!first||hints.some(h=>h.matches.length!==1||h.matches[0].id!==first.id))
        return {method:hints.length?'상품 정보 확인':'상품 미확인'}
    return {method:hints[0].method,product:first}
}

export function shortFormat(v:Video){
    const d=/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(v.contentDetails?.duration||'')
    const duration=d?Number(d[1]||0)*3600+Number(d[2]||0)*60+Number(d[3]||0):0
    if(!duration||duration>180||duration>60&&Date.parse(v.snippet.publishedAt)<Date.parse('2024-10-15')||
        ['live','upcoming'].includes(v.snippet.liveBroadcastContent||''))return 'skip'
    const s=v.fileDetails?.videoStreams?.[0]
    if(!s||!(s.widthPixels>0&&s.heightPixels>0)||s.rotation==='other')return 'review'
    const rotated=['clockwise','counterClockwise'].includes(s.rotation||'')
    return (rotated?s.heightPixels<=s.widthPixels:s.widthPixels<=s.heightPixels)?'short':'skip'
}

function api(token:string):Request{
    return async(path,params)=>{
        const r=await fetch('https://www.googleapis.com/youtube/v3/'+path+'?'+new URLSearchParams(params),{
            headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(6500)})
        const body=await r.json()
        if(!r.ok&&body?.error?.errors?.[0]?.reason==='invalidPageToken')throw Error('cursor')
        ensure(r.ok&&!body.error&&Array.isArray(body.items),'YouTube 응답을 확인하세요.')
        return body
    }
}
async function videos(request:Request,page:ShopProfile,ids:string[],details=false){
    const map=new Map<string,Video>()
    if(!ids.length)return map
    const response=await request('videos',{id:ids.join(','),part:details?'snippet,status,contentDetails,fileDetails':'snippet,status',
        fields:'items(id,status(privacyStatus,uploadStatus),snippet(channelId,publishedAt'+(details?',title,description,liveBroadcastContent),contentDetails(duration),fileDetails(videoStreams(widthPixels,heightPixels,rotation))':')')+')'})
    for(const v of response.items){
        ensure(ids.includes(v?.id)&&!map.has(v.id)&&v.snippet?.channelId===page.account&&v.status?.privacyStatus&&v.status?.uploadStatus,'채널 또는 영상 확인 실패')
        map.set(v.id,v)
    }
    return map
}
const status=(v?:Video)=>!v?'unavailable':v.status.privacyStatus!=='public'?v.status.privacyStatus:
    v.status.uploadStatus==='processed'?'public':'unavailable'
function jobVideos(b:Board,page:ShopProfile){
    const jobs=new Map<string,Job>()
    for(const j of b.jobs){
        if(j.state!=='sent'||!j.approved||!j.product.cp||j.channel.id!==page.id||j.channel.account!==page.account)continue
        if(j.preview?.privacy==='schedule'&&!j.listing&&Date.parse(j.at)>Date.now())continue
        const id=j.listing?.video||/^https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})$/.exec(j.remote||'')?.[1]
        if(id&&film.test(id))jobs.set(id,j)
    }
    return jobs
}
function state(page:ShopProfile):ShopHistory{
    return page.history??={videos:[],scanned:0}
}
function watchList(b:Board,page:ShopProfile){
    const list=new Map<string,number>()
    for(const v of page.history?.videos||[])if(v.product)list.set(v.video,v.checked)
    for(const [video,j] of jobVideos(b,page))list.set(video,j.listing?.checked||j.lastCheck||0)
    return Array.from(list).sort((a,b)=>a[1]-b[1])
}
function updateVisibility(b:Board,page:ShopProfile,ids:string[],rows:Map<string,Video>,now:number){
    const jobs=jobVideos(b,page),h=state(page)
    for(const id of ids){
        const v=rows.get(id),s=status(v),j=jobs.get(id),published=Date.parse(v?.snippet.publishedAt||'')
        const live=s==='public'&&published>0&&published<=now+60000
        if(j){
            j.lastCheck=now
            if(j.listing)j.listing.checked=now
            if(live){
                j.listing={video:id,published,checked:now}
                j.publication='verified_public'
                j.detail='YouTube 공개 확인'
            }else{
                j.publication='verified_'+(s==='public'?'unavailable':s)
                j.detail='비공개·일부 공개 또는 영상 확인 불가로 상품 페이지에서 제외했습니다.'
            }
        }
        const entry=h.videos.find(x=>x.video===id)
        if(entry){
            entry.state=live?'public':s==='public'?'unavailable':s
            entry.checked=now
            if(live)entry.published=published
            else delete entry.title
        }
    }
    h.lastCheck=now
}
function assign(entry:ShopVideo,p:Offer,method:string){
    entry.product=p.id
    entry.identity=productIdentity(p)
    entry.method=method
}

async function scan(b:Board,page:ShopProfile,request:Request,now:number){
    const h=state(page)
    if(!h.playlist){
        const res=await request('channels',{mine:'true',part:'contentDetails',fields:'items(id,contentDetails(relatedPlaylists(uploads)))'})
        const playlist=res.items.find((c:any)=>c.id===page.account)?.contentDetails?.relatedPlaylists?.uploads
        ensure(typeof playlist==='string'&&playlist,'YouTube 업로드 목록을 확인하세요.')
        h.playlist=playlist
    }
    const res=await request('playlistItems',{part:'contentDetails',playlistId:h.playlist,maxResults:'50',
        ...(h.cursor?{pageToken:h.cursor}:{}),fields:'nextPageToken,items(contentDetails(videoId))'})
    const ids:string[]=Array.from(new Set<string>(res.items.map((i:any)=>i?.contentDetails?.videoId).filter((id:any)=>typeof id==='string'&&film.test(id))))
    const rows=await videos(request,page,ids,true)
    const jobs=jobVideos(b,page),products=source(b,page)
    updateVisibility(b,page,ids,rows,now)
    if(!h.cursor){h.scanned=0;h.limited=false}
    const existing=new Map(h.videos.map(x=>[x.video,x]))
    for(const v of rows.values()){
        if(status(v)!=='public'||jobs.has(v.id))continue
        const published=Date.parse(v.snippet.publishedAt),format=shortFormat(v)
        if(!(published>0&&published<=now+60000)||format==='skip')continue
        const old=existing.get(v.id)
        if(old?.product)continue
        const hint=matchProduct(products,v.snippet.title+'\n'+v.snippet.description)
        const item:ShopVideo={video:v.id,published,checked:now,state:'public',title:v.snippet.title.slice(0,100),method:format==='review'?'세로 영상 확인':hint.method}
        if(format==='short'&&hint.product)assign(item,hint.product,hint.method)
        existing.set(v.id,item)
    }
    const all=[...existing.values()].sort((a,b)=>b.published-a.published)
    const linked=all.filter(x=>x.product),review=all.filter(x=>!x.product&&x.state==='public')
    if(review.length>50||linked.length>500)h.limited=true
    h.videos=[...linked.slice(0,500),...review.slice(0,50)]
    h.scanned+=ids.length
    h.cursor=res.nextPageToken||undefined
    if(!h.cursor)h.finished=now
}


const canScan=(b:Board,p:ShopProfile)=>!!b.cp&&source(b,p).length>0
const needed=(b:Board,p:ShopProfile)=>!!p.account&&(canScan(b,p)||watchList(b,p).length>0)
export const trackProfiles=(b:Board)=>!!b.profiles?.some(p=>needed(b,p))

// The watch queue is independent of the uploads cursor. A failed scan cannot block takedowns.
async function refresh(b:Board,page:ShopProfile,access:Access,force:boolean,now:number){
    const h=state(page)
    const ids=watchList(b,page).filter(([,at])=>force||at+600000<=now).slice(0,50).map(([id])=>id)
    const discover=canScan(b,page)&&(force||!!h.cursor||!h.finished||now-h.finished>=checkLifetime)
    if(!ids.length&&!discover)return
    h.attempt=now
    try{
        const request=api(await access(page.account))
        if(ids.length)updateVisibility(b,page,ids,await videos(request,page,ids),now)
        if(discover)await scan(b,page,request,now)
        delete h.error
    }catch(e){
        if(e instanceof Error&&e.message==='cursor'){delete h.cursor;delete h.finished}
        h.error='YouTube 조회가 지연되고 있습니다. 채널 연결과 API 한도를 확인하세요. 자동으로 다시 시도합니다.'
    }
}
export async function refreshProfiles(b:Board,access:Access,channel?:string,now=Date.now()){
    const pages=b.profiles||[]
    if(channel!==undefined){
        const page=pages.find(p=>p.id===channel)
        ensure(page?.account&&needed(b,page),'먼저 YouTube 계정과 해당 채널의 쿠팡 상품을 연결하세요.')
        ensure(now-(page.history?.attempt||0)>10000,'10초 후 다시 시도하세요.')
        await refresh(b,page,access,true,now)
        return
    }
    const due=pages.filter(p=>needed(b,p)&&now-(p.history?.attempt||0)>120000&&(
        watchList(b,p).some(([,at])=>at+600000<=now)||
        (canScan(b,p)&&(p.history?.cursor||!p.history?.finished||now-p.history.finished>=checkLifetime))))
    due.sort((a,b)=>(a.history?.attempt||0)-(b.history?.attempt||0))
    await Promise.all(due.slice(0,4).map(page=>refresh(b,page,access,false,now)))
}
export async function bindHistory(b:Board,access:Access,input:any){
    const page=b.profiles?.find(p=>p.id===input.channel),id=input.video
    ensure(page?.account&&typeof id==='string'&&film.test(id)&&input.confirmed===true,'채널과 쇼츠 영상 ID를 확인하세요.')
    ensure(!jobVideos(b,page).has(id),'제작 승인 기록이 있는 영상의 상품은 바꿀 수 없습니다.')
    const p=source(b,page).find(p=>p.id===input.product)
    ensure(p&&availableForProfile(b,page,p),'사용권·상품 정보·재고가 유효한 쿠팡 상품을 선택하세요.')
    const rows=await videos(api(await access(page.account)),page,[id],true),v=rows.get(id)
    const now=Date.now(),published=Date.parse(v?.snippet.publishedAt||'')
    ensure(v&&status(v)==='public'&&published>0&&published<=now&&shortFormat(v)!=='skip','채널에 공개된 쇼츠인지 확인하세요.')
    const h=state(page)
    ensure(h.videos.filter(x=>x.product&&x.video!==id).length<500,'채널별 기존 영상 연결 한도는 500개입니다.')
    const entry:ShopVideo={video:id,published,checked:now,state:'public',title:v.snippet.title.slice(0,100),method:'직접 확인'}
    assign(entry,p,'직접 확인')
    h.videos=[entry,...h.videos.filter(x=>x.video!==id)]
}
