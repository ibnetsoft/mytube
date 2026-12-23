import {supabaseAdmin} from './supabaseAdmin'

// The minute coordinator must not load Excel/image/market engines for an empty
// queue. Queue ownership, leases, revisions and CAS cleanup stay in the service.
export async function processCommerceImports(){
    const r=await supabaseAdmin.from('global_settings').select('key,value').like('key','commerce_import_queue_v1:%').order('updated_at').limit(1).abortSignal(AbortSignal.timeout(10000))
    if(r.error)throw Object.assign(Error('엑셀 대기열 조회 실패'),{status:503})
    if(!r.data?.length)return{processed:[]}
    const {CommerceImportService}=await import('./commerceImportService')
    const service=new CommerceImportService(),results=[]
    for(const entry of r.data){
        try{
            const p=JSON.parse(entry.value),result=await service.process({owner:p.owner,external:false},p.id)
            results.push({id:p.id,state:result.state})
            if(!['queued','running','market_queueing'].includes(result.state))await supabaseAdmin.from('global_settings').delete().eq('key',entry.key).eq('value',entry.value)
            else await supabaseAdmin.from('global_settings').update({updated_at:new Date().toISOString()}).eq('key',entry.key).eq('value',entry.value)
        }catch{
            results.push({state:'retry_later'})
            await supabaseAdmin.from('global_settings').update({updated_at:new Date().toISOString()}).eq('key',entry.key).eq('value',entry.value)
        }
    }
    return{processed:results}
}
