// Server only. The affiliate API uses a different host path and identifiers from Wing.
import {createHmac} from 'node:crypto'
import {day,ensure,https,OpsError,str,type CoupangRow} from './shoppingOps'

export type Access={accessKey:string;secretKey:string}
const base='/v2/providers/affiliate_open_api/apis/openapi/v1'
const host='https://api-gateway.coupang.com'
const number=(v:unknown)=>{
    ensure((typeof v==='number'||typeof v==='string'&&/^-?\d+(\.\d+)?$/.test(v))&&Number.isFinite(Number(v))&&Math.abs(Number(v))<=Number.MAX_SAFE_INTEGER,'쿠팡 실적 응답의 수치를 확인하세요.')
    return Number(v)
}
export function dateRange(start:string,end:string,now=Date.now()){
    const valid=(s:string)=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().startsWith(s)
    ensure(valid(start)&&valid(end)&&start>='2018-11-01'&&start<=end&&end<=day(now)&&Date.parse(end)-Date.parse(start)<=30*86400000,'쿠팡 조회 기간은 오늘까지 최대 31일입니다.')
    return {startDate:start.replaceAll('-',''),endDate:end.replaceAll('-','')}
}
export function productURL(url:string){
    const u=new URL(https(url))
    const id=/^\/(?:vp|vm|nm)\/products\/(\d+)\/?$/.exec(u.pathname)?.[1]
    ensure(['www.coupang.com','coupang.com','m.coupang.com'].includes(u.hostname)&&id,'쿠팡 상품 상세 주소를 입력하세요. 단축 주소는 원본 주소로 바꿔 주세요.')
    const clean=new URL('https://www.coupang.com/vp/products/'+id)
    for(const k of ['itemId','vendorItemId']){
        const v=u.searchParams.get(k)
        if(v!==null){ensure(/^\d+$/.test(v),'쿠팡 옵션 번호를 확인하세요.');clean.searchParams.set(k,v)}
    }
    return {id,url:clean.href}
}
function tracking(value:unknown){
    const url=new URL(https(value))
    ensure(['link.coupang.com','coupa.ng'].includes(url.hostname)&&url.pathname.length>1,'유효한 쿠팡 파트너스 링크를 받지 못했습니다.')
    return url.href
}
export function client(keys:Access,transport:typeof fetch=fetch,clock=Date.now){
    const {accessKey,secretKey}=keys
    ensure(/^[A-Za-z0-9_-]{6,180}$/.test(accessKey)&&typeof secretKey==='string'&&secretKey.length>=6&&secretKey.length<=256&&!/\s/.test(secretKey),'쿠팡 파트너스 키 형식을 확인하세요.')
    async function request(endpoint:string,params:Record<string,string>,body?:unknown){
        const method=body?'POST':'GET',path=base+endpoint
        const query=Object.entries(params).map(([k,v])=>k+'='+encodeURIComponent(v)).join('&')
        const date=new Date(clock()).toISOString().slice(2,19).replace(/[-:]/g,'')+'Z'
        const signature=createHmac('sha256',secretKey).update(date+method+path+query).digest('hex')
        const Authorization='CEA algorithm=HmacSHA256, access-key='+accessKey+', signed-date='+date+', signature='+signature
        let response:Response
        try{
            response=await transport(host+path+(query?'?'+query:''),{method,headers:{Authorization,'Content-Type':'application/json;charset=UTF-8'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),...(body?{body:JSON.stringify(body)}:{})})
        }catch{throw new OpsError('쿠팡 파트너스 연결에 실패했습니다. 잠시 후 다시 시도하세요.',502)}
        ensure(response.status!==429,'쿠팡 호출 한도에 도달했습니다. 권한과 사용량을 확인하세요.',429)
        ensure(![401,403].includes(response.status),'쿠팡 파트너스 최종 승인 여부와 API 키를 확인하세요.',403)
        ensure(response.ok,'쿠팡 파트너스 응답 오류 ('+response.status+')',502)
        const payload=await response.json().catch(()=>null)
        ensure(String(payload?.rCode)==='0'&&payload.data!=null,'쿠팡이 요청을 승인하지 않았습니다. 파트너스 권한과 입력값을 확인하세요.',502)
        return payload.data
    }
    return {
        async search(keyword:string,subId:string){
            const data=await request('/products/search',{keyword:str(keyword,100,true),limit:'10',...(subId?{subId}:{})})
            ensure(Array.isArray(data.productData)&&data.productData.length<=10,'쿠팡 검색 응답을 확인하세요.')
            return data.productData.map((x:any)=>{
                const id=String(x.productId)
                ensure(/^\d{1,20}$/.test(id)&&(!Number.isInteger(x.productId)||Number.isSafeInteger(x.productId)),'상품 번호를 확인하세요.')
                const link=tracking(x.productUrl),params=new URL(link).searchParams
                if(params.has('pageKey'))ensure(params.get('pageKey')===id,'쿠팡 결과와 링크의 상품이 다릅니다.')
                const u=new URL('https://www.coupang.com/vp/products/'+id)
                for(const k of ['itemId','vendorItemId'])if(params.get(k))u.searchParams.set(k,params.get(k)!)
                return {id,url:productURL(u.href).url,link,name:str(x.productName,600,true).slice(0,100),price:number(x.productPrice),rank:number(x.rank),rocket:x.isRocket===true}
            }) as {id:string;url:string;link:string;name:string;price:number;rank:number;rocket:boolean}[]
        },
        async links(urls:string[],subId:string){
            ensure(urls.length>=1&&urls.length<=20,'쿠팡 원본 상품 주소를 1~20개 입력하세요.')
            const originals=urls.map(productURL)
            const coupangUrls=originals.map(x=>x.url)
            ensure(new Set(coupangUrls).size===urls.length,'같은 쿠팡 주소는 한 번만 넣어 주세요.')
            const data=await request('/deeplink',{},{coupangUrls,...(subId?{subId}:{})})
            ensure(Array.isArray(data)&&data.length===urls.length,'일부 쿠팡 링크가 발급되지 않았습니다. 주소와 대상 상품을 확인하세요.')
            return originals.map(x=>{
                const matches=data.filter(v=>v.originalUrl===x.url)
                ensure(matches.length===1,'쿠팡 응답과 원본 주소가 일치하지 않습니다.')
                return {...x,link:tracking(matches[0].shortenUrl||matches[0].landingUrl)}
            })
        },
        async report(start:string,end:string){
            const period=dateRange(start,end,clock())
            const rows=new Map<string,CoupangRow>()
            for(let page=0;page<20;page++){
                const data=await request('/reports/commission',{...period,page:String(page)})
                ensure(Array.isArray(data)&&data.length<=1000,'쿠팡 실적 응답을 확인하세요.')
                for(const x of data){
                    const date=String(x.date),subId=str(x.subId??'',200),trackingCode=str(x.trackingCode,100,true)
                    ensure(/^\d{8}$/.test(date)&&date>=period.startDate&&date<=period.endDate,'쿠팡 실적 조회 범위를 확인하세요.')
                    const key=JSON.stringify([date,trackingCode,subId])
                    ensure(!rows.has(key),'중복된 쿠팡 실적입니다. 기존 자료를 유지합니다.')
                    rows.set(key,{date,subId,trackingCode,click:number(x.click),order:number(x.order),cancel:number(x.cancel),gmv:number(x.gmv),commission:number(x.commission)})
                }
                if(data.length<1000)return [...rows.values()]
            }
            throw new OpsError('조회 결과가 많습니다. 조회 기간을 줄여 주세요.')
        }
    }
}
