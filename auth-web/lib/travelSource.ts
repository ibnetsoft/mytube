import {load, loadBuffer} from 'cheerio'
import sharp from 'sharp'
import {evaluateTravelReviews} from './travelReviews'
import {fetchPublicProduct, publicProductUrl, ProductReadError} from './shoppingProductSource'

export function travelUrl(input: unknown) {
    const u = publicProductUrl(typeof input === 'string' ? input.trim() : input)
    if(u.hostname==='yeogi.com')u.hostname='www.yeogi.com'
    const mrt = ['experiences.myrealtrip.com','accommodation.myrealtrip.com','www.myrealtrip.com','myrealtrip.com'].includes(u.hostname)
    const yeogi = ['www.yeogi.com','yeogi.com'].includes(u.hostname)
    const match = mrt ? /^\/(?:(?:union|offers|experiences|accommodation)\/)?products\/([a-zA-Z0-9_-]+)\/?$/.exec(u.pathname)
        : yeogi ? /^\/(?:domestic-accommodations|overseas-accommodations|leisure-ticket|leisure-tickets|packages)\/(\d+)\/?$/.exec(u.pathname) : null
    if (u.protocol !== 'https:' || !match || !/\d/.test(match[1]))
        throw new ProductReadError('마이리얼트립 또는 여기어때의 개별 상품 상세 주소(https)를 입력하세요. 단축 링크는 열어서 실제 주소를 복사하세요.')
    // Do not carry booking dates, tracking parameters or identifiers into public metadata.
    u.search = ''
    u.pathname = u.pathname.replace(/\/$/, '')
    return {url:u.href, platform:mrt?'마이리얼트립':'여기어때', id:match[1],
        kind:u.hostname.startsWith('accommodation.') || /accommodations\/|\/union\/|\/accommodation\//.test(u.pathname)?'숙소':'여행상품'}
}

const list = (v:any):any[] => Array.isArray(v)?v:v==null?[]:[v]
const clean = (v:unknown) => typeof v==='string' ? load(v).text().replace(/\s+/g,' ').trim().slice(0,1600) : ''

export function parseTravelPage(raw:Buffer,url:string) {
    const source=travelUrl(url)
    const $=loadBuffer(raw,{encoding:{defaultEncoding:'utf-8'}})
    const candidates:any[]=[]
    $('script[type="application/ld+json"]').slice(0,20).each((_,node)=>{
        try {
            for (const root of list(JSON.parse($(node).text()))) {
                for(const item of [root,...list(root?.['@graph']),...list(root?.mainEntity)]) {
                    if(list(item?.['@type']).some(t=>['Hotel','Product','LodgingBusiness','Resort','TouristTrip','VacationRental','Hostel','BedAndBreakfast'].includes(t))) candidates.push(item)
                }
            }
        } catch { /* Ignore malformed metadata, never execute page scripts. */ }
    })
    const matches=(v:string)=>{
        try { return travelUrl(new URL(v,source.url).href).url===source.url } catch { return false }
    }
    const meta=(key:string)=>$('meta[property="og:'+key+'"]').first().attr('content')||''
    const p=candidates.find(item=>item.url && matches(item.url)) || (candidates.length===1 && !candidates[0].url ? candidates[0] : null)
    if ((!p && (candidates.length || !matches(meta('url')||'https://invalid.invalid'))) ||
        /captcha|access denied|cloudflare|attention required|차단/i.test($('title').text()))
        throw new ProductReadError('공개 상품 상세 정보를 확인할 수 없습니다.')
    const name=clean(p?.name||meta('title')).slice(0,160)
    if(!name || /^(undefined|null)\b/i.test(name))throw new ProductReadError('상품명을 확인할 수 없습니다.')
    const facts:string[]=[], images=new Map<string,string>()
    const addImage=(value:any)=>{
        if(images.size>=8)return
        const path=typeof value==='string'?value:value?.contentUrl||value?.url
        if(!path)return
        try {
            const u=publicProductUrl(new URL(path,source.url).href)
            if(u.protocol==='https:'&&!images.has(u.origin+u.pathname))images.set(u.origin+u.pathname,u.href)
        } catch { /* unsupported URL */ }
    }
    list(p?.image).forEach(addImage)
    addImage(meta('image'))
    const address=p?.address
    const place=clean(typeof address==='string'?address:[address?.addressRegion,address?.addressLocality,address?.streetAddress].filter(Boolean).join(' '))
    if(place)facts.push('위치 · '+place)
    const desc=clean(p?.description||meta('description'))
    if(desc&&!desc.includes('후기, 가격을 확인하고'))facts.push(desc)
    const amenities=list(p?.amenityFeature).filter(a=>a?.value===true).map(a=>clean(a.name)).filter(Boolean)
    let queries:any[]=[]
    try { queries=list(JSON.parse($('#__NEXT_DATA__').text()).props.pageProps.dehydratedState.queries) } catch { /* optional */ }
    const tourReviews:{score:unknown;comment:unknown;id:unknown}[]=[]
    for(const q of queries.slice(0,40)) {
        const [scope,type,key]=list(q?.queryKey), data=q?.state?.data?.data
        if(source.platform!=='마이리얼트립'||!data)continue
        if(scope==='experienceProduct' && String(key)===source.id) {
            if(type==='header') {
                list(data.images).filter(i=>i?.type==='NON_REVIEW').forEach(addImage)
                const region=list(data.region).map(clean).filter(Boolean).join(' · ')
                if(region)facts.push(region)
            }
            if(type==='item')for(const part of list(data.partitions)){
                if(part?.key==='REVIEW'){
                    const reviews=part.partitionData?.travelerReview
                    const ids=reviews?.statistic?.productNos
                    // A partner's or a related tour's ratings cannot qualify this product.
                    if(Array.isArray(ids)&&ids.length===1&&String(ids[0])===source.id&&reviews.representReview)
                        tourReviews.push(reviews.representReview)
                }
                if(part?.key==='INTRODUCTION') {
                    const intro=clean(part.partitionData?.introduction)
                    if(intro)facts.push(intro)
                }
                if(part?.key==='ITINERARIES'){
                    const stops=list(part.partitionData?.itineraries?.[0]?.slots).slice(0,10).map(s=>clean(s?.title)).filter(Boolean)
                    if(stops.length)facts.push('대표 코스 · '+stops.join(' → '))
                }
            }
        }
        if(scope==='unionProduct' && type==='detailV3Primary' && String(key?.params?.gid)===source.id)
            for(const section of list(data.sections))for(const group of list(section?.groups))
                if(group?.title==='편의 시설')amenities.push(...list(group.representItems).map(i=>clean(i?.title)).filter(Boolean))
    }
    if(amenities.length)facts.push('편의 시설 · '+[...new Set(amenities)].slice(0,12).join(', '))
    const reviews=evaluateTravelReviews(p?.aggregateRating,list(p?.review),tourReviews)
    const lat=Number(p?.geo?.latitude),lon=Number(p?.geo?.longitude)
    const geo=Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180&&lat!==0&&lon!==0?{lat,lon}:undefined
    return {...source,name,reviews,place,geo,description:facts.join('\n').slice(0,4000),images:[...images.values()]}
}

export async function readTravelProduct(url:string,read=fetchPublicProduct) {
    const source=travelUrl(url)
    const page=await read(source.url,'page',true)
    if(travelUrl(page.source.final_url).url!==source.url)throw new ProductReadError('다른 상품으로 이동했습니다. 최종 상품 주소를 입력하세요.')
    return parseTravelPage(page.raw,source.url)
}

export async function previewTravel(url:string,read=fetchPublicProduct) {
    const {images,...details}=await readTravelProduct(url,read)
    if(!details.reviews.eligible)return {...details,photos:[]}
    const photos=await Promise.allSettled(images.map(async image=>{
        const f=await read(image,'image')
        const img=sharp(f.raw,{limitInputPixels:32000000})
        const m=await img.metadata()
        const mime='image/'+m.format
        if(Math.min(m.width||0,m.height||0)<256||(m.pages||1)>1||!['jpeg','png','webp'].includes(m.format||'')||mime!==f.source.content_type.split(';')[0].toLowerCase())throw Error()
        const thumb=await img.resize(240,150,{fit:'inside'}).jpeg({quality:76}).toBuffer()
        return {url:image,sha256:f.source.sha256,mime_type:mime,thumb:'data:image/jpeg;base64,'+thumb.toString('base64')}
    }))
    const unique=new Map()
    for(const item of photos)if(item.status==='fulfilled')unique.set(item.value.sha256,item.value)
    return {...details,photos:[...unique.values()]}
}
