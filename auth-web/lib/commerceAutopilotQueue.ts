import {supabaseAdmin as db} from './supabaseAdmin'
import {CommerceAutopilotService} from './commerceAutopilotService'
import {domesticPrefix} from './domesticMarketStore'
export async function processCommerceAutopilotQueue(service=new CommerceAutopilotService(),selection?:any[]){
    const r=selection?{data:selection,error:null}:await db.from('global_settings').select('key,value,updated_at').like('key','commerce_autopilot_queue_v1:%').order('updated_at').limit(3).abortSignal(AbortSignal.timeout(10000));if(r.error)throw Error('통합 판매 대기열 조회 실패')
    const results=await Promise.allSettled((r.data||[]).map(async row=>{const v=JSON.parse(row.value),job=await service.store.get(domesticPrefix(v.owner,'autopilotjobs')+v.id);if(!job){if(Date.now()-Date.parse(row.updated_at)>300000)await db.from('global_settings').delete().eq('key',row.key).eq('updated_at',row.updated_at).abortSignal(AbortSignal.timeout(10000));return{state:'orphan'}}const result=await service.tick({owner:v.owner,external:false},v.id)
        if(result.job&&['completed','cancelled','needs_input','action_required'].includes(result.job.state)){await db.from('global_settings').delete().eq('key',row.key).eq('value',row.value).eq('updated_at',row.updated_at).abortSignal(AbortSignal.timeout(10000))}
        else await service.store.cas(row,v)
        return{id:v.id,state:result.job?.state||'busy'}
    }));return{processed:results.map(r=>r.status==='fulfilled'?r.value:{state:'retry'})}
}
