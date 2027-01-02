import type {Buyer,JPBox} from './japanBuying'
const host='https://jp.business-api.amazon.com'
const orders='/ordering/2022-10-30/orders'
async function request(url:string,init:RequestInit){
    try{
        const r=await fetch(url,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(14000)})
        if(r.ok)return await r.json()
    }catch{}
    // Transport diagnostics can include request details. A failed POST is never retried.
    throw Error('외부 요청 결과를 확인하지 못했습니다.')
}
export class JapanBuyingClient{
    async session(c:Buyer){
        const d=await request('https://api.amazon.com/auth/o2/token',{method:'POST',
            body:new URLSearchParams({grant_type:'refresh_token',client_id:c.clientId,client_secret:c.clientSecret,refresh_token:c.refreshToken})})
        if(typeof d?.access_token!=='string'||!d.access_token)throw Error('아마존 인증을 확인하세요.')
        const call=(path:string,body?:object)=>request(host+path,{
            method:body?'POST':'GET',headers:{'Content-Type':'application/json','x-amz-access-token':d.access_token,
                'x-amz-user-email':c.email,'x-amz-date':new Date().toISOString().replace(/[-:]|\.\d{3}/g,''),
                'User-Agent':'AIRStudio/1.0 (Language=JavaScript;Platform=Node.js)'},
            ...(body?{body:JSON.stringify(body)}:{})
        })
        return {
            place:(body:object)=>call(orders,body),
            detail:(ref:string)=>call(orders+'/'+encodeURIComponent(ref)),
            async track(box:JPBox){
                const path='/ab-tracking/2025-07-02/orders/'+encodeURIComponent(box.order)+'/shipments/'+encodeURIComponent(box.shipment)+'/packages/'+encodeURIComponent(box.packageId)+'?region=JP'
                const t=(await call(path))?.packageTrackingDetails
                if(!t?.trackingStatus||t.carrierDetails?.carrierTrackingId!==box.number)throw Error('배송 번호가 일치하지 않습니다.')
                return {...box,status:String(t.trackingStatus).slice(0,60),carrier:String(t.carrierDetails.localizedCarrierName||box.carrier).slice(0,80)}
            }
        }
    }
    async parcel(key:string,number:string,carrier:string,tracker?:string){
        if(!key||tracker&&!/^trk_[a-zA-Z0-9]+$/.test(tracker))throw Error('국제배송 연동 설정을 확인하세요.')
        const v=await request('https://api.easypost.com/v2/trackers'+(tracker?'/'+tracker:''),{
            method:tracker?'GET':'POST',headers:{Authorization:'Basic '+Buffer.from(key+':').toString('base64'),'Content-Type':'application/json'},
            ...(tracker?{}:{body:JSON.stringify({tracker:{tracking_code:number,carrier}})})
        })
        if(v.mode!=='production'||!/^trk_[a-zA-Z0-9]+$/.test(v.id)||tracker&&v.id!==tracker||v.tracking_code!==number||
            typeof v.status!=='string'||String(v.carrier).toLowerCase()!==carrier.toLowerCase())throw Error('국제배송 송장 응답을 확인하세요.')
        return {id:v.id as string,number,carrier,status:v.status.slice(0,60) as string,checked:Date.now()}
    }
}
