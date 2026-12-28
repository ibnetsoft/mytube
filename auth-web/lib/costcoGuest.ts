import type {BrowserContext,Route} from 'playwright-core'

const origin='https://www.costco.co.kr'
const resources=new Set(['document','script','stylesheet','xhr','fetch'])
const denied=new Set([401,403,429])
// These two requests initialize the storefront for a new anonymous browser.
// Neither a user account nor a shopping cart is connected to this context.
const bootstrap=new Set([
    'https://firebaseinstallations.googleapis.com/v1/projects/sip-web-prod-kr/installations',
    'https://firebaseremoteconfig.googleapis.com/v1/projects/sip-web-prod-kr/namespaces/firebase:fetch'
])
const queueScripts=new Set([
    'https://static.queue-it.net/script/queueconfigloader.min.js',
    'https://static.queue-it.net/script/queueclient.min.js',
    'https://assets.queue-it.net/costcointl/integrationconfig/javascript/queueclientConfig.js'
])
export class ListingError extends Error{
    status:number
    constructor(message:string,status=0){super(message);this.status=status}
}
export function listingRedirect(target:URL,location:string){
    if(!location||target.origin!==origin||target.pathname==='/')return null
    try{
        const to=new URL(location,target)
        // Some gift-set banners add attribution to the canonical category URL.
        // Do not forward the tracking fields or accept a changed filter or page.
        for(const key of ['itm_medium','itm_term','itm_source','itm_campaign','itm_content']){
            if(to.searchParams.has(key))to.searchParams.delete(key)
        }
        const suffix=target.pathname.match(/\/c\/[\w.-]+$/)?.[0]
        if(!suffix||!to.pathname.endsWith(suffix)||to.pathname.startsWith('//')||to.pathname.length>1024||
            to.origin!==origin||to.username||to.password||to.hash||to.search!==target.search||to.href===target.href)return null
        return to
    }catch{return null}
}
export function allowedRequest(url:string,method:string,type:string,page:string){
    const u=new URL(url)
    if(u.username||u.password||!resources.has(type))return false
    if(method==='POST')return type==='fetch'&&bootstrap.has(u.origin+u.pathname)
    if(method!=='GET')return false
    if(type==='document')return u.href===page
    return u.origin===origin||type==='script'&&queueScripts.has(u.origin+u.pathname)
}

