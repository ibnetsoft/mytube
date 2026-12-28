import {load} from 'cheerio'

export type Item = {
    code:string; name:string; price:number|null; stock:'inStock'|'outOfStock'|'unknown'; url:string
}
export type Page = { path:string; start:number; total?:number; retry?:number }
export class CatalogError extends Error {}
const origin='https://www.costco.co.kr'
const codePattern=/^[a-z0-9][\w.-]{0,79}$/i

function localPath(href:string){
    try {
        const u=new URL(href,origin)
        if(u.origin===origin && !u.username && !u.password && u.pathname.length<=1024 && !u.pathname.startsWith('//')) return u.pathname
    } catch {}
    return ''
}

export function categories(html:string,includeCampaigns=false):Page[]{
    const $=load(html), paths=new Map<string,string>()
    $('a[href*="/c/"]').each((_,a)=>{
        const path=localPath($(a).attr('href')||'')
        const id=includeCampaigns?path.match(/\/c\/([a-z0-9][\w.-]{0,99})$/i)?.[1]:
            path.match(/\/c\/(cos_[\d.]+|ks_[\w-]+|KirklandSignature|SpecialPriceOffers|OnlineOnly|whatsnew|CostcoDirect|giftset_[\w-]+)$/i)?.[1]
        if(id && (!paths.has(id)||path.length>paths.get(id)!.length)) paths.set(id,path)
    })
    if([...paths.keys()].filter(k=>k.startsWith('cos_')).length<100 || paths.size>1200) throw new CatalogError('전체 카테고리 메뉴를 확인하지 못했습니다.')
    return [...paths.values()].sort((a,b)=>Number(b.includes('SpecialPriceOffers'))-Number(a.includes('SpecialPriceOffers'))).map(path=>({path,start:1}))
}

function verify(item:Item){
    if(!codePattern.test(item.code)||!item.name||item.name.length>400||
        !localPath(item.url).endsWith('/p/'+item.code)||
        (item.price!==null && (!Number.isSafeInteger(item.price)||item.price<1||item.price>999999999))||
        !['inStock','outOfStock','unknown'].includes(item.stock)) throw new CatalogError('상품번호, 이름, 가격, 재고 또는 상품 링크를 확인하세요.')
    return item
}

export function parsePage(html:string,page:Page){
    const $=load(html), cards=$('sip-product-list-item'), rows:Item[]=[]
    const range=$('.search-pagination-container').first().text().replace(/[,\s]/g,'').match(/^(\d+)-(\d+)\/(\d+)$/)
    if(!cards.length && page.start===1 && !range && $('sip-product-listing .clp-page').length && !$('sip-product-list-skeleton').length)
        return {rows,next:null}
    if(!range) throw new CatalogError('페이지 상품 수를 확인하지 못했습니다.')
    const [start,end,total]=range.slice(1).map(Number)
    if(start!==page.start||end>total||end-start+1!==cards.length||!cards.length||total>100000||
        (page.total!=null&&total!==page.total)) throw new CatalogError('페이지 누락 또는 상품 수 변경이 감지됐습니다.')
    cards.each((_,card)=>{
        const el=$(card),link=el.find('a.lister-name').first()
        const path=localPath(link.attr('href')||''),code=path.split('/p/')[1]||''
        const prices=el.find('.product-price-amount')
        const raw=prices.text().replace(/[,\s]/g,'')
        const price=prices.length===1&&/^\d+원$/.test(raw)?Number(raw.slice(0,-1)):null
        const unavailable=/품절|재고\s*없음/.test(el.find('sip-product-stock-messages,button,.out-of-stock,.product-stock').text())
        const available=el.find('button.add-to-cart__btn:enabled:not([aria-disabled=true])').length>0
        rows.push(verify({code,url:origin+path,name:link.text().trim(),price,stock:unavailable?'outOfStock':available?'inStock':'unknown'}))
    })
    if(new Set(rows.map(r=>r.code)).size!==rows.length) throw new CatalogError('페이지에 상품번호가 중복됩니다.')
    let next:Page|null=null
    if(end<total){
        const base=page.path.split('?')[0], current=Number(new URL(page.path,origin).searchParams.get('page')||0)
        const suffix=base.match(/\/c\/[\w.-]+$/)?.[0]
        const link=$('.pagination a').toArray().map(a=>new URL($(a).attr('href')||'',origin))
            .find(u=>suffix&&localPath(u.href).endsWith(suffix)&&u.search==='?page='+(current+1)&&!u.hash)
        if(!link)
            throw new CatalogError('다음 페이지 링크를 확인하지 못했습니다.')
        next={path:link.pathname+link.search,start:end+1,total}
    }
    return {rows,next}
}

// A complete, dated snapshot from a licensed provider. Never infer stock from omissions.
export function parseFeed(raw:string,now:number){
    let feed
    try {feed=JSON.parse(raw)}catch{throw new CatalogError('JSON 피드 형식 오류')}
    const at=Date.parse(feed?.asOf)
    if(!Number.isFinite(at)||at>now+300000||now-at>86400000||!Array.isArray(feed?.items)||
        !feed.items.length||feed.total!==feed.items.length||feed.total>50000||feed.complete!==true)
        throw new CatalogError('최근 24시간 이내 전체 상품 피드와 건수를 확인하세요.')
    const rows:Item[]=feed.items.map((i:any)=>{
        if(typeof i?.code!=='string'||typeof i.name!=='string'||typeof i.url!=='string'||!i.url.startsWith(origin+'/'))
            throw new CatalogError('피드 상품 형식 오류')
        return verify({code:i.code,name:i.name.trim(),url:origin+localPath(i.url),price:i.price,stock:i.stock})
    })
    if(new Set(rows.map(r=>r.code)).size!==rows.length) throw new CatalogError('피드에 상품번호가 중복됩니다.')
    return {rows,at}
}

export type Match={title:string;price:number;mall:string;at:number}
function identity(s:string){
    return s.normalize('NFKC').toLowerCase().replace(/<b>|<\/b>|코스트코|&amp;|[\s,_·()[\]]/g,'').replace(/[×*]/g,'x')
}
export function matchOffer(name:string,items:any[],at:number):Match|null{
    const key=identity(name)
    if(key.length<5||!/\d/.test(key))return null
    const hits:Match[]=[]
    for(const i of items){
        const title=String(i?.title||'').replace(/<\/?b>/gi,'').trim(), price=Number(i?.lprice),mall=String(i?.mallName||'')
        if(!mall||/코스트코|costco/i.test(mall)||!['1','2','3'].includes(String(i.productType))||
            !Number.isSafeInteger(price)||price<1||price>999999999||identity(title)!==key)continue
        hits.push({title,price,mall:mall.slice(0,100),at})
    }
    return hits.sort((a,b)=>a.price-b.price)[0]||null
}
