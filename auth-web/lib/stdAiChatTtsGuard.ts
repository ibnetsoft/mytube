import {supabaseAdmin as db} from './supabaseAdmin'
export class ChatTtsCancelled extends Error {}
export async function assertChatTtsActive(body:any,owner:string,projectId:string) {
    if(!body?.production_run_id)return
    const result=await db.from('std_ai_chat_production_runs').select('id,cancel_requested,state,project_id,stage').eq('id',body.production_run_id).eq('owner_email',owner).eq('project_id',projectId).maybeSingle()
    if(result.error)throw Error('음성 작업의 실행 상태를 확인하지 못했습니다.')
    if(!result.data||result.data.cancel_requested||!['queued','running','waiting_input'].includes(result.data.state)||result.data.stage!=='voice')throw new ChatTtsCancelled('전체 제작의 음성 작업이 취소되었거나 상태가 변경되었습니다.')
}
