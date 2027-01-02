import {supabaseAdmin as db} from './supabaseAdmin'
import {DomesticRecordStore,domesticPrefix,domesticHash} from './domesticMarketStore'
import {importCommerceUrl,canonicalCommerceUrl,commerceSourceRevision} from './commerceUrlProduct'
import {ALIEXPRESS_READER} from './aliexpressApi'
import {ProductReadError} from './shoppingProductSource'

type Input={owner:string;url:string;connection_id:string;retry?:number;reader_contract?:string;source_revision?:string}
const READER=ALIEXPRESS_READER
const pointerPrefix='commerce_source_queue_v1:'
const identity=(v:Input)=>domesticHash([v.owner.toLowerCase(),canonicalCommerceUrl(v.url),v.connection_id,v.retry||0,...(v.reader_contract?[v.reader_contract]:[]),...(v.source_revision?[v.source_revision]:[])])
const sourceKey=(v:Input)=>domesticPrefix(v.owner,'urlsources')+identity(v)
export class CommerceSourcePending extends Error{constructor(){super('공개 상품 자료의 로컬 수집을 접수했습니다. 같은 통합 작업에서 자동으로 이어집니다.');this.name='CommerceSourcePending'}}
export async function acquireCommerceProduct(v:Input,store=new DomesticRecordStore(),read=importCommerceUrl):Promise<Awaited<ReturnType<typeof importCommerceUrl>>>{
    v={...v,reader_contract:READER,source_revision:await commerceSourceRevision(v.owner,v.url)}
    const key=sourceKey(v),row=await store.get(key),old=row?JSON.parse(row.value):null
    if(old){
        if(old.owner!==v.owner||old.url!==canonicalCommerceUrl(v.url)||old.connection_id!==v.connection_id)throw Error('상품 수집 요청의 소유 범위를 확인하세요.')
        if(old.state==='completed'){if(old.result?.source_receipt?.reader_contract!==READER)throw new ProductReadError('상품 수집 워커의 버전을 확인하고 새 수집으로 다시 진행하세요.','source_reader_stale');const exactInventory=old.result?.product?.variants?.some((v:any)=>v.source_inventory),lifetime=exactInventory?5*60000:6*86400000;if(Date.now()-Date.parse(old.completed_at)>lifetime)throw new ProductReadError('상품 자료의 유효 기간이 지났습니다. 최신 옵션·재고를 다시 수집하세요.','source_expired');return old.result}
        if(old.state==='failed')throw new ProductReadError(old.error||'공개 상품 자료를 확인하지 못했습니다.',old.error_code)
        if(Date.now()-Date.parse(old.created_at)>600000)throw new ProductReadError('상품 자료 수집 워커의 연결을 확인한 후 같은 작업을 계속하세요.','source_worker_unavailable')
        throw new CommerceSourcePending()
    }
    try{return await read(v.url,v.connection_id,{owner:v.owner})}catch(e:any){
        if(!(e instanceof ProductReadError)||(e.code.startsWith('domeme_')||e.code.startsWith('aliexpress_')||e.code.startsWith('ali1688_'))||['blocked_address','invalid_url','http_404','http_410'].includes(e.code))throw e
        const next={...v,url:canonicalCommerceUrl(v.url),state:'queued',created_at:new Date().toISOString(),attempt:0,lease_until:0,server_error_code:e.code}
        await store.insert(pointerPrefix+identity(v),{key});await store.insert(key,next)
        throw new CommerceSourcePending()
    }
}
export async function processCommerceSource(row:any,store=new DomesticRecordStore(),read=importCommerceUrl){
    const pointer=JSON.parse(row.value)
    if(!/^domestic_market_v1:[a-f0-9]{64}:urlsources:[a-f0-9]{64}$/.test(pointer.key))throw Error('상품 수집 대기열 범위를 확인하세요.')
    const r=await store.get(pointer.key);if(!r)return{state:'queued'}
    const v=JSON.parse(r.value)
    if(sourceKey(v)!==pointer.key)throw Error('상품 수집 요청 연결이 다릅니다.')
    if(['completed','failed'].includes(v.state))return{state:v.state}
    if(v.lease_until>Date.now())return{state:'busy'}
    const locked=await store.cas(r,{...v,state:'reading',attempt:v.attempt+1,lease_until:Date.now()+240000});if(!locked)return{state:'busy'}
    try{const imported=await read(v.url,v.connection_id,{owner:v.owner}),result={...imported,source_receipt:{...imported.source_receipt,execution:'local_public_worker',original_server_error_code:v.server_error_code}};if(!await store.cas(locked,{...v,state:'completed',attempt:v.attempt+1,lease_until:0,result,completed_at:new Date().toISOString()}))return{state:'busy'};return{state:'completed'}}
    catch(e:any){const error=e instanceof ProductReadError?e.message:'공개 상품 원본 사진·저장 경로를 확인하지 못했습니다.';await store.cas(locked,{...v,state:'failed',attempt:v.attempt+1,lease_until:0,error,error_code:e instanceof ProductReadError?e.code:'source_acquisition_failed'});return{state:'failed'}}
}
export async function drainCommerceSources(store=new DomesticRecordStore(),read=importCommerceUrl){
    const r=await db.from('global_settings').select('key,value,updated_at').like('key',pointerPrefix+'%').order('updated_at').limit(2).abortSignal(AbortSignal.timeout(10000));if(r.error)throw Error('상품 수집 대기열 조회 실패')
    const results=[]
    for(const row of r.data||[]){const result=await processCommerceSource(row,store,read);results.push(result);if(['completed','failed'].includes(result.state))await db.from('global_settings').delete().eq('key',row.key).eq('updated_at',row.updated_at).abortSignal(AbortSignal.timeout(10000))}
    return{processed:results}
}
