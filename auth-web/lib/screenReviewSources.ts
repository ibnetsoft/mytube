import { load } from 'cheerio'
import type { ReviewAsset, ReviewCollection } from './screenReview'

export function cleanTitle(value: unknown) {
    if (typeof value !== 'string' || /[\x00-\x1f]/.test(value)) return ''
    const name = value.normalize('NFC').trim().replace(/\s+/g, ' ')
    return name.length <= 100 && /[\p{L}\p{N}]/u.test(name) ? name : ''
}

const key = (s:string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
const service = 'https://www.netflix.com'
const agent = 'AIRStudioMediaReview/1.0 (+https://studio.airing.work)'
async function read(url:string, signal:AbortSignal, redirects=2):Promise<string> {
    // Requests are built here only from a title path or numeric IDs. Never follow page-supplied URLs.
    const res = await fetch(url, {headers:{'User-Agent':agent},redirect:'manual',cache:'no-store',signal})
    if (res.status>=300 && res.status<400 && redirects && res.headers.has('location')) {
        const next=new URL(res.headers.get('location')!,url)
        if (next.origin===new URL(url).origin && !next.username && !next.password)
            return read(next.href,signal,redirects-1)
    }
    if (!res.ok || !res.body) return ''
    const reader = res.body.getReader(), decoder = new TextDecoder()
    let total = 0, html = ''
    for (;;) {
        const {value,done} = await reader.read()
        if (done) return html + decoder.decode()
        total += value.byteLength
        if (total > 4500000) { await reader.cancel(); return '' }
        html += decoder.decode(value,{stream:true})
    }
}

export function titleLinks(html:string) {
    const ids = Array.from(new Set(Array.from(html.matchAll(/https?:\/\/(?:www\.)?netflix\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?title\/(\d{6,10})\b/gi), m=>m[1])))
    const entity = html.match(/"wgWikibaseItemId"\s*:\s*"(Q\d+)"/)?.[1] ||
        html.match(/wikidata\.org\/wiki\/(Q\d+)\b/)?.[1]
    return {ids,entity}
}

function cdn(value:unknown, video=false) {
    if (typeof value!=='string' || value.length>2048) return ''
    try {
        const url = new URL(value)
        if (url.protocol==='https:' && !url.username && !url.password && !url.port &&
            /\.(nflxso|nflximg)\.net$/.test(url.hostname) &&
            (video ? /^\/so\/.*\.mp4$/i : /\.(jpg|jpeg|png|webp|avif)$/i).test(url.pathname)) return url.href
    } catch {}
    return ''
}

export function parseNetflix(html:string, id:string, titles:string[]) {
    const $ = load(html)
    const name = $('h1').first().text().trim()
    if (!name || !titles.some(n=>key(n)===key(name))) return
    const source = service+'/kr/title/'+id
    const assets:ReviewAsset[] = []
    const meta = (s:string)=>$('meta[property="og:'+s+'"]').attr('content') || ''
    const summary = meta('description').slice(0,400)
    const seen = new Set<string>()
    function add(kind:ReviewAsset['kind'], url:string, label:string, description:string, duration=0, poster='') {
        if (!url || seen.has(new URL(url).pathname) || assets.length>=48) return
        seen.add(new URL(url).pathname)
        assets.push({kind,url,label,description,duration,poster,source,credit:'Netflix · '+name})
    }
    add('image',cdn(meta('image')),'대표 이미지',summary)
    $('[data-uia="episode-card"], [data-uia="video-card-container"]').each((i,el)=>{
        const card=$(el), desc=(card.find('span,p,h3').filter((_,node)=>!$(node).children().length).toArray().map(node=>$(node).text()).join(' ') || card.text()).trim().replace(/^(?:\d+시간\s*)?(?:\d+분\s*)?(?:\d+초\s*)?/,'')
        add('image',cdn(card.find('img').first().attr('src')),desc.slice(0,38)||'스틸 '+(i+1),desc.slice(0,320))
    })
    // Only the public promotional video and explicitly labelled promotional cards. No episode streams.
    const trailers = $('script[type="application/ld+json"]').toArray()
    for (const el of trailers) {
        try {
            const item=JSON.parse($(el).text())
            const tr=item.trailer
            if (!tr || key(item.name)!==key(name)) continue
            const time=/^PT(?:(\d+)M)?(?:(\d+)S)?$/.exec(tr.duration)
            const seconds=time ? Number(time[1]||0)*60+Number(time[2]||0) : 0
            if (seconds>=3 && seconds<=600) add('video',cdn(tr.contentUrl,true),String(tr.name||'공식 예고편').slice(0,100),summary,seconds,cdn(tr.thumbnailUrl))
        } catch {}
    }
    const decode=(raw:string)=>JSON.parse('"'+raw.replace(/\\x([\da-f]{2})/gi,'\\u00$1')+'"')
    for (const match of html.matchAll(/"__typename":"Supplemental","artwork":\{"__typename":"Image","url":"([^"]{1,2048})"\},"playableVideo":\{"__typename":"PlayableVideo","url":"([^"]{1,2048})"\},"runtimeSec":(\d{1,3}),"title":"([^"]{1,800})","type":"(?:TRAILER|TEASER_TRAILER|CLIP|FEATURETTE)"/g)) {
        try {
            const title=decode(match[4])
            if (Number(match[3])>=3 && Number(match[3])<=600 && key(title).includes(key(name)))
                add('video',cdn(decode(match[2]),true),title,title,Number(match[3]),cdn(decode(match[1])))
        } catch {}
    }
    if (!assets.length) return
    return {name,source,summary,assets}
}

