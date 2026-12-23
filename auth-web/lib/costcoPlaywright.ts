import type {Browser, BrowserContext, Route} from 'playwright-core'
import {CatalogError} from './costcoCatalog'
import {ProductReadError} from './shoppingProductSource'

const origin='https://www.costco.co.kr'
const resources=new Set(['document','script','stylesheet','xhr','fetch'])
const denied=new Set([401,403,429])

// Use a fresh, unauthenticated context per batch. Only the catalog queue selects destinations.
export async function launchCatalogBrowser():Promise<Browser>{
    const {chromium}=await import('playwright-core')
    if(process.platform!=='linux')return chromium.launch({headless:true})
    const serverless=(await import('@sparticuz/chromium')).default
    serverless.setGraphicsMode=false
    const executablePath=await serverless.executablePath()
    const env:Record<string,string>={}
    for(const name of ['PATH','HOME','TMPDIR','LANG','LD_LIBRARY_PATH','FONTCONFIG_PATH']){
        const value=process.env[name]
        if(value)env[name]=value
    }
    return chromium.launch({executablePath,headless:true,env,timeout:20000,
        args:['--disable-gpu','--disable-dev-shm-usage','--no-zygote','--disable-background-networking']})
}

export async function catalogReader(context:BrowserContext){
    await context.routeWebSocket('**/*',socket=>socket.close())
    return async function read(url:string){
        const target=new URL(url)
        if(target.origin!==origin||target.username||target.password||
            !(target.pathname==='/'||/\/c\/[\w.-]+$/.test(target.pathname))||
            (target.search&&!/^\?page=\d+$/.test(target.search)))throw new CatalogError('수집 대상 주소를 확인하세요.')
        const page=await context.newPage()
        let restricted=0
        const allowed=async(route:Route)=>{
            const req=route.request(),type=req.resourceType()
            if(restricted||req.method()!=='GET'||!resources.has(type)||new URL(req.url()).origin!==origin||
                (type==='document'&&req.url()!==target.href))return route.abort()
            // Do not follow an unvalidated redirect to a different origin.
            const response=await route.fetch({maxRedirects:0,timeout:15000})
            try{
                const status=response.status()
                if(denied.has(status)&&['document','xhr','fetch'].includes(type))restricted=status
                if(restricted||(status>=300&&status<400))return await route.abort()
                await route.fulfill({response})
            }finally{await response.dispose()}
        }
        try{
            await page.route('**/*',route=>allowed(route).catch(()=>route.abort().catch(()=>{})))
            const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:20000})
            if(!response?.ok())throw new CatalogError('브라우저에서 상품 목록을 열지 못했습니다.')
            if(target.pathname==='/'){
                await page.waitForFunction(()=>document.querySelectorAll('a[href*="/c/cos_"]').length>=100,null,{timeout:8000})
            }else{
                // Trigger lazy rendering, but do not depend on permanent network idle.
                await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight))
                await page.waitForFunction(()=>{
                    if(document.querySelector('sip-product-list-skeleton'))return false
                    const count=document.querySelectorAll('sip-product-list-item').length
                    if(!count)return !!document.querySelector('sip-product-listing .clp-page')
                    const range=document.querySelector('.search-pagination-container')?.textContent?.replace(/[,\s]/g,'').match(/^(\d+)-(\d+)\/(\d+)$/)
                    if(range&&Number(range[2])-Number(range[1])+1===count)return true
                    window.scrollTo(0,document.documentElement.scrollHeight)
                    return false
                },null,{timeout:10000,polling:400})
            }
            const html=await page.content()
            if(restricted||page.url()!==url||html.length>8*1024*1024)throw new CatalogError('브라우저 응답을 확인하세요.')
            return html
        }catch(e){
            if(restricted)throw new ProductReadError('접근 제한','http_'+restricted)
            throw e instanceof CatalogError?e:new CatalogError('동적 목록을 확인하지 못했습니다.')
        }finally{await page.close().catch(()=>{})}
    }
}

export async function withCatalogBrowser<T>(work:(read:(url:string)=>Promise<string>)=>Promise<T>){
    const browser=await launchCatalogBrowser()
    try{
        const context=await browser.newContext({locale:'ko-KR',serviceWorkers:'block',acceptDownloads:false})
        try{return await work(await catalogReader(context))}
        finally{await context.close().catch(()=>{})}
    }finally{await browser.close().catch(()=>{})}
}
