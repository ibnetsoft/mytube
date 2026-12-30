import {supabaseAdmin} from './supabaseAdmin'
import {EnglishFortuneStore} from './englishFortuneStore'
import {SocialError} from './socialPublishing'
export class DailyScriptureStore extends EnglishFortuneStore{
    constructor(private readonly scriptureDb:any=supabaseAdmin){super('tarot_en',scriptureDb)}
    scope(key:string){
        if(key.startsWith('air_fortune_schedule_v1:'))return key.replace('air_fortune_schedule_v1:','air_scripture_schedule_v1:')
        if(key.startsWith('air_fortune_queue_v1:'))return key.replace('air_fortune_queue_v1:','air_scripture_queue_v1:')
        const mapped=key.replace(/^(air_social_v1:[a-f0-9]{64}:)(fortunesettings|fortunejobs):/,(_,prefix,kind)=>prefix+(kind==='fortunesettings'?'scripture_settings':'scripture_jobs')+':')
        return super.scope(mapped)
    }
    async list(prefix:string,limit=30,descending=false){const scoped=this.scope(prefix);if(scoped.startsWith('air_social_v1:'))return super.list(scoped,limit,descending);if(!['air_scripture_queue_v1:','air_scripture_schedule_v1:'].includes(scoped))throw new SocialError('말씀 조회 범위를 확인하세요.');const r=await this.scriptureDb.from('global_settings').select('key,value,updated_at').like('key',scoped+'%').order('updated_at',{ascending:!descending}).limit(Math.min(50,limit)).abortSignal(AbortSignal.timeout(10000));if(r.error)throw new SocialError('말씀 대기열을 조회하지 못했습니다.',503);return r.data||[]}
}