type Platform='disney'|'prime'|'tmdb'
const providers={
    disney:{label:'Disney+',media:/^https:\/\/disney\.images\.edge\.bamgrid\.com\/ripcut-delivery\//},
    prime:{label:'Prime Video',media:/^https:\/\/m\.media-amazon\.com\/images\/S\/pv-target-images\//},
    tmdb:{label:'TMDB',media:/^https:\/\/media\.themoviedb\.org\/t\/p\//}
}
export function parsePlatform(html:string,source:string,titles:string[],platform:Platform):ReviewCollection|undefined {
    const $=load(html), provider=providers[platform]
    const pageTitle=$('title').text().replace(/^(?:Prime Video|프라임 비디오):\s*/i,'').replace(/\s*-\s*(?:시즌|Season)\s*\d+.*$/i,'')
    const names=platform==='tmdb' ? [$('h2 a').first().text()] :
        [$('h1').first().text(),$('h1 img').first().attr('alt'),pageTitle.split('|')[0]]
    const name=names.find(n=>n && titles.some(t=>key(t)===key(n)))?.trim()
    if (!name) return
    const summary=($('meta[property="og:description"]').attr('content') || $('meta[name="description"]').attr('content') ||
        $('[data-testid="dp-atf-synopsis"]').first().text()).trim().slice(0,650)
    const assets:ReviewAsset[]=[]
    const seen=new Set<string>()
    function image(raw:string|undefined,label:string,description:string) {
        if(!raw || raw.length>2048 || !provider.media.test(raw) || assets.length>=36)return
        let url=raw
        if (platform==='tmdb') url=raw.replace(/\/t\/p\/[^/]+\//,'/t/p/w1280/')
        const identity=url.split('?')[0].split('._')[0]
        if(seen.has(identity))return
        seen.add(identity)
        assets.push({kind:'image',url,label:label.slice(0,80),description:description.slice(0,450),source,credit:provider.label+' · '+name,duration:0,poster:''})
    }
    image($('meta[property="og:image"]').attr('content'),'대표 이미지',summary)
    if(platform==='disney') {
        $('img').each((_,el)=>{
            const alt=$(el).attr('alt')||''
            if (/^thumbnail - (시즌|season|episode|\d+회)/i.test(alt))
                image($(el).attr('src'),alt.replace(/^thumbnail - /i,''),$(el).closest('button').text())
        })
    } else if(platform==='prime') {
        $('[data-testid="episode-list-item"]').each((_,el)=>{
            const card=$(el)
            image(card.find('[data-testid="episode-image"] img').first().attr('src'),card.find('h3').first().text(),card.find('[data-testid^="synopsis-"]').first().text())
        })
    } else {
        $('.media_panel img.backdrop').each((_,el)=>image($(el).attr('src'),'작품 스틸',summary))
    }
    // Use only explicitly attributed public trailer files. Never resolve a player,
    // protected playback manifest, episode URL or third-party embed as a media file.
    if(platform!=='tmdb')for(const el of $('script[type="application/ld+json"]').toArray()){
        try {
            const parsed=JSON.parse($(el).text())
            for(const entry of [parsed['@graph']??parsed].flat()){
                if(typeof entry?.name!=='string'||key(entry.name)!==key(name))continue
                for(const clip of [entry.trailer].flat()){
                    if(typeof clip?.contentUrl!=='string'||clip.contentUrl.length>2048)continue
                    const url=new URL(clip.contentUrl)
                    const allowed=platform==='disney'?/\.(disneyplus\.com|bamgrid\.com|disney\.com)$/:/\.(media-amazon\.com|primevideo\.com|amazon\.com)$/
                    const time=/^PT(?:(\d+)M)?(?:(\d+)S)?$/.exec(clip.duration)
                    const duration=time?Number(time[1]||0)*60+Number(time[2]||0):0
                    if(!allowed.test(url.hostname)||url.protocol!=='https:'||url.username||url.password||url.port||
                        !/\.mp4$/i.test(url.pathname)||duration<3||duration>600||seen.has(url.pathname)||assets.length>=40)continue
                    seen.add(url.pathname)
                    assets.push({kind:'video',url:url.href,label:String(clip.name||'공식 예고편').slice(0,100),
                        description:summary,source,credit:provider.label+' · '+name,duration,poster:''})
                }
            }
        } catch {}
    }
    if (assets.length) return {name,source,summary,assets}
}

export async function collectReview(title:string,signal:AbortSignal):Promise<ReviewCollection> {
    const ko=/[가-힣]/.test(title)
    const base=title.replace(/\s*\((?:\d{4}년? )?(?:영화|드라마|film|TV series)\)$/i,'')
    const path=title.replace(/ /g,'_')
    const pages=base!==title ? [path] : ko ? [path,path+'_(드라마)',path+'_(영화)'] : [path,path+'_(TV_series)',path+'_(film)']
    const safeRead=(url:string)=>read(url,AbortSignal.any([signal,AbortSignal.timeout(8500)])).catch(()=>'')
    const attempted=new Set<string>()
    let connected=false, primeSearched=false
    async function searchPrime(names:string[]) {
        primeSearched=true
        const query=new URLSearchParams({phrase:base,language:ko?'ko_KR':'en_US'})
        const html=await safeRead('https://www.primevideo.com/search?'+query)
        if(!html)return
        const $=load(html)
        for(const link of $('a[href*="/detail/"]').toArray()) {
            if(!names.some(n=>key(n)===key($(link).text())))continue
            const id=$(link).attr('href')?.match(/\/detail\/([A-Z0-9]{10,30})\b/)?.[1]
            if(id) return 'https://www.primevideo.com/detail/'+id+'?language='+(ko?'ko_KR':'en_US')
        }
    }
    for (const page of pages) {
        signal.throwIfAborted()
        const html=await safeRead('https://'+(ko?'ko':'en')+'.wikipedia.org/wiki/'+encodeURIComponent(page))
        if (!html) continue
        connected=true
        const {ids,entity}=titleLinks(html)
        const names=[base]
        const choices=new Map<string,Platform|'netflix'>()
        function links(text:string) {
            const prime=text.match(/primevideo\.com\/(?:[a-z-]+\/)?detail\/(?:[\w-]+\/)?([A-Z0-9]{10,30})\b/)?.[1]
            if(prime) choices.set('https://www.primevideo.com/detail/'+prime+'?language=ko_KR','prime')
            const disney=text.match(/disneyplus\.com\/(?:[a-z-]+\/)?browse\/(entity-[\da-f-]{36})/i)?.[1]
            if(disney) choices.set('https://www.disneyplus.com/ko-kr/browse/'+disney,'disney')
        }
        links(html)
        let tmdb=''
        if(entity) {
            const json=await safeRead('https://www.wikidata.org/wiki/Special:EntityData/'+entity+'.json')
            if(json) {
                try {
                    const item=JSON.parse(json).entities[entity]
                    const aliases=[item.labels.ko?.value,item.labels.en?.value].filter(Boolean)
                    if (aliases.some(n=>key(n)===key(base))) {
                        names.push(...aliases)
                        const claim=(p:string)=>String(item.claims[p]?.[0]?.mainsnak?.datavalue?.value||'')
                        if (/^\d{6,10}$/.test(claim('P1874'))) ids.unshift(claim('P1874'))
                        links(claim('P856'))
                        if(/^entity-[\da-f-]{36}$/i.test(claim('P13902')))links('disneyplus.com/browse/'+claim('P13902'))
                        if(/^\d+$/.test(claim('P4983')))tmdb='tv/'+claim('P4983')
                        if(/^\d+$/.test(claim('P4947')))tmdb='movie/'+claim('P4947')
                    }
                } catch {}
            }
        }
        for (const id of ids.slice(0,2)) choices.set(service+'/kr/title/'+id,'netflix')
        if(!primeSearched && !choices.size) {
            const prime=await searchPrime(names)
            if(prime)choices.set(prime,'prime')
        }
        if (tmdb) choices.set('https://www.themoviedb.org/'+tmdb+'?language=ko-KR','tmdb')
        let found:ReviewCollection|undefined
        for (const [url,platform] of choices) {
            if (attempted.has(url) || attempted.size>=7) continue
            if (found && found.assets.length>=3 && platform==='tmdb') break
            attempted.add(url)
            const doc=await safeRead(url)
            if (!doc) continue
            const result=platform==='netflix'?parseNetflix(doc,url.split('/').pop()!,names):parsePlatform(doc,url,names,platform)
            if (!result) continue
            if (!found) found=result
            else found.assets.push(...result.assets)
            if (found.assets.some(a=>a.kind==='video') && found.assets.length>=3) break
        }
        if (found) return found
    }
    if (!primeSearched) {
        const prime=await searchPrime([base])
        if(prime) {
            const result=parsePlatform(await safeRead(prime),prime,[base],'prime')
            if(result)return result
        }
    }
    throw Error(!connected ? '작품 정보에 연결하지 못했습니다. 제목이나 연결 상태를 확인하세요.' :
        '제목이 일치하는 공개 자료를 찾지 못했습니다. 정식 제목이나 연도를 확인하세요.')
}
