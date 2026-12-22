import {supabaseAdmin as db} from './supabaseAdmin'
export class ChatTtsCancelled extends Error {}
export async function assertChatTtsActive(body:any,owner:string,projectId:string) {
    if(body?.news_longform_job){
        const r=await db.from('std_news_longform_jobs').select('state,cancel_requested,lease_token,lease_until').eq('id',body.news_longform_job).eq('owner_email',owner).eq('project_id',projectId).maybeSingle()
        if(r.error)throw Error('뉴스 롱폼 음성 작업 상태를 확인하지 못했습니다.')
        const j=r.data
        if(!j||j.state!=='running'||j.cancel_requested||j.lease_token!==body.news_longform_lease||Date.parse(j.lease_until)<=Date.now())throw new ChatTtsCancelled('뉴스 롱폼 음성 작업이 취소되었거나 실행 권한이 변경되었습니다.')
    }
    if(body?.political_shorts_job){
        const r=await db.from('std_political_shorts_jobs').select('state,cancel_requested,lease_token,lease_until').eq('id',body.political_shorts_job).eq('owner_email',owner).eq('project_id',projectId).maybeSingle()
        if(r.error)throw Error('정치 뉴스 음성 작업 상태를 확인하지 못했습니다.')
        const j=r.data
        if(!j||j.state!=='running'||j.cancel_requested||j.lease_token!==body.political_shorts_lease||Date.parse(j.lease_until)<=Date.now())throw new ChatTtsCancelled('정치 뉴스 음성 작업이 취소되었거나 실행 권한이 변경되었습니다.')
    }
    if(body?.foreign_shorts_job){
        const result=await db.from('std_foreign_shorts_jobs').select('state,cancel_requested,lease_token,lease_until,settings').eq('id',body.foreign_shorts_job).eq('owner_email',owner).maybeSingle()
        const item=await db.from('std_foreign_shorts_items').select('project_id').eq('job_id',body.foreign_shorts_job).eq('project_id',projectId).maybeSingle()
        if(result.error||item.error)throw Error('재편집 음성 작업 상태를 확인하지 못했습니다.')
        const j=result.data
        if(j?.settings?.narration==='off')throw new ChatTtsCancelled('내레이션 없는 편집에서는 음성을 생성하지 않습니다.')
        if(!j||!item.data||j.state!=='running'||j.cancel_requested||j.lease_token!==body.foreign_shorts_lease||Date.parse(j.lease_until)<=Date.now())throw new ChatTtsCancelled('해외 재편집 음성 작업이 취소되었거나 실행 권한이 변경되었습니다.')
    }
    if(!body?.production_run_id)return
    const result=await db.from('std_ai_chat_production_runs').select('id,cancel_requested,state,project_id,stage').eq('id',body.production_run_id).eq('owner_email',owner).eq('project_id',projectId).maybeSingle()
    if(result.error)throw Error('음성 작업의 실행 상태를 확인하지 못했습니다.')
    if(!result.data||result.data.cancel_requested||!['queued','running','waiting_input'].includes(result.data.state)||result.data.stage!=='voice')throw new ChatTtsCancelled('전체 제작의 음성 작업이 취소되었거나 상태가 변경되었습니다.')
}
