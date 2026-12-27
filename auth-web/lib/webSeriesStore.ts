import {createHash,randomUUID} from 'node:crypto'
import {supabaseAdmin as db} from './supabaseAdmin'
import {controls,validatePublication,seriesDefaults,type DailyControls} from './dailySeries'
import {seriesKeys,scheduleScope} from './dailySeriesScope'
import {listSeries} from './dailySeriesStore'
import {koreanDay} from './dailySeriesRun'
import {defaultVideoCategories,categoryPreset,selectionNotes,storageName,type CategorySelection,type VideoCategory} from './videoCategories'
import {SocialStore,socialKey} from './socialPublishingStore'
import {SocialOAuth,type SocialAccount} from './socialPublishingOAuth'

export const cfgPrefix='air_webvideo_cfg_v1:', jobPrefix='air_webvideo_job_v1:'
export const idle='9999-12-31T23:59:59.999Z'
export const digest=(s:string|Buffer)=>createHash('sha256').update(s).digest('hex')
export type Schedule=DailyControls & {reviewProfile?:'ja-jun-v1';dialogue?:boolean;owner:string;id:string;series:string;category:string;format:'shorts'|'longform';selection:CategorySelection;notes:string;brief:string;language:string;zone:string;revision:string;binding:number;appRevision:number}
export type Row={key:string;value:string;updated_at:string}
export const ownerPrefix=(email:string)=>cfgPrefix+digest(email.toLowerCase())+':'
export const categoryId=(c:VideoCategory)=>digest(c.format+':'+storageName(c))
export const scheduleKey=(s:Schedule)=>ownerPrefix(s.owner)+s.id
export const jobKey=(s:Schedule,day:string)=>jobPrefix+digest(s.owner)+':'+day+':'+s.id
export const encode=(at:string,v:unknown)=>at+'\n'+JSON.stringify(v)
export function decode<T>(row:Row):T{return JSON.parse(row.value.slice(row.value.indexOf('\n')+1))}
export const dueAt=(r:Row)=>r.value.slice(0,24)
export const keyPattern=(prefix:string)=>prefix.replace(/[_%\\]/g,'\\$&')+'%'
export function nextStart(time:string,now:Date){
    let start=Date.parse(koreanDay(now)+'T'+time+':00+09:00')
    if(start<=+now)start+=86400000
    return new Date(start).toISOString()
}
export async function getRow(key:string):Promise<Row|null>{
    const r=await db.from('global_settings').select('key,value,updated_at').eq('key',key).maybeSingle()
    if(r.error)throw Error('예약 상태 조회 실패')
    return r.data
}
export async function insert(key:string,value:string):Promise<Row|null>{
    const r=await db.from('global_settings').insert({key,value,updated_at:new Date().toISOString()}).select('key,value,updated_at').maybeSingle()
    if(r.error?.code==='23505')return null
    if(r.error)throw Error('예약 기록 저장 실패')
    return r.data
}
export async function replace(row:Row,value:string):Promise<Row|null>{
    const updated_at=new Date(Math.max(Date.now(),Date.parse(row.updated_at)+1)).toISOString()
    const r=await db.from('global_settings').update({value,updated_at}).eq('key',row.key).eq('updated_at',row.updated_at).select('key,value,updated_at').maybeSingle()
    if(r.error)throw Error('예약 변경 저장 실패')
    return r.data
}
export async function dueRows(prefix:string,now:Date,limit:number):Promise<Row[]>{
    const r=await db.from('global_settings').select('key,value,updated_at').like('key',keyPattern(prefix)).lt('value',new Date(+now+1).toISOString()).order('value').limit(limit)
    if(r.error)throw Error('실행 대기열 조회 실패')
    return r.data
}
export async function ownedSchedules(owner:string):Promise<Row[]>{
    const prefix=ownerPrefix(owner)
    const r=await db.from('global_settings').select('key,value,updated_at').like('key',keyPattern(prefix)).order('key')
    if(r.error)throw Error('내 예약 조회 실패')
    return r.data
}
export async function connection(owner:string){
    const store=new SocialStore(),row=await store.get(socialKey(owner,'accounts','youtube'))
    if(!row)return null
    const account:SocialAccount=store.unpack(row)
    if(account.revoked)return null
    const app=await new SocialOAuth(store).app(owner,'youtube').catch(()=>null)
    if(!app)return null
    return account.app_revision===app.revision?{id:account.id,name:account.name,revision:account.revision,appRevision:app.revision}:null
}
export async function reserved(s:Pick<Schedule,'series'|'channel'|'owner'>){
    if(!seriesDefaults.some(t=>t.id===s.series))return false
    const owner='ejsh0519@naver.com'
    if(s.owner===owner)return true
    const live=(await listSeries(owner)).find(t=>t.id===s.series)
    // Reserve the bridge's category/channel even during a pause or a time change.
    return live?.channel===s.channel || seriesDefaults.some(t=>t.id===s.series && t.channel===s.channel)
}
export async function webOwnsPersonalSeries(owner:string,series:string){
    const c=defaultVideoCategories.find(c=>categoryPreset(c)?.asset===series)
    if(!c)return false
    const row=await getRow(ownerPrefix(owner)+categoryId(c))
    return !!row
}
function channelBinding(channel:string,id:string){return 'air_webvideo_binding_v1:'+digest(JSON.stringify([channel,id]))}
export async function channelUsedByWeb(series:string,channel:string){
    const c=defaultVideoCategories.find(c=>categoryPreset(c)?.asset===series)
    if(!c)return false
    const id=categoryId(c),binding=await getRow(channelBinding(channel,id))
    if(!binding)return false
    const cfg=await getRow(JSON.parse(binding.value).key)
    if(cfg){const s=decode<Schedule>(cfg);if(s.enabled&&s.channel===channel)return true}
    return !!await getRow('air_webvideo_channel_day_v1:'+digest(JSON.stringify([channel,id,koreanDay(new Date())])))
}
export async function oldClaimKey(s:Schedule,day:string){
    const scope=scheduleScope(s.owner),keys=seriesKeys(scope,s.series)
    return keys.legacy?null:keys.key+':run:'+day
}
export async function saveSchedule(owner:string,c:VideoCategory,b:any){
    const id=categoryId(c),key=ownerPrefix(owner)+id,row=await getRow(key),old=row&&decode<Schedule>(row)
    if((old?.revision??'initial')!==b.revision)throw Error('다른 변경이 먼저 저장되었습니다. 새로고침하세요.')
    const revision=randomUUID()
    // Pausing must work even after OAuth has been disconnected or the catalog edited.
    if(old && b.enabled===false && b.pause===true){
        if(!await replace(row!,encode(idle,{...old,enabled:false,revision})))throw Error('예약이 변경되었습니다.')
        return
    }
    const a=await connection(owner)
    if(!a||a.id!==b.channel)throw Error('내 유튜브 채널을 먼저 연결하고 선택하세요.')
    const value=controls(b),zone='Asia/Seoul'
    validatePublication(value,zone)
    if(typeof b.brief!=='string'||!b.brief.trim()||b.brief.length>1800||!['ko','en','ja'].includes(b.language))throw Error('제작 조건과 언어를 확인하세요.')
    const notes=selectionNotes(c,b.selection)
    const selection:CategorySelection={name:c.name,format:c.format,revision:c.revision,style:b.selection.style,length:b.selection.length,answers:b.selection.answers.map((v:string)=>v.trim())}
    const s:Schedule={...value,owner,id,series:categoryPreset(c)?.asset??id,category:c.name,format:c.format,selection,notes,brief:b.brief.trim(),language:b.language,zone,revision,binding:a.revision,appRevision:a.appRevision}
    if(s.series==='screen-review')s.dialogue=b.dialogue!==false
    if(s.enabled && await reserved(s))throw Error('이 채널·카테고리는 기존 제작 예약에서 관리합니다.')
    if(s.enabled){
        const bindingKey=channelBinding(s.channel,id),v=JSON.stringify({key})
        let bound=await insert(bindingKey,v)
        if(!bound){
            bound=await getRow(bindingKey)
            if(!bound)throw Error('예약을 다시 저장하세요.')
            if(bound.value!==v){
                if(Date.now()-Date.parse(bound.updated_at)<60000)throw Error('다른 예약에서 이 채널 연결을 저장하고 있습니다.')
                const other=await getRow(JSON.parse(bound.value).key)
                if(other && decode<Schedule>(other).enabled && decode<Schedule>(other).channel===s.channel)throw Error('이 채널·카테고리에 이미 웹 예약이 있습니다.')
                if(!await replace(bound,v))throw Error('예약이 변경되었습니다. 다시 저장하세요.')
            }
        }
    }
    const at=s.enabled?nextStart(s.production,new Date()):idle
    if(!(row?await replace(row,encode(at,s)):await insert(key,encode(at,s))))throw Error('예약이 변경되었습니다. 새로고침하세요.')
}
