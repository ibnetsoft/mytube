import type {Browser, BrowserContext} from 'playwright-core'
import {CatalogError} from './costcoCatalog'
import {ProductReadError} from './shoppingProductSource'

import {createGuestReader,ListingError} from './costcoGuest'

// Use a fresh, unauthenticated context per batch. Only the catalog queue selects destinations.
export async function launchCatalogBrowser():Promise<Browser>{
    const {chromium}=await import('playwright-core')
    if(process.platform!=='linux')return chromium.launch({headless:true,executablePath:chromium.executablePath()})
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
    const read=await createGuestReader(context)
    return async(url:string)=>{
        try{return await read(url)}
        catch(e){
            if(e instanceof ListingError&&e.status)throw new ProductReadError('접근 제한','http_'+e.status)
            throw new CatalogError(e instanceof ListingError?e.message:'동적 목록을 확인하지 못했습니다.')
        }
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
