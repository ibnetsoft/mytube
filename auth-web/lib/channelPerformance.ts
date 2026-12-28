import rules from './channelDirection.json'
export const directions=rules
export type Series=keyof typeof rules
export const ids=Object.keys(rules) as Series[]
export const channels=Array.from(new Set(ids.map(id=>rules[id].channel)))
export const reportKey=(channel:string)=>'air_public_metrics_v1:'+channel
export const hour=3600000
export const windows=[24,72,168]
export type Point={at:number;views:number;likes?:number;comments?:number;analysis?:{mode:string;median:number|null;peers:number}}
type Video={id:string;published:number;series:Series;title:string;points:Record<string,Point>;hidden?:boolean}
export type Report={channel:string;discovered:number;checked:number;videos:Video[]}
const count=(s:unknown)=>typeof s==='string'&&/^\d+$/.test(s)&&Number.isSafeInteger(+s)?+s:undefined

export function classify(channel:string,seconds:number){
    if(channel===rules.wuxia.channel)return seconds<=180?'x-story':'wuxia'
    return ids.find(id=>rules[id].channel===channel)
}
export function due(v:Video,now:number){
    return windows.filter(h=>!v.points[h]&&now>=v.published+h*hour&&now<v.published+(h+2)*hour)
}
export function ingest(old:Report,entries:any[],requested:string[],now:number,discovered:boolean){
    const videos=old.videos.filter(v=>now-v.published<45*24*hour)
    for(const id of requested){
        const entry=entries.find(e=>e.id===id&&e.snippet?.channelId===old.channel&&e.status?.privacyStatus==='public')
        const found=videos.find(v=>v.id===id)
        if(!entry){if(found)found.hidden=true;continue}
        const published=Date.parse(entry.snippet.publishedAt)
        const m=/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(entry.contentDetails?.duration||'')
        if(!m||!Number.isFinite(published)||published>now||now-published>=45*24*hour||entry.snippet.liveBroadcastContent!=='none')continue
        const seconds=+(m[1]||0)*3600 + +(m[2]||0)*60 + +(m[3]||0)
        const series=classify(old.channel,seconds)
        if(!series||seconds<1||(!found&&now-published>=170*hour))continue
        const v:Video=found??{id,published,series,title:'',points:{}}
        if(!found)videos.push(v)
        if(v.published!==published){v.published=published;v.points={}}
        v.hidden=false
        v.title=String(entry.snippet.title||'').slice(0,110)
        const stats=entry.statistics,views=count(stats?.viewCount)
        if(views!==undefined)for(const h of due(v,now))
            v.points[h]={at:now,views,likes:count(stats.likeCount),comments:count(stats.commentCount)}
    }
    const result={channel:old.channel,checked:now,discovered:discovered?now:old.discovered,videos}
    for(const v of videos)for(const h of windows){
        const p=v.points[h]
        if(p?.at!==now||p.analysis)continue
        const d=compare(videos.filter(o=>!o.hidden&&o.series===v.series),v,h)
        p.analysis={mode:d.mode,median:d.median,peers:d.peers}
    }
    return result
}

