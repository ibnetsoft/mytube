import {waitUntil} from '@vercel/functions'
import {supabaseAdmin as db} from './supabaseAdmin'
import {SocialPublishingService} from './socialPublishingService'
import {socialHash,type SocialRow} from './socialPublishingStore'

// The committed final receipt is the outbox's source of truth. Cron rediscovers
// it if this optional wakeup or its durable pointer cannot be saved.
export async function recordFinalPublication(owner:string,projectId:string,assetId:string,completedAt:string,service=new SocialPublishingService()){
    const p=await db.from('std_projects').select('format:project_payload->render_settings->output_format,planned_format:project_payload->structure->render_settings->output_format').eq('id',projectId).eq('employee_email',owner).abortSignal(AbortSignal.timeout(10000)).maybeSingle()
    if(p.error)throw Error('Final publication owner lookup failed')
    const format:any=p.data?.format||p.data?.planned_format
    if(format?.mode!=='shorts'||format?.aspect_ratio!=='9:16')return{skipped:true}
    const key='air_social_event_v1:'+socialHash([owner.toLowerCase(),projectId,assetId])
    await service.store.insert(key,{owner:owner.toLowerCase(),project_id:projectId,asset_id:assetId,completed_at:completedAt,attempts:0,due_at:0})
    const row=await service.store.get(key);if(row)waitUntil(consumeFinalPublication(row,service).catch(()=>{}))
    return{accepted:true}
}
export async function consumeFinalPublication(row:SocialRow,service=new SocialPublishingService(),run=true){
    const v=service.store.unpack(row);if(v.due_at>Date.now()||v.lease_until>Date.now())return
    const locked=await service.store.cas(row,{...v,lease_until:Date.now()+240000});if(!locked)return
    try{
        const r=await service.finalCompleted(v.owner,v.project_id,v.asset_id,v.completed_at)
        // Job + queue pointer are durable before removing the event.
        await service.store.remove(locked)
        if(r.job&&run)await service.drain({owner:v.owner},r.job.id)
        if(r.workflow_id&&run){const {CommerceAutopilotService}=await import('./commerceAutopilotService');await new CommerceAutopilotService().tick({owner:v.owner,external:false},r.workflow_id)}
    }catch(e:any){
        if(e.name==='SocialError'&&[400,404].includes(e.status)){await service.store.remove(locked);return}
        await service.store.cas(locked,{...v,lease_until:0,attempts:(v.attempts||0)+1,due_at:Date.now()+Math.min(3600000,30000*2**Math.min(7,v.attempts||0)),detail:'최종 파일과 채널 연결을 확인한 뒤 다시 시도합니다.'})
    }
}
