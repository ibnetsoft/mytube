import {createHash} from 'node:crypto'
import {supabaseAdmin} from './supabaseAdmin'

// Existing service-role-only storage (20261206093313). Separate bounded records;
// no project payload scan, global settings API, or client access is added.
export const domesticHash=(value:unknown)=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex')
export function domesticPrefix(owner:string,kind:string){return`domestic_market_v1:${domesticHash(owner.toLowerCase())}:${kind}:`}
export type DomesticStored={key:string;value:string;updated_at:string}
export class DomesticRecordStore{
    constructor(private readonly db:any=supabaseAdmin){}
    async get(key:string):Promise<DomesticStored|null>{const r=await this.db.from('global_settings').select('key,value,updated_at').eq('key',key).maybeSingle().abortSignal(AbortSignal.timeout(10000));if(r.error)throw Error('국내 마켓 저장소 조회 실패');return r.data}
    async many(keys:string[]):Promise<DomesticStored[]>{if(keys.length>250||keys.some(k=>!/^domestic_market_v1:[a-f0-9]{64}:\w+:/.test(k)))throw Error('마켓 조회 범위를 확인하세요.');if(!keys.length)return[];const r=await this.db.from('global_settings').select('key,value,updated_at').in('key',[...new Set(keys)]).abortSignal(AbortSignal.timeout(10000));if(r.error)throw Error('국내 마켓 묶음 조회 실패');return r.data||[]}
    async list(prefix:string,limit=50):Promise<DomesticStored[]>{if(!/^domestic_market_v1:[a-f0-9]{64}:\w+:$/.test(prefix))throw Error('마켓 조회 범위를 확인하세요.');const r=await this.db.from('global_settings').select('key,value,updated_at').like('key',prefix+'%').order('updated_at',{ascending:false}).limit(Math.min(limit,50)).abortSignal(AbortSignal.timeout(10000));if(r.error)throw Error('국내 마켓 목록 조회 실패');return r.data||[]}
    async insert(key:string,value:any){const r=await this.db.from('global_settings').insert({key,value:JSON.stringify(value),updated_at:new Date().toISOString()}).select('key,value,updated_at').single().abortSignal(AbortSignal.timeout(10000));if(r.error?.code==='23505')return null;if(r.error)throw Error('국내 마켓 저장 실패');return r.data as DomesticStored}
    async cas(before:DomesticStored,value:any){const updated_at=new Date(Math.max(Date.now(),Date.parse(before.updated_at)+1)).toISOString();const r=await this.db.from('global_settings').update({value:JSON.stringify(value),updated_at}).eq('key',before.key).eq('updated_at',before.updated_at).select('key,value,updated_at').maybeSingle().abortSignal(AbortSignal.timeout(10000));if(r.error)throw Error('국내 마켓 버전 저장 실패');return r.data as DomesticStored|null}
}
