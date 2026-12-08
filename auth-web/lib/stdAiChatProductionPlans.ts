import {createHash} from 'node:crypto'
import {supabaseAdmin as db} from './supabaseAdmin'
import {FULL_PRODUCTION_CONTRACT,validatedFullProductionSettings,type ProductionChannel} from './stdAiChatFullProduction'

const columns='id,message,locale,status,settings,confirmed_at,settings_sha256'
export class ProductionPlanError extends Error {constructor(message:string,public status=400){super(message)}}
export async function productionChannels():Promise<ProductionChannel[]> {
    // Public channel labels only. Saving a target is not an upload entitlement.
    const {data,error}=await db.from('categories').select('upload_channel_id,upload_channel_name,upload_channel_handle').not('upload_channel_id','is',null).limit(200).abortSignal(AbortSignal.timeout(15000))
    if(error)throw new ProductionPlanError('유튜브 채널 목록을 불러오지 못했습니다.',503)
    return [...new Map((data||[]).filter(row=>Number.isSafeInteger(row.upload_channel_id)&&row.upload_channel_id>0).map(row=>[row.upload_channel_id,{id:row.upload_channel_id,name:row.upload_channel_name||row.upload_channel_handle||String(row.upload_channel_id),handle:row.upload_channel_handle||''}])).values()]
}
export async function productionPlans(owner:string) {
    const {data,error}=await db.from('std_ai_chat_production_plans').select(columns).eq('owner_email',owner).order('confirmed_at',{ascending:false}).limit(10).abortSignal(AbortSignal.timeout(15000))
    if(error)throw new ProductionPlanError('전체 제작 설정을 불러오지 못했습니다.',503)
    return {plans:data||[],execution_enabled:true}
}
export async function saveProductionPlan(owner:string,body:any) {
    if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(body?.id)||body.contract!==FULL_PRODUCTION_CONTRACT||body.confirmed!==true)throw new ProductionPlanError('설정을 검토하고 확정·저장을 눌러 주세요.')
    if(typeof body.message!=='string'||!body.message.trim()||body.message.length>12000||!['ko','en','vi','th'].includes(body.locale))throw new ProductionPlanError('제작 요청과 언어를 확인해 주세요.')
    let settings
    try{settings=validatedFullProductionSettings(body.settings)}catch(e){throw new ProductionPlanError(e instanceof Error?e.message:'전체 제작 설정을 확인해 주세요.')}
    if(settings.delivery.target==='youtube') {
        if(!(await productionChannels()).some(channel=>channel.id===settings.delivery.channel_id))throw new ProductionPlanError('현재 선택 가능한 유튜브 채널을 확인해 주세요.')
        if(settings.delivery.visibility==='public'&&body.public_confirmed!==true)throw new ProductionPlanError('유튜브 공개 게시 허용을 확인해 주세요.')
    }
    const message=body.message.trim(),hash=createHash('sha256').update(JSON.stringify({message,locale:body.locale,settings})).digest('hex')
    const inserted=await db.from('std_ai_chat_production_plans').insert({id:body.id,owner_email:owner,contract:FULL_PRODUCTION_CONTRACT,message,locale:body.locale,settings,settings_sha256:hash,status:'setup_confirmed'}).select(columns).abortSignal(AbortSignal.timeout(15000)).single()
    if(inserted.error?.code==='23505') {
        const prior=await db.from('std_ai_chat_production_plans').select('id,message,locale,status,settings,confirmed_at,settings_sha256').eq('id',body.id).eq('owner_email',owner).abortSignal(AbortSignal.timeout(15000)).maybeSingle()
        if(prior.error)throw new ProductionPlanError('전체 제작 설정 저장을 확인하지 못했습니다.',503)
        if(!prior.data||prior.data.settings_sha256!==hash)throw new ProductionPlanError('같은 설정 ID의 내용이 변경되었습니다.',409)
        return {plan:prior.data,execution_enabled:true,started:false}
    }
    if(inserted.error)throw new ProductionPlanError('전체 제작 설정을 저장하지 못했습니다.',503)
    return {plan:inserted.data,execution_enabled:true,started:false}
}