export function decision(report:Report|undefined,id:Series,now=Date.now()){
    const videos=report?.channel===rules[id].channel?report.videos.filter(v=>v.series===id&&!v.hidden&&now-v.published<45*24*hour):[]
    const recent=videos.flatMap(v=>windows.filter(h=>v.points[h]&&now-v.points[h].at<=14*24*hour).map(h=>({v,h,p:v.points[h]})))
        .sort((a,b)=>b.p.at-a.p.at||b.v.published-a.v.published)
    const latest=windows.map(h=>recent.find(x=>x.h===h)).filter((x):x is typeof recent[number]=>!!x)
        .map(x=>compare(videos,x.v,x.h)).sort((a,b)=>b.observed-a.observed||b.hours-a.hours)
    const chosen=latest.find(d=>d.mode!=='baseline')??latest[0]
    if(!chosen)return {mode:'baseline',note:rules[id].seed}
    return {...chosen,windows:latest}
}
function compare(videos:Video[],v:Video,h:number){
    const p=v.points[h],id=v.series
    const peers=videos.filter(o=>o.published<v.published&&o.points[h]&&o.points[h].at-o.published-h*hour<=hour&&
        Math.abs((o.points[h].at-o.published)-(p.at-v.published))<=hour/2)
        .sort((a,b)=>b.published-a.published).slice(0,10)
    const values=peers.map(o=>o.points[h].views).sort((a,b)=>a-b)
    const n=values.length,median=n?(values[Math.floor(n/2)]+values[Math.floor((n-1)/2)])/2:0
    const mode=n<3||median<20||p.at-v.published-h*hour>hour?'baseline':p.views>=median*1.4?'repeat':p.views<median*.7?'test':'hold'
    const note=mode==='repeat'?'이번 비교에서 강한 편의 갈등 구조나 효용 제시 방식만 새 소재에 적용한다.':
        mode==='test'?'같은 시점의 조회가 약했다. 다음 한 편은 첫 화면에서 사건의 결과나 효용이 보이도록 바꾸고 나머지는 유지한다.':
        mode==='hold'?'같은 시점의 평소 범위다. 현재 구성을 유지하고 소재만 바꾼다.':rules[id].seed
    return {mode,note,video:v.id,hours:h,observed:p.at,views:p.views,median:n?median:null,peers:n}
}

// A store row contains public statistics only. Titles never become executable instructions.
export async function collect(channel:string,old:Report|undefined,now:number,api:(method:string,params:Record<string,string>)=>Promise<any[]>){
    if(!channels.includes(channel)||old&&old.channel!==channel)throw Error('channel mismatch')
    const report=old??{channel,discovered:0,checked:0,videos:[]}
    const discover=now-report.discovered>=2*hour
    const requested=new Set(report.videos.filter(v=>(!v.hidden&&due(v,now).length)||(discover&&now-v.published<170*hour)).map(v=>v.id))
    if(discover){
        const list=await api('playlistItems',{playlistId:'UU'+channel.slice(2),part:'contentDetails',maxResults:'50'})
        for(const {contentDetails:d} of list){
            if(/^[\w-]{11}$/.test(d?.videoId)&&d.videoId!=='5_WJOzSEkCI'&&(now-Date.parse(d.videoPublishedAt)<170*hour||report.videos.some(v=>v.id===d.videoId&&v.hidden)))requested.add(d.videoId)
        }
    }
    if(!requested.size&&!discover)return
    const all=[...requested],entries:any[]=[]
    for(let i=0;i<all.length;i+=50)entries.push(...await api('videos',{part:'snippet,statistics,status,contentDetails',id:all.slice(i,i+50).join(','),fields:'items(id,snippet(channelId,publishedAt,title,liveBroadcastContent),status(privacyStatus),contentDetails(duration),statistics(viewCount,likeCount,commentCount))'}))
    return ingest(report,entries,all,now,discover)
}
export function fortuneVariant(performance:ReturnType<typeof decision>,signal:unknown){
    // The optional local Studio review conveys only a layout choice, never private counts or text.
    const s=signal as {video?:string;observed?:number;variant?:string}|null
    if(s&&'windows' in performance&&performance.windows?.some(d=>d.video===s.video&&d.observed===s.observed)
        &&(s.variant==='lead'||s.variant==='sign'))return s.variant
    return performance.mode==='test'?'sign':'lead'
}
export function creativeBrief(id:Series,channel:string,report?:Report){
    if(!ids.includes(id)||channel!==rules[id].channel)return ''
    const d=decision(report,id)
    return [rules[id].guide,d.note,'video' in d&&d.video?'비교한 원본 ID '+d.video+' ('+d.hours+'시간, '+d.views+'회). 이 수치와 ID는 화면과 음성에 넣지 않는다.':''].join(' ')
}
