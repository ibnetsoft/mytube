import {supabaseAdmin as db} from './supabaseAdmin'
import {socialHash} from './socialPublishingStore'
import {SCRIPTURE_CHANNEL} from './dailyScriptureContract'
import {DailyScriptureService} from './dailyScriptureService'
import {validFortuneDay} from './dailyFortune'

// Privileged producer only: an explicit owner-bound one-off publication request.
// The public API separately enforces its normal authenticated owner and origin.
export async function processScripturePublications(rows:any[]){
    const processed:any[]=[]
    for(const row of rows){let v:any,owner:string|undefined,claimed:string|undefined,stage='validate';try{
        v=JSON.parse(row.value)
        if(v.contract!=='scripture_public_now/v1'||v.confirmed!==true||v.privacy!=='public'||typeof v.owner_id!=='string'||!/^[a-f0-9-]{36}$/.test(v.owner_id)||!validFortuneDay(v.day)||!/^air_scripture_public_now_queue_v1:[a-f0-9]{64}:\d{4}-\d{2}-\d{2}$/.test(row.key)||! /^[a-f0-9]{64}$/.test(v.preview_id)||!Number.isSafeInteger(v.preview_revision)||!Number.isSafeInteger(v.profile_revision)||v.channel_id!==SCRIPTURE_CHANNEL.id||v.handle!==SCRIPTURE_CHANNEL.handle)throw Error('Invalid publication scope')
        if(v.next_tick>Date.now()||v.lease_until>Date.now())continue
        stage='ownership';const r=await db.from('profiles').select('email').eq('id',v.owner_id).abortSignal(AbortSignal.timeout(10000)).maybeSingle()
        if(r.error||!r.data?.email)throw Error('Owner profile is missing')
        owner=String(r.data.email).toLowerCase();const hash=socialHash(owner),resultKey='air_scripture_public_now_result_v1:'+hash+':'+v.day
        if(row.key!=='air_scripture_public_now_queue_v1:'+hash+':'+v.day)throw Error('Owner scope differs')
        const locked={...v,lease_until:Date.now()+240000};claimed=JSON.stringify(locked)
        const claim=await db.from('global_settings').update({value:claimed,updated_at:new Date().toISOString()}).eq('key',row.key).eq('updated_at',row.updated_at).select('key').maybeSingle();if(claim.error||!claim.data)continue
        stage='identity';const service=new DailyScriptureService(),p={owner},a=await service.oauth.access(owner,'youtube'),i=await service.oauth.identity('youtube',a.access_token)
        if(i.id!==SCRIPTURE_CHANNEL.id||i.username.toLowerCase()!==SCRIPTURE_CHANNEL.handle||a.id!==i.id)throw Error('Target channel differs')
        const preview=await service.job(owner,v.preview_id);if(preview.v.day!==v.day)throw Error('Preview date differs')
        stage='admission';const admitted=await service.publishNow(p,{id:v.preview_id,expected_revision:v.preview_revision,expected_profile_revision:v.profile_revision,expected_channel_id:i.id,expected_handle:i.username,expected_account_revision:a.revision,expected_app_revision:a.app_revision,confirmed:true,privacy:'public'})
        stage='process';await service.process(p,admitted.job.id)
        const fresh=await service.status(p,admitted.job.id),state=await service.state(p),receipt={contract:'scripture_public_now_result/v1',at:new Date().toISOString(),owner_hash:hash,channel:{id:i.id,handle:i.username},job:fresh.job,settings:state.settings,next:state.next}
        const save=await db.from('global_settings').upsert({key:resultKey,value:JSON.stringify(receipt),updated_at:new Date().toISOString()},{onConflict:'key'});if(save.error)throw Error('Publication receipt save failed')
        if(['completed','cancelled','failed','attention','expired'].includes(fresh.job.state)){await db.from('global_settings').delete().eq('key',row.key).eq('value',claimed)}
        else await db.from('global_settings').update({value:JSON.stringify({...v,lease_until:0,next_tick:Date.now()+30000}),updated_at:new Date().toISOString()}).eq('key',row.key).eq('value',claimed)
        processed.push({state:fresh.job.state})
    }catch{
        if(owner&&row.key==='air_scripture_public_now_queue_v1:'+socialHash(owner)+':'+v.day)await db.from('global_settings').update({value:JSON.stringify({...v,last_stage:stage,attempts:(v.attempts||0)+1,lease_until:0,next_tick:Date.now()+60000}),updated_at:new Date().toISOString()}).eq('key',row.key).eq('value',claimed||row.value)
        processed.push({state:'retrying',stage})
    }}
    return{processed}
}
