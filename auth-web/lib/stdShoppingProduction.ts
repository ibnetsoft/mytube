import {scriptDefaults} from './stdAiChatProduction'
import {FULL_PRODUCTION_CONTRACT} from './stdAiChatFullProduction'
import {isShoppingAutomation,validatedShoppingSettings} from './stdShoppingSettings'
import {saveProductionPlan,ProductionPlanError} from './stdAiChatProductionPlans'
import {supabaseAdmin as db} from './supabaseAdmin'

export function shoppingProductionPlan(body:any) {
    const shopping=validatedShoppingSettings(body.settings)
    const title=typeof body.title==='string'&&body.title.trim()?body.title.trim().slice(0,200):`상품 쇼핑쇼츠 · ${shopping.product_source?.product.name||new URL(shopping.product_url).hostname}`
    return {id:body.id,contract:FULL_PRODUCTION_CONTRACT,confirmed:body.confirmed,locale:body.locale||'ko',
        message:shopping.travel?shopping.selling_points:shopping.product_source?`확정 상품 자료를 근거로 ${shopping.target_seconds}초 세로형 쇼핑쇼츠를 제작합니다. ${shopping.product_source.product.name} · SKU ${shopping.product_source.product.variants.find(v=>v.id===shopping.product_source!.variant_id)!.sku}`:`상품 페이지를 근거로 ${shopping.target_seconds}초 세로형 쇼핑쇼츠를 제작합니다. ${shopping.product_url}`,
        settings:{script:{...scriptDefaults(),title,category:shopping.travel?'여행 쇼츠':'쇼핑 쇼츠',duration_minutes:Math.ceil(shopping.target_seconds/60),image_style:'realistic',shopping},
            voice:{strategy:'shopping_automatic',notes:shopping.travel?.profile==='travel_vlog/v1'?'유니 · 한국인 여성 여행 유튜버의 생생한 대화체':'한국어 설명 내레이션. 유료 음성 검수는 수행하지 않으며 청취 합격을 주장하지 않습니다.'},
            delivery:{target:'render',channel_id:null,visibility:'private'},allowed_stages:['script','images','voice','postproduction','render']}}
}
export async function startShoppingProduction(owner:string,body:any) {
    // Catalog sources must be loaded from an owned immutable revision by the
    // commerce entry point. The public URL form cannot forge a catalog receipt.
    if(body?.settings?.product_source!==undefined)throw new ProductionPlanError('상품 연동 제작 경로에서 요청하세요.')
    return startConfirmedShopping(owner,body)
}

// Only server-resolved catalog snapshots can enter this path.
export async function startConfirmedShopping(owner:string,body:any) {
    if(body?.confirmed!==true)throw new ProductionPlanError('표시된 제작 설정을 확인하고 제작 시작을 눌러 주세요.')
    // Registration needs a real owned profile. Fail before generating or billing
    // sources for an account whose project could never be registered.
    const profile=await db.from('profiles').select('id').eq('email',owner).maybeSingle()
    if(profile.error)throw new ProductionPlanError('제작 계정 정보를 확인하지 못했습니다.',503)
    if(!profile.data)throw new ProductionPlanError('등록된 제작 계정으로 로그인한 뒤 시작하세요.',403)
    const {plan}=await saveProductionPlan(owner,shoppingProductionPlan(body))
    const result=await db.rpc('std_shopping_production_start',{p_owner:owner,p_plan:plan.id,p_hash:plan.settings_sha256})
    if(result.error)throw new ProductionPlanError('쇼핑쇼츠 제작 요청을 연결하지 못했습니다. 같은 요청으로 재시도하세요.',503)
    if(result.data?.error)throw new ProductionPlanError(({busy:'진행 중인 자동 제작을 완료하거나 취소한 뒤 시작하세요.',worker:'연결된 제작 워커의 준비 상태를 확인하세요.',stale:'제작 설정이 바뀌었습니다. 다시 확인하세요.'} as any)[result.data.error]||'쇼핑쇼츠 제작 요청을 확인하세요.',409)
    return {id:result.data.id,plan_id:plan.id,started:true}
}
export async function controlShoppingProduction(owner:string,body:any){
    if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(body?.id)||!Number.isSafeInteger(body?.expected_revision)||!['retry','cancel'].includes(body?.action))throw new ProductionPlanError('쇼핑쇼츠 작업·실행 상태를 확인하세요.')
    const r=await db.rpc('std_shopping_production_control',{p_owner:owner,p_id:body.id,p_revision:body.expected_revision,p_action:body.action})
    if(r.error)throw new ProductionPlanError('쇼핑쇼츠 작업 제어를 저장하지 못했습니다.',503)
    if(r.data?.error)throw new ProductionPlanError('작업 상태가 변경되었습니다. 새로고침 후 다시 확인하세요.',409)
    return r.data
}
export async function shoppingProductions(owner:string,travelOnly=false) {
    const query=db.from('std_ai_chat_production_runs').select('id,plan_id,state,stage,revision,project_id,scene_cursor,scene_count,detail,started_at,updated_at,final_asset_id,final_sha256,render_job_id,plan:std_ai_chat_production_plans!inner(settings,message)')
        .eq('owner_email',owner).order('started_at',{ascending:false}).limit(30)
    if(travelOnly)query.not('plan.settings->script->shopping->travel','is',null)
    const result=await query
    if(result.error)throw new ProductionPlanError('쇼핑쇼츠 제작 목록을 불러오지 못했습니다.',503)
    const rows=(result.data||[]).filter((r:any)=>isShoppingAutomation((Array.isArray(r.plan)?r.plan[0]:r.plan)?.settings))
    const ids=rows.map((r:any)=>r.final_asset_id).filter(Boolean)
    const finals=ids.length?await db.from('std_project_assets').select('id,project_id,notes:metadata->review->quality_notes').in('id',ids).in('project_id',rows.map((r:any)=>r.project_id).filter(Boolean)):{data:[],error:null}
    if(finals.error)throw new ProductionPlanError('최종 영상 검수 기록을 불러오지 못했습니다.',503)
    return {items:rows.map((r:any)=>{const p=Array.isArray(r.plan)?r.plan[0]:r.plan;return {...r,plan:undefined,title:p.settings.script.title,...(travelOnly?{travel:p.settings.script.shopping.travel}:{}),
        quality_notes:finals.data?.find((a:any)=>a.id===r.final_asset_id&&a.project_id===r.project_id)?.notes||[],product_url:p.settings.script.shopping.product_url,video_url:r.state==='completed'&&r.final_asset_id?`/api/std/projects/${r.project_id}/assets/file?assetId=${r.final_asset_id}`:null}})}
}