export async function createGuestReader(context:BrowserContext){
    await context.routeWebSocket('**/*',socket=>socket.close())
    // Routing disables the normal browser cache. Reuse only public static JS for this pass.
    const scripts=new Map<string,Buffer>()
    let bytes=0
    return async function read(url:string){
        let target=new URL(url)
        if(target.origin!==origin||target.username||target.password||target.hash||
            !(target.pathname==='/'||/\/c\/[\w.-]+$/.test(target.pathname))||
            (target.search&&!/^\?page=\d+$/.test(target.search)))throw new ListingError('수집 대상 주소를 확인하세요.')
        const page=await context.newPage()
        let restricted=0,maintenance=false,redirect:URL|null=null
        const allowed=async(route:Route)=>{
            const req=route.request(),type=req.resourceType(),u=new URL(req.url())
            if(type==='document'&&u.origin===origin&&u.pathname==='/maintenance/')maintenance=true
            if(restricted||!allowedRequest(req.url(),req.method(),type,target.href))return route.abort()
            const cacheable=type==='script'&&u.origin===origin&&u.pathname.endsWith('.js')&&!u.search
            const cached=cacheable?scripts.get(req.url()):undefined
            if(cached)return route.fulfill({body:cached,contentType:'application/javascript'})
            const response=await route.fetch({maxRedirects:0,timeout:15000})
            try{
                const status=response.status()
                if(denied.has(status)&&['document','xhr','fetch'].includes(type))restricted=status
                if(type==='document'&&[301,302,307,308].includes(status)&&!redirect){
                    redirect=listingRedirect(target,response.headers().location)
                    // Finish the intercepted document before navigating to the validated
                    // category. Aborting it races Chromium's own error-page navigation.
                    if(redirect)return await route.fulfill({status:200,contentType:'text/html',body:'<!doctype html>'})
                }
                if(restricted||(status>=300&&status<400))return await route.abort()
                if(cacheable&&status===200&&bytes<24000000&&/javascript/i.test(response.headers()['content-type']||'')){
                    const body=await response.body()
                    scripts.set(req.url(),body);bytes+=body.length
                }
                await route.fulfill({response})
            }finally{await response.dispose()}
        }
        try{
            await page.route('**/*',route=>allowed(route).catch(()=>route.abort().catch(()=>{})))
            // The server HTML can contain yesterday's cards and totals. Wait for the
            // anonymous storefront's own search response before counting the rendered list.
            const listing=page.waitForResponse(r=>r.url().split('?')[0]===origin+'/api/v2/sites/korea/search'&&r.ok(),
                {timeout:20000}).then(async r=>{
                    if(await r.finished())return null
                    const body=await r.json().catch(()=>null)
                    if(!Array.isArray(body?.products))return null
                    return {
                        total:Number(body.pagination?.totalResults),
                        rows:body.products.map((i:any)=>({code:String(i.code),price:Number(i.price?.value)||0})) as {code:string;price:number}[]
                    }
                }).catch(()=>null)
            const navigate=()=>page.goto(target.href,{waitUntil:'domcontentloaded',timeout:20000})
            let response=await navigate()
            if(redirect&&!restricted){
                target=redirect
                response=await navigate()
            }
            if(!response?.ok())throw new ListingError('브라우저에서 상품 목록을 열지 못했습니다.')
            if(target.pathname==='/'){
                await page.waitForFunction(()=>document.querySelectorAll('a[href*="/c/cos_"]').length>=100,null,{timeout:8000})
            }else{
                const initial=await page.evaluate(()=>{
                    window.scrollTo(0,document.documentElement.scrollHeight)
                    return {store:!!document.querySelector('base[href*="spartacus"]'),
                        directory:!!document.querySelector('sip-product-listing .clp-page')&&!document.querySelector('sip-product-list-item')}
                })
                const expected=initial.store&&!initial.directory?await listing:null
                if(initial.store&&!initial.directory&&!expected)throw new ListingError('최신 상품 목록을 불러오지 못했습니다.')
                // Wait for actual card replacement, not a fixed delay. Only prices
                // visibly rendered on a listing card are exported by parsePage.
                await page.waitForFunction((result)=>{
                    if(document.querySelector('sip-product-list-skeleton'))return false
                    const cards=Array.from(document.querySelectorAll('sip-product-list-item'))
                    const count=cards.length
                    if(!count)return !result&&!!document.querySelector('sip-product-listing .clp-page')
                    const range=document.querySelector('.search-pagination-container')?.textContent?.replace(/[,\s]/g,'').match(/^(\d+)-(\d+)\/(\d+)$/)
                    if(range&&Number(range[2])-Number(range[1])+1===count){
                        if(!result)return true
                        if(result.total!==Number(range[3])||result.rows.length!==count)return false
                        return cards.every(card=>{
                            const code=card.querySelector('a.lister-name')?.getAttribute('href')?.split('/p/')[1]?.split('?')[0]
                            const item=result.rows.find(row=>row.code===code)
                            if(!item)return false
                            const text=card.querySelector('.product-price-amount')?.textContent?.replace(/[,\s]/g,'')||''
                            return !item.price||!/^\d+원$/.test(text)||Number(text.slice(0,-1))===item.price
                        })
                    }
                    window.scrollTo(0,document.documentElement.scrollHeight)
                    return false
                },expected,{timeout:10000,polling:200})
            }
            const html=await page.content()
            const current=page.url()
            if(restricted||(current!==target.href&&!listingRedirect(target,current))||html.length>8*1024*1024)
                throw new ListingError('브라우저 응답을 확인하세요.')
            return html
        }catch(e){
            if(restricted)throw new ListingError('접근 제한 HTTP '+restricted,restricted)
            if(maintenance)throw new ListingError('사이트가 점검 안내 페이지로 이동했습니다.')
            throw e instanceof ListingError?e:new ListingError('동적 목록을 확인하지 못했습니다.')
        }finally{await page.close().catch(()=>{})}
    }
}
