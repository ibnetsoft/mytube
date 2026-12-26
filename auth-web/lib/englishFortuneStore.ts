import {supabaseAdmin} from './supabaseAdmin'
import {SocialStore,type SocialRow} from './socialPublishingStore'
import {SocialError} from './socialPublishing'
import type {EnglishEdition} from './englishFortuneContract'

// Same encryption/owner/CAS implementation, with disjoint records. Both English
// editions share their second YouTube grant; the original account is never read.
export class EnglishFortuneStore extends SocialStore{
    constructor(public readonly edition:EnglishEdition,private readonly englishDb:any=supabaseAdmin){super(englishDb)}
    scope(key:string){
        if(key.startsWith('air_fortune_schedule_v1:'))return key.replace('air_fortune_schedule_v1:',`air_english_${this.edition}_schedule_v1:`)
        if(key.startsWith('air_fortune_queue_v1:'))return key.replace('air_fortune_queue_v1:',`air_english_${this.edition}_queue_v1:`)
        return key.replace(/^(air_social_v1:[a-f0-9]{64}:)(fortunesettings|fortunejobs|apps|accounts|oauth):/,(_,prefix,kind)=>prefix+({fortunesettings:`english_${this.edition}_settings`,fortunejobs:`english_${this.edition}_jobs`,apps:'english_apps',accounts:'english_accounts',oauth:'english_oauth'} as Record<string,string>)[kind]+':')
    }
    async get(key:string){return super.get(this.scope(key))}
    async insert(key:string,value:any){return super.insert(this.scope(key),value)}
    async list(prefix:string,limit=30,descending=false):Promise<SocialRow[]>{
        const scoped=this.scope(prefix)
        if(scoped.startsWith('air_social_v1:'))return super.list(scoped,limit,descending)
        if(![`air_english_${this.edition}_queue_v1:`,`air_english_${this.edition}_schedule_v1:`].includes(scoped))throw new SocialError('영어 운세 조회 범위를 확인하세요.')
        const r=await this.englishDb.from('global_settings').select('key,value,updated_at').like('key',scoped+'%').order('updated_at',{ascending:!descending}).limit(Math.min(50,limit)).abortSignal(AbortSignal.timeout(10000))
        if(r.error)throw new SocialError('영어 운세 대기열을 조회하지 못했습니다.',503);return r.data||[]
    }
    async dueFortuneSchedules(now:number,limit=3):Promise<SocialRow[]>{
        const prefix=this.scope('air_fortune_schedule_v1:'),bucket=String(Math.floor(now/60000)).padStart(12,'0')
        const r=await this.englishDb.from('global_settings').select('key,value,updated_at').like('key',prefix+'%').lte('key',prefix+bucket+':~').order('key').limit(Math.min(10,limit)).abortSignal(AbortSignal.timeout(10000))
        if(r.error)throw new SocialError('영어 운세 예약을 조회하지 못했습니다.',503);return r.data||[]
    }
}
