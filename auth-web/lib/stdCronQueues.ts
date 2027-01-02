import {supabaseAdmin as db} from './supabaseAdmin'

// Keep the existing per-minute schedules, queue limits and service leases. An
// empty scan must not initialize image/audio/market/OAuth processing engines.
async function queue(prefix:string,limit:number){
    const r=await db.from('global_settings').select('key,value,updated_at').like('key',prefix+'%').order('updated_at').limit(limit).abortSignal(AbortSignal.timeout(10000))
    if(r.error)throw Error('예약 작업 대기열 조회 실패')
    return r.data||[]
}
export async function runCommerceAutopilot(){
    const rows=await queue('commerce_autopilot_queue_v1:',3)
    if(!rows.length)return{processed:[]}
    return(await import('./commerceAutopilotQueue')).processCommerceAutopilotQueue(undefined,rows)
}
export async function runDomesticMarkets(){
    const rows=await queue('domestic_market_queue_v1:',1)
    if(!rows.length)return{processed:[]}
    return(await import('./domesticMarketService')).processDomesticMarketQueue(rows)
}
export async function runDomeme(){
    if(!process.env.DOMEME_API_KEY?.trim())return {state:'disabled'}
    const [row]=await queue('domeme_watch_v1:',1)
    if(!row)return {state:'idle'}
    const {DomemeService}=await import('./domemeService')
    return {state:await new DomemeService().scheduled(row)}
}
export async function runJapanInventory(){
    const rows=await queue('japan_sync_watch_v1:',4)
    if(!rows.length)return []
    const {JapanSyncService}=await import('./japanSyncService')
    const service=new JapanSyncService()
    return Promise.all(rows.map(row=>service.scheduled(row).catch(()=>'held')))
}
export async function runDomesticSync(){
    const first=await queue('domestic_sync_queue_v1:',1)
    const scan:Record<string,any[]>={'domestic_sync_queue_v1:':first}
    // Processing the first queue may create/update a watch; read it afterwards.
    if(!first.length){scan['domestic_sync_watch_v1:']=await queue('domestic_sync_watch_v1:',1);if(!scan['domestic_sync_watch_v1:'].length)return{processed:[]}}
    return(await import('./domesticSyncService')).processDomesticSyncQueue(scan)
}
export async function runJapanPurchases(){
    const rows=await queue('jp_buy_watch_v1:',2)
    if(!rows.length)return []
    const {CommerceOrderService}=await import('./commerceOrderService')
    const svc=new CommerceOrderService()
    return Promise.all(rows.map(async row=>{
        try{return await svc.japanTick(row)}
        catch{
            // Keep a disconnected account from blocking other stores in the rotation.
            await db.from('global_settings').update({updated_at:new Date().toISOString()}).eq('key',row.key).eq('updated_at',row.updated_at).abortSignal(AbortSignal.timeout(10000))
            return 'review'
        }
    }))
}
export async function runCommerceOrders(){
    const actions=await queue('commerce_order_action_v1:',1)
    const watches=actions.length?undefined:await queue('commerce_order_watch_v1:',1)
    if(!actions.length&&!watches?.length)return{processed:[]}
    return(await import('./commerceOrderService')).processCommerceOrderQueue({actions,watches})
}
export async function runDailyFortunes(){
    const now=Date.now(),prefix='air_fortune_schedule_v1:',bucket=String(Math.floor(now/60000)).padStart(12,'0')
    const r=await db.from('global_settings').select('key,value,updated_at').like('key',prefix+'%').lte('key',prefix+bucket+':~').order('key').limit(3).abortSignal(AbortSignal.timeout(10000))
    if(r.error)throw Error('운세 예약을 조회하지 못했습니다.')
    const schedules=r.data||[],pointers=schedules.length?undefined:await queue('air_fortune_queue_v1:',3)
    if(!schedules.length&&!pointers?.length)return{processed:[]}
    return(await import('./dailyFortuneService')).processDailyFortunes(undefined,{now,schedules,queue:pointers})
}
export async function runOwnedVideoPublications(){
    const rows=await queue('air_owned_video_publication_queue_v1:',1)
    if(!rows.length)return{processed:[]}
    return(await import('./ownedVideoPublication')).processOwnedVideoPublications(rows)
}
export async function runEnglishFortunes(){
    const processed:any[]=[],failures:string[]=[],now=Date.now(),bucket=String(Math.floor(now/60000)).padStart(12,'0')
    for(const edition of ['tarot_en','horoscope_en'] as const){try{
        const prefix=`air_english_${edition}_schedule_v1:`,r=await db.from('global_settings').select('key,value,updated_at').like('key',prefix+'%').lte('key',prefix+bucket+':~').order('key').limit(3).abortSignal(AbortSignal.timeout(10000))
        if(r.error)throw Error('영어 운세 예약 조회 실패')
        const schedules=r.data||[],pointers=schedules.length?undefined:await queue(`air_english_${edition}_queue_v1:`,3)
        if(!schedules.length&&!pointers?.length)continue
        const {EnglishFortuneService}=await import('./englishFortuneService'),{processDailyFortunes}=await import('./dailyFortuneService')
        const result=await processDailyFortunes(new EnglishFortuneService(edition),{now,schedules,queue:pointers});processed.push(...result.processed.map(v=>({...v,edition})))
    }catch{failures.push(edition)}}
    return{processed,failures}
}
export async function runDailyScripture(){
    const publications=await queue('air_scripture_public_now_queue_v1:',1)
    const publication=publications.length?await(await import('./dailyScripturePublication')).processScripturePublications(publications):{processed:[]}
    const transitions=await queue('air_scripture_transition_queue_v1:',1)
    const transition=transitions.length?await(await import('./dailyScriptureTransition')).processScriptureTransitions(transitions):{processed:[]}
    const now=Date.now(),prefix='air_scripture_schedule_v1:',bucket=String(Math.floor(now/60000)).padStart(12,'0'),r=await db.from('global_settings').select('key,value,updated_at').like('key',prefix+'%').lte('key',prefix+bucket+':~').order('key').limit(3).abortSignal(AbortSignal.timeout(10000))
    if(r.error)throw Error('말씀 예약 조회 실패')
    const schedules=r.data||[],pointers=schedules.length?undefined:await queue('air_scripture_queue_v1:',3)
    if(!schedules.length&&!pointers?.length)return{transition,publication,processed:[]}
    const {DailyScriptureService}=await import('./dailyScriptureService'),{processDailyFortunes}=await import('./dailyFortuneService')
    return{transition,publication,...await processDailyFortunes(new DailyScriptureService(),{now,schedules,queue:pointers})}
}
export async function runSocialPublishing(){
    const events=await queue('air_social_event_v1:',3)
    if(events.length){
        const {consumeFinalPublication}=await import('./socialPublishingEvents')
        await Promise.allSettled(events.map((event:any)=>consumeFinalPublication(event,undefined,false)))
        return(await import('./socialPublishingService')).processSocialPublishingQueue()
    }
    const pointers=await queue('air_social_queue_v1:',3)
    const watches=pointers.length?undefined:await queue('air_social_watch_v1:',2)
    if(!pointers.length&&!watches?.length)return{processed:[]}
    return(await import('./socialPublishingService')).processSocialPublishingQueue(undefined,{pointers,watches})
}
export async function runChatProduction(){
    // Admission can create a run; inspect only after it has completed. A commerce
    // integration failure retains the original independent longform path.
    const {admitCommerceVideos}=await import('./stdCommerceQueue')
    const commerce=await admitCommerceVideos()
    const r=await db.rpc('std_ai_chat_production_claim',{p_id:null})
    if(r.error)throw Error('전체 제작 대기열 조회 실패')
    if(!r.data)return{processed:[],commerce}
    let engine:typeof import('./stdAiChatProductionRuns')
    try{engine=await import('./stdAiChatProductionRuns')}
    catch(error){
        // Preserve the run and release only this exact lease if module loading
        // fails. The next scheduled attempt can recover; never mark it complete.
        await db.rpc('std_ai_chat_production_checkpoint',{p_id:r.data.id,p_lease:r.data.lease_token,p_patch:{detail:'예약 처리 모듈을 다시 확인합니다.'}})
        throw error
    }
    return{...await engine.processProductionRunBatch(undefined,false,r.data),commerce}
}
