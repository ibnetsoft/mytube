import {createHmac} from 'node:crypto'

export const ALIEXPRESS_READER='commerce_url_options/v3'
export const ALIEXPRESS_CALLBACK='/api/commerce/aliexpress/oauth/callback'
export const ALIEXPRESS_PRODUCT_METHOD='aliexpress.ds.product.get'
export class AliexpressError extends Error{
    constructor(readonly code:string,message:string,readonly status=400){super(message);this.name='AliexpressError'}
}
export function aliexpressItemId(value:string){
    let u:URL;try{u=new URL(value)}catch{return null}
    if(u.protocol!=='https:'||u.username||u.password||u.port||!/(^|\.)aliexpress\.com$/i.test(u.hostname))return null
    return u.pathname.match(/^\/item\/(\d{5,25})\.html\/?$/)?.[1]||null
}
export type AliexpressApp={app_key:string;app_secret:string}
// Documented IOP request authentication with Node's established HMAC library.
// Business methods use /sync; system token paths use /rest + the path prefix.
export function aliexpressParameters(method:string,app:AliexpressApp,values:Record<string,string>,now=Date.now()){
    if(![ALIEXPRESS_PRODUCT_METHOD,'/auth/token/create','/auth/token/refresh'].includes(method))throw new AliexpressError('aliexpress_method_blocked','허용된 AliExpress 상품 조회·계정 연결 API만 사용할 수 있습니다.')
    const parameters:Record<string,string>={app_key:app.app_key,timestamp:String(now),sign_method:'sha256',...(method.startsWith('/')?{}:{method}),...values}
    if(Object.keys(values).some(k=>['sign','app_key','timestamp','sign_method','method'].includes(k)))throw new AliexpressError('aliexpress_parameter_invalid','AliExpress 요청 항목을 확인하세요.')
    const message=(method.startsWith('/')?method:'')+Object.keys(parameters).sort().map(k=>k+parameters[k]).join('')
    parameters.sign=createHmac('sha256',app.app_secret).update(message,'utf8').digest('hex').toUpperCase()
    return parameters
}
export class AliexpressApi{
    constructor(private readonly request:typeof fetch=fetch){}
    async call(method:string,app:AliexpressApp,values:Record<string,string>){
        const parameters=aliexpressParameters(method,app,values),url='https://api-sg.aliexpress.com'+(method.startsWith('/')?'/rest'+method:'/sync')
        let r:Response;try{r=await this.request(url,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body:new URLSearchParams(parameters),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)})}catch{throw new AliexpressError('aliexpress_connection','AliExpress API에 연결하지 못했습니다. 연결 상태를 확인한 뒤 다시 조회하세요.',503)}
        if(!r.ok)throw new AliexpressError('aliexpress_http_'+r.status,r.status===429?'AliExpress 호출 한도에 도달했습니다. 잠시 후 다시 조회하세요.':'AliExpress API 권한·승인·연결 상태를 확인하세요.',r.status===429?429:502)
        let value:any;try{const reader=r.body?.getReader(),chunks:Uint8Array[]=[];let size=0;if(reader)while(true){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>4*1024*1024){await reader.cancel();throw Error()}chunks.push(part.value)}value=(JSON.parse as any)(Buffer.concat(chunks).toString('utf8'),(_key:string,v:any,c:any)=>typeof v==='number'&&Number.isInteger(v)&&!Number.isSafeInteger(v)&&c?.source?c.source:v)}catch{throw new AliexpressError('aliexpress_response_invalid','AliExpress 응답 형식·용량을 확인하지 못했습니다.',502)}
        const error=value?.error_response||value,code=String(error?.code??'0')
        if(value?.error_response||code!=='0'){
            const safe=code.replace(/[^A-Za-z0-9_.-]/g,'').slice(0,60)||'rejected',auth=/token|session|auth|permission|access/i.test(safe)
            throw new AliexpressError('aliexpress_'+safe,auth?'AliExpress 앱 승인·상품 조회 권한·계정 연결을 확인하세요.':'AliExpress에서 요청을 처리하지 못했습니다. 앱 콘솔의 API 권한·호출 한도를 확인하세요.',auth?401:502)
        }
        return value
    }
    product(app:AliexpressApp,token:string,id:string,options:{country:string;currency:string;language:string}){
        if(!/^\d{5,25}$/.test(id))throw new AliexpressError('aliexpress_item_invalid','AliExpress 상품 번호를 확인하세요.')
        return this.call(ALIEXPRESS_PRODUCT_METHOD,app,{access_token:token,product_id:id,ship_to_country:options.country,target_currency:options.currency,target_language:options.language})
    }
}
