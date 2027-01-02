import {DomesticRecordStore,domesticPrefix} from './domesticMarketStore'
import {japanCategory,japanPage,japanRules} from './japanCategory'

export function japanAccess(owner:string){
    const enabled=(process.env.AMAZON_JP_ALLOWED_OWNERS||'').split(',').some(s=>s.trim().toLowerCase()===owner.toLowerCase()&&!!owner)
    return{connected:enabled&&!!process.env.AMAZON_JP_RAINFOREST_KEY,translation:enabled&&!!process.env.AMAZON_JP_TRANSLATE_KEY}
}
async function reserve(owner:string,store:DomesticRecordStore,usage='usage',attempt=0){
    const key=domesticPrefix(owner,'japan')+usage,before=await store.get(key)
    const day=new Date().toISOString().slice(0,10),old=before&&JSON.parse(before.value)
    const next={day,pages:(old?.day===day?old.pages:0)+1}
    if(next.pages>100)throw Error('계정별 일일 조회 한도 100회에 도달했습니다. UTC 자정 이후 이어서 조회하세요.')
    if(before?await store.cas(before,next):await store.insert(key,next))return
    if(attempt>=4)throw Error('다른 조회가 진행 중입니다. 잠시 후 다시 시도하세요.')
    await reserve(owner,store,usage,attempt+1)
}
export async function collectJapan(owner:string,b:any,store=new DomesticRecordStore()){
    const {node,url}=japanCategory(b.url),rules=japanRules(b.rules),access=japanAccess(owner)
    if(!Number.isInteger(b.page)||b.page<1||b.page>10000||b.rights!==true)throw Error('조회 페이지와 자료 이용 권한을 확인하세요.')
    const personal=(v:unknown)=>typeof v==='string'&&/^[A-Za-z0-9._~-]{8,256}$/.test(v)?v:''
    const apiKey=b.providerKey?personal(b.providerKey):access.connected?process.env.AMAZON_JP_RAINFOREST_KEY:''
    const translateKey=b.translateKey?personal(b.translateKey):access.translation?process.env.AMAZON_JP_TRANSLATE_KEY:''
    if(!apiKey||b.translate===true&&!translateKey)throw Error('수집·번역 키 또는 계정 권한을 확인하세요.')
    await reserve(owner,store)
    const params=new URLSearchParams({api_key:apiKey,type:'category',amazon_domain:'amazon.co.jp',category_id:node,page:String(b.page)})
    let data
    try{
        const res=await fetch('https://api.rainforestapi.com/request?'+params,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(60000)})
        if(!res.ok)throw Error()
        data=await res.json()
    }catch{throw Error('카테고리 조회 실패 · 수집 연결 및 잔여 호출량을 확인하세요.')}
    const result=japanPage(data,b.page,rules)
    let warning=''
    if(b.translate===true&&result.rows.length){
        try{
            for(let i=0;i<result.rows.length;i+=40){
                const part=result.rows.slice(i,i+40)
                const res=await fetch('https://translation.googleapis.com/language/translate/v2',{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),
                    headers:{'Content-Type':'application/json','X-Goog-Api-Key':translateKey!},
                    body:JSON.stringify({source:'ja',target:'ko',format:'text',q:part.map(x=>x.title)})})
                if(!res.ok)throw Error()
                const translations=(await res.json()).data.translations
                part.forEach((x,j)=>{x.ko=translations[j].translatedText.trim().slice(0,100)})
            }
        }catch{warning='일부 상품명 번역에 실패했습니다. 원문을 보고 직접 작성하세요.'}
    }
    return{...result,url,warning}
}
export async function japanRate(){
    const res=await fetch('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml',{redirect:'error',signal:AbortSignal.timeout(8000),next:{revalidate:3600}})
    const xml=res.ok?await res.text():''
    const jpy=Number(xml.match(/currency=['"]JPY['"]\s+rate=['"]([\d.]+)/)?.[1]),krw=Number(xml.match(/currency=['"]KRW['"]\s+rate=['"]([\d.]+)/)?.[1])
    const date=xml.match(/time=['"](\d{4}-\d\d-\d\d)/)?.[1]
    if(!date||!jpy||!krw||krw/jpy>100)throw Error('참고 환율을 가져오지 못했습니다. 직접 입력하세요.')
    return{date,fx:Number((krw/jpy).toFixed(4))}
}
export async function readJapanOffer(owner:string,asin:string,apiKey:string,store:DomesticRecordStore){
    const {japanOffer}=await import('./japanInventory')
    const get=async(type:string)=>{
        await reserve(owner,store,'inventoryUsage')
        try{
            const params=new URLSearchParams({api_key:apiKey,type,amazon_domain:'amazon.co.jp',asin})
            const res=await fetch('https://api.rainforestapi.com/request?'+params,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(60000)})
            if(res.ok)return await res.json()
        }catch{}
        throw Error('재고 조회 실패 · 수집 키, 지원 국가와 잔여 크레딧을 확인하세요.')
    }
    const data=await get('stock_estimation')
    if(data?.request_info?.success===true&&data?.stock_estimation?.has_stock_estimation===false&&data.request_parameters?.asin===asin){
        return japanOffer(await get('product'),asin)
    }
    return japanOffer(data,asin)
}
