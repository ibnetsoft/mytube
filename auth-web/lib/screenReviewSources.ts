import { load } from 'cheerio'
import type { ReviewAsset } from './screenReview'

export function cleanTitle(value: unknown) {
    if (typeof value !== 'string' || /[\x00-\x1f]/.test(value)) return ''
    const name = value.normalize('NFC').trim().replace(/\s+/g, ' ')
    return name.length <= 100 && /[\p{L}\p{N}]/u.test(name) ? name : ''
}

const key = (s:string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
const service = 'https://www.netflix.com'
const agent = 'AIRStudioMediaReview/1.0 (+https://mytube-ashy-seven.vercel.app)'
async function read(url:string, signal:AbortSignal) {
    // Requests are built here only from a title path or numeric IDs. Never follow page-supplied URLs.
    const res = await fetch(url, {headers:{'User-Agent':agent},redirect:'error',cache:'no-store',signal})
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

export async function collectReview(title:string, signal:AbortSignal) {
    const ko=/[가-힣]/.test(title)
    const base=title.replace(/\s*\((?:\d{4}년? )?(?:영화|드라마|film|TV series)\)$/i,'')
    const path=title.replace(/ /g,'_')
    const pages=base!==title ? [path] : ko ? [path,path+'_(영화)',path+'_(드라마)'] : [path,path+'_(film)',path+'_(TV_series)']
    const safeRead=(url:string)=>read(url,AbortSignal.any([signal,AbortSignal.timeout(8500)])).catch(()=>'')
    const attempted=new Set<string>()
    let connected=false
    for (const page of pages) {
        signal.throwIfAborted()
        const html=await safeRead('https://'+(ko?'ko':'en')+'.wikipedia.org/wiki/'+encodeURIComponent(page))
        if (!html) continue
        connected=true
        const {ids,entity}=titleLinks(html)
        const names=[base]
        if (entity && (!ids.length || !ko)) {
            const json=await safeRead('https://www.wikidata.org/wiki/Special:EntityData/'+entity+'.json')
            if (json) {
                try {
                    const item=JSON.parse(json).entities[entity]
                    const aliases=[item.labels.ko?.value,item.labels.en?.value].filter(Boolean)
                    if (aliases.some(n=>key(n)===key(base))) {
                        names.push(...aliases)
                        const id=item.claims.P1874?.[0]?.mainsnak?.datavalue?.value
                        if (/^\d{6,10}$/.test(id)) ids.unshift(id)
                    }
                } catch {}
            }
        }
        for (const id of ids.slice(0,2)) {
            if (attempted.has(id) || attempted.size>=4) continue
            attempted.add(id)
            const doc=await safeRead(service+'/kr/title/'+id)
            const result=doc && parseNetflix(doc,id,names)
            if (result) return result
        }
    }
    throw Error(!connected ? '작품 정보에 연결하지 못했습니다. 제목이나 연결 상태를 확인하세요.' :
        '제목이 일치하는 공개 자료를 찾지 못했습니다. 정식 제목이나 연도를 확인하세요.')
}
