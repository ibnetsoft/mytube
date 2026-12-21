import {createHmac} from 'node:crypto'

export const ALI1688_CALLBACK='/api/commerce/1688/oauth/callback'
export const ALI1688_DETAIL='com.alibaba.fenxiao.crossborder/product.search.queryProductDetail'
export type Ali1688App={app_key:string;app_secret:string}
export class Ali1688Error extends Error{
    constructor(readonly code:string,message:string,readonly status=400){super(message);this.name='Ali1688Error'}
}
export function ali1688ItemId(value:string){
    let u:URL;try{u=new URL(value)}catch{return null}
    if(u.protocol!=='https:'||u.username||u.password||u.port||u.hostname!=='detail.1688.com')return null
    return u.pathname.match(/^\/offer\/(\d{5,20})\.html\/?$/)?.[1]||null
}
export function is1688Url(value:string){try{return /(^|\.)1688\.com$/i.test(new URL(value).hostname)}catch{return false}}
export function ali1688Parameters(app:Ali1688App,values:Record<string,string>){
    if(Object.hasOwn(values,'_aop_signature'))throw new Ali1688Error('ali1688_parameter_invalid','1688 요청 항목을 확인하세요.')
    const path=`param2/1/${ALI1688_DETAIL}/${app.app_key}`
    return{...values,_aop_signature:createHmac('sha1',app.app_secret).update(path+Object.keys(values).sort().map(k=>k+values[k]).join(''),'utf8').digest('hex').toUpperCase()}
}
export class Ali1688Api{
    constructor(private readonly request:typeof fetch=fetch){}
    private async post(path:string,values:Record<string,string>){
        let r:Response;try{r=await this.request('https://gw.open.1688.com/openapi/'+path,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body:new URLSearchParams(values),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)})}catch{throw new Ali1688Error('ali1688_connection','1688 API에 연결하지 못했습니다.',503)}
        if(!r.ok)throw new Ali1688Error('ali1688_http_'+r.status,r.status===429?'1688 호출 한도를 확인하세요.':'1688 앱 승인·상품 조회 권한을 확인하세요.',r.status===429?429:502)
        let value:any;try{const reader=r.body?.getReader(),chunks:Uint8Array[]=[];let size=0;if(reader)while(true){const p=await reader.read();if(p.done)break;size+=p.value.length;if(size>4*1024*1024){await reader.cancel();throw Error()}chunks.push(p.value)}value=(JSON.parse as any)(Buffer.concat(chunks).toString('utf8'),(_k:string,v:any,c:any)=>typeof v==='number'&&Number.isInteger(v)&&!Number.isSafeInteger(v)&&c?.source?c.source:v)}catch{throw new Ali1688Error('ali1688_response_invalid','1688 응답 형식·용량을 확인하지 못했습니다.',502)}
        const e=value?.error_response||value,code=e?.errorCode??e?.error_code??e?.code
        if(value?.error_response||e?.success===false||code!=null&&!['0','200','SUCCESS'].includes(String(code))){
            const safe=String(code||'rejected').replace(/[^A-Za-z0-9_.-]/g,'').slice(0,60)||'rejected'
            throw new Ali1688Error('ali1688_'+safe,safe==='P0048'?'1688 앱이 조회할 수 있는 상품 풀에 포함되지 않은 상품입니다. 조회 권한과 지원 상품을 확인하세요.':'1688 앱의 상품 조회 권한·승인·토큰·호출 한도를 확인하세요.',502)
        }
        return value
    }
    token(app:Ali1688App,values:{code:string;redirect_uri:string}|{refresh_token:string}){
        const grant='code' in values?{grant_type:'authorization_code',need_refresh_token:'true',...values}:{grant_type:'refresh_token',...values}
        return this.post(`param2/1/system.oauth2/getToken/${app.app_key}`,{client_id:app.app_key,client_secret:app.app_secret,...grant})
    }
    product(app:Ali1688App,token:string,id:string,options:{country:string},member:string){
        if(!/^\d{5,20}$/.test(id))throw new Ali1688Error('ali1688_item_invalid','1688 상품 번호를 확인하세요.')
        // Preserve the validated decimal identifier as a JSON integer, without Number rounding.
        const offerDetailParam=`{"offerId":${id},"country":${JSON.stringify(options.country)},"outMemberId":${JSON.stringify(member)}}`
        return this.post(`param2/1/${ALI1688_DETAIL}/${app.app_key}`,ali1688Parameters(app,{access_token:token,offerDetailParam}))
    }
}
