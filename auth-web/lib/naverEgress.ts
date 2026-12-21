import {randomUUID} from 'node:crypto'
import {EGRESS,egressPrefix,naverTarget,publicIpv4,sealEgress,openEgress,validateEgressRequest,type EgressConfig,type EgressStore} from './naverEgressProtocol'
export function naverEgressConfig(owner?:string):EgressConfig|null{
    if(process.env.NAVER_EGRESS_MODE!=='local_queue'||!owner||owner!==process.env.NAVER_EGRESS_OWNER_HASH)return null
    const worker=process.env.NAVER_EGRESS_WORKER_ID||'',ip=process.env.NAVER_EGRESS_EXPECTED_IP||'',secret=process.env.NAVER_EGRESS_ENCRYPTION_KEY||''
    if(!/^[a-f0-9]{64}$/.test(owner)||!/^[a-f0-9-]{36}$/.test(worker)||!publicIpv4(ip)||secret.length<32)throw Error('네이버 호출 서버 설정을 확인하세요.')
    return{owner,worker,ip,secret}
}
export async function removeNaverEgressRow(db:any,row:{key:string;updated_at:string}){
    if(!/^naver_egress_v1:[a-f0-9]{64}:[a-f0-9-]{36}:(?:pending|result):[a-f0-9-]{36}$/.test(row.key)||!Number.isFinite(Date.parse(row.updated_at)))throw Error('egress_cleanup_scope')
    // Key + version is the CAS identity. A full encrypted payload in a URL
    // exceeds gateway limits for real address/product responses and uploads.
    const q=await db.from('global_settings').delete().eq('key',row.key).eq('updated_at',row.updated_at).abortSignal(AbortSignal.timeout(10000))
    if(q.error)throw Error('egress_cleanup_failed')
}
export async function egressStore():Promise<EgressStore>{
    const {supabaseAdmin:db}=await import('./supabaseAdmin')
    const {DomesticRecordStore}=await import('./domesticMarketStore');const records=new DomesticRecordStore(db)
    return{get:k=>records.get(k),insert:(k,v)=>records.insert(k,v),cas:(r,v)=>records.cas(r,v),
        remove:r=>removeNaverEgressRow(db,r),
        pending:async prefix=>{const q=await db.from('global_settings').select('key,value,updated_at').like('key',prefix+'pending:%').order('updated_at').limit(4).abortSignal(AbortSignal.timeout(10000));if(q.error)throw Error('egress_queue_unavailable');return q.data||[]},
        results:async prefix=>{const q=await db.from('global_settings').select('key,value,updated_at').like('key',prefix+'result:%').order('updated_at').limit(4).abortSignal(AbortSignal.timeout(10000));if(q.error)throw Error('egress_cleanup_unavailable');return q.data||[]}}
}
export async function naverEgressStatus(owner:string,probe=false){
    const {createHash}=await import('node:crypto'),hash=createHash('sha256').update(owner.toLowerCase()).digest('hex'),c=naverEgressConfig(hash)
    if(!c)return{mode:'direct',status:'unconfigured',expected_ip:null,observed_ip:null,verified:false}
    const store=await egressStore(),row=await store.get(egressPrefix(c)+'heartbeat'),h=row&&JSON.parse(row.value)
    const fresh=h?.contract===EGRESS&&h.worker===c.worker&&Date.now()-Date.parse(h.at)<35000
    const result={mode:'local_queue',status:fresh?h.status:'offline',expected_ip:c.ip,observed_ip:fresh?h.ip:null,checked_at:fresh?h.at:null,verified:false}
    if(probe){const v=await relayNaverRequest(store,c,{kind:'probe'}),receipt=JSON.parse(Buffer.from(v.body,'base64').toString());if(receipt.ip!==c.ip||receipt.worker!==c.worker)throw Error('네이버 호출 IP 확인 응답을 검사하세요.');return{...result,status:'ready',observed_ip:receipt.ip,checked_at:new Date().toISOString(),verified:true}}
    return result
}
export async function relayNaverRequest(store:EgressStore,c:EgressConfig,request:any,signal?:AbortSignal,wait=(ms:number)=>new Promise(r=>setTimeout(r,ms))){
    const prefix=egressPrefix(c),heartbeat=await store.get(prefix+'heartbeat'),h=heartbeat&&JSON.parse(heartbeat.value)
    if(!h||h.contract!==EGRESS||h.worker!==c.worker||h.ip!==c.ip||h.status!=='ready'||Date.now()-Date.parse(h.at)>35000)throw Error('네이버 호출 서버의 연결·허용 IP를 확인하세요.')
    const id=randomUUID(),pending=prefix+'pending:'+id,result=prefix+'result:'+id,expires=Date.now()+30000
    const payload={...request,contract:EGRESS,id,owner:c.owner,worker:c.worker,expected_ip:c.ip,expires}
    validateEgressRequest(payload,id,c)
    const row=await store.insert(pending,{id,state:'queued',expires,request:sealEgress(payload,id,'request',c.secret)})
    if(!row)throw Error('egress_duplicate_request')
    try{
        while(Date.now()<expires){
            if(signal?.aborted)throw Error('egress_caller_aborted')
            const ready=await store.get(result)
            if(ready){const envelope=JSON.parse(ready.value),v=openEgress(envelope.result,id,'result',c.secret)
                if(v.id!==id||v.owner!==c.owner||v.worker!==c.worker||v.ip!==c.ip)throw Error('egress_result_identity')
                await store.remove(ready)
                if(v.error)throw Error(v.error)
                if(!Number.isInteger(v.status)||v.status<200||v.status>599||typeof v.body!=='string'||v.body.length>16*1024*1024)throw Error('egress_result_invalid')
                return v
            }
            await wait(350)
        }
        throw Error('egress_response_timeout')
    }finally{
        const leftover=await store.get(pending)
        // A claimed request may already be on the wire. Keep its receipt; never resend.
        if(leftover&&JSON.parse(leftover.value).state==='queued')await store.remove(leftover)
    }
}
export async function encodeNaverRequest(credentials:Record<string,string>,url:string,init:RequestInit){
    naverTarget(url)
    const normalized=new Request(url,{...init,signal:undefined,redirect:'error'}),bytes=Buffer.from(await normalized.arrayBuffer())
    if(bytes.length>12*1024*1024)throw Error('네이버 전송 자료의 크기를 확인하세요.')
    const headers=[...normalized.headers].filter(([k])=>['authorization','content-type','accept'].includes(k))
    return{kind:'http',url,method:normalized.method,headers,body:bytes.toString('base64'),account:{id:credentials.__air_account_id,key:credentials.__air_account_key,revision:Number(credentials.__air_account_revision)}}
}
export async function naverEgressFetch(credentials:Record<string,string>,url:string,init:RequestInit,direct:typeof fetch=fetch):Promise<Response>{
    const c=naverEgressConfig(credentials.__air_owner_hash)
    if(!c)return direct(url,init)
    const v=await relayNaverRequest(await egressStore(),c,await encodeNaverRequest(credentials,url,init),init.signal||undefined)
    return new Response(v.status===204?null:Buffer.from(v.body,'base64'),{status:v.status,headers:{'Content-Type':v.content_type||'application/json'}})
}
export async function processNaverEgress(store:EgressStore,c:EgressConfig,observedIp:string,direct:typeof fetch=fetch,publishHeartbeat=true){
    const prefix=egressPrefix(c),now=Date.now(),status=observedIp===c.ip?'ready':'ip_mismatch',heartbeat={contract:EGRESS,worker:c.worker,ip:observedIp,status,at:new Date().toISOString()}
    if(publishHeartbeat){const hb=await store.get(prefix+'heartbeat');if(hb)await store.cas(hb,heartbeat);else await store.insert(prefix+'heartbeat',heartbeat)
        for(const row of await store.results?.(prefix)||[])if(JSON.parse(row.value).expires<now)await store.remove(row)}
    const rows=await store.pending(prefix);let processed=0
    for(const row of rows){
        const m=JSON.parse(row.value),id=m.id
        if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id)||row.key!==prefix+'pending:'+id)continue
        if(m.expires<now){await store.remove(row);continue}
        // Never replay a request left in dispatching after worker/process failure.
        if(m.state==='dispatching'){
            if(now-Date.parse(row.updated_at)<25000)continue
            await store.insert(prefix+'result:'+id,{expires:now+30000,result:sealEgress({id,owner:c.owner,worker:c.worker,ip:c.ip,error:'egress_delivery_uncertain'},id,'result',c.secret)})
            await store.remove(row);continue
        }
        if(m.state!=='queued')continue
        const claimed=await store.cas(row,{...m,state:'dispatching'});if(!claimed)continue
        let value:any={id,owner:c.owner,worker:c.worker,ip:c.ip}
        try{
            const p=validateEgressRequest(openEgress(m.request,id,'request',c.secret),id,c)
            if(status!=='ready')throw Error('egress_ip_changed')
            if(p.kind==='probe')value={...value,status:200,content_type:'application/json',body:Buffer.from(JSON.stringify({ip:observedIp,worker:c.worker})).toString('base64')}
            else{
                const account=await store.get(p.account.key),a=account&&JSON.parse(account.value)
                const token=new URL(p.url).pathname==='/external/v1/oauth2/token'
                if(!a||a.id!==p.account.id||a.market!=='naver'||a.revision!==p.account.revision||a.revoked_at||!['authenticated',...(token?['saved']:[])].includes(a.state))throw Error('egress_account_changed')
                const response=await direct(p.url,{method:p.method,headers:p.headers,body:p.method==='GET'?undefined:new Uint8Array(Buffer.from(p.body,'base64')),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(18000)})
                const chunks:Uint8Array[]=[];let length=0;const reader=response.body?.getReader()
                if(reader)while(true){const next=await reader.read();if(next.done)break;length+=next.value.length;if(length>8*1024*1024){await reader.cancel();throw Error('egress_response_too_large')}chunks.push(next.value)}
                value={...value,status:response.status,content_type:response.headers.get('content-type')||'application/json',body:Buffer.concat(chunks).toString('base64')}
            }
        }catch(e){value.error='egress_dispatch_failed'}
        await store.insert(prefix+'result:'+id,{expires:Date.now()+30000,result:sealEgress(value,id,'result',c.secret)})
        await store.remove(claimed);processed++
    }
    return{processed,status,ip:observedIp}
}
