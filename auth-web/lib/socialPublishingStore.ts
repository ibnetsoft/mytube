import {createHash} from 'node:crypto'
import {supabaseAdmin} from './supabaseAdmin'
import {protectYoutubeCredentials,readYoutubeCredentials} from './stdYoutubeChannelOAuth'
import {SocialError} from './socialPublishing'
export const socialHash=(value:unknown)=>createHash('sha256').update(typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value)).digest('hex')
export const socialKey=(owner:string,kind:string,id='main')=>`air_social_v1:${socialHash(owner.toLowerCase())}:${kind}:${id}`
export type SocialRow={key:string;value:string;updated_at:string}
export class SocialCredentialReadError extends SocialError {constructor(){super('이전 채널 연결 자료를 읽을 수 없습니다. 원본을 보존한 뒤 계정을 다시 연결하세요.',409)}}
const secret=()=>{const s=process.env.SOCIAL_PUBLISH_ENCRYPTION_KEY||process.env.DOMESTIC_MARKET_ENCRYPTION_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;if(!s)throw new SocialError('채널 자격 증명 저장소가 설정되지 않았습니다.',503);return s}
export class SocialStore {
    constructor(private readonly db:any=supabaseAdmin){}
    pack(key:string,data:any){return JSON.stringify({v:1,private:protectYoutubeCredentials({key,data},secret())})}
    unpack(row:SocialRow){const configured=secret();let v:any;try{v=readYoutubeCredentials(JSON.parse(row.value).private,configured)}catch{throw new SocialCredentialReadError()}if(v?.key!==row.key)throw new SocialError('채널 자료의 소유 범위를 확인하세요.',409);return v.data}
    async get(key:string):Promise<SocialRow|null>{const r=await this.db.from('global_settings').select('key,value,updated_at').eq('key',key).maybeSingle().abortSignal(AbortSignal.timeout(10000));if(r.error)throw new SocialError('채널 설정 조회에 실패했습니다.',503);return r.data}
    async jobsById(owner:string,ids:string[]):Promise<SocialRow[]>{
        if(!ids.length)return []
        if(ids.length>30||ids.some(id=>!/^[a-f0-9]{64}$/.test(id)))throw new SocialError('게시 작업 목록을 확인하세요.')
        const r=await this.db.from('global_settings').select('key,value,updated_at')
            .in('key',ids.map(id=>socialKey(owner,'jobs',id))).abortSignal(AbortSignal.timeout(10000))
        if(r.error)throw new SocialError('게시 상태 조회에 실패했습니다.',503)
        return r.data||[]
    }
    async list(prefix:string,limit=30,descending=false):Promise<SocialRow[]>{if(!/^air_(?:social_(?:v1:[a-f0-9]{64}:\w+:|(?:queue|watch|event)_v1:)|fortune_(?:schedule|queue)_v1:)$/.test(prefix))throw new SocialError('채널 조회 범위를 확인하세요.');const r=await this.db.from('global_settings').select('key,value,updated_at').like('key',prefix+'%').order('updated_at',{ascending:!descending}).limit(Math.min(50,limit)).abortSignal(AbortSignal.timeout(10000));if(r.error)throw new SocialError('채널 작업 조회에 실패했습니다.',503);return r.data||[]}
    async dueFortuneSchedules(now:number,limit=3):Promise<SocialRow[]>{const prefix='air_fortune_schedule_v1:',bucket=String(Math.floor(now/60000)).padStart(12,'0');const r=await this.db.from('global_settings').select('key,value,updated_at').like('key',prefix+'%').lte('key',prefix+bucket+':~').order('key').limit(Math.min(10,limit)).abortSignal(AbortSignal.timeout(10000));if(r.error)throw new SocialError('운세 예약을 조회하지 못했습니다.',503);return r.data||[]}
    async insert(key:string,data:any):Promise<SocialRow|null>{const r=await this.db.from('global_settings').insert({key,value:this.pack(key,data),updated_at:new Date().toISOString()}).select('key,value,updated_at').single().abortSignal(AbortSignal.timeout(10000));if(r.error?.code==='23505')return null;if(r.error)throw new SocialError('채널 설정 저장에 실패했습니다.',503);return r.data}
    async cas(row:SocialRow,data:any):Promise<SocialRow|null>{const r=await this.db.from('global_settings').update({value:this.pack(row.key,data),updated_at:new Date(Math.max(Date.now(),Date.parse(row.updated_at)+1)).toISOString()}).eq('key',row.key).eq('updated_at',row.updated_at).select('key,value,updated_at').maybeSingle().abortSignal(AbortSignal.timeout(10000));if(r.error)throw new SocialError('채널 작업 저장에 실패했습니다.',503);return r.data}
    async remove(row:SocialRow){const r=await this.db.from('global_settings').delete().eq('key',row.key).eq('updated_at',row.updated_at).abortSignal(AbortSignal.timeout(10000));if(r.error)throw new SocialError('채널 대기열 정리에 실패했습니다.',503)}
}
