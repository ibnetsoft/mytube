import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {supabaseAdmin as db} from './supabaseAdmin'
import {requireStdUser} from './stdWeb'
import {ProductionPlanError,saveProductionPlan} from './stdAiChatProductionPlans'
import {shoppingProductionPlan} from './stdShoppingProduction'
import {shoppingSettingsSummary,SHOPPING_AUTOMATION_CONTRACT,validatedShoppingSettings} from './stdShoppingSettings'
import {commerceUuid,validatedCommerceProduct,validatedCommerceBrief,commerceCreativeSource,COMMERCE_BRIEF_CONTRACT} from './commerceCatalog'
import {defaultAssetSelection,inferApparelKind,inferApparelGender,resolveShoppingAssets} from './shoppingAssetLibrary'
import {SocialStore,socialKey} from './socialPublishingStore'

type Principal={owner:string;connection_id?:string;external:boolean}
const tokenPrefix='air_commerce_'
const hash=(value:any)=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex')
const error=(message:string,status=400):never=>{throw new ProductionPlanError(message,status)}
async function read(query:any){const r=await query.abortSignal(AbortSignal.timeout(15000));if(r.error)error('상품 연동 저장소에 연결하지 못했습니다.',503);return r.data}
async function call(name:string,args:any){const data=await read(db.rpc(name,args));if(data?.error){
    const messages:any={missing:'내 상품·연결을 찾지 못했습니다.',revoked:'해제된 상품 연동입니다.',stale:'상품 또는 작업 버전이 바뀌었습니다. 다시 확인하세요.',conflict:'같은 요청 ID의 내용이 다릅니다.',invalid:'연동 설정을 확인하세요.',limit:'대기 중인 상품이 많습니다. 작업 완료 후 다시 요청하세요.',source:'같은 사진 ID에 다른 원본 해시를 사용할 수 없습니다.'}
    error(messages[data.error]||'상품 연동 요청을 처리하지 못했습니다.',data.error==='missing'?404:409)
}return data}
export async function commerceBody(req:Request){
    const reader=req.body?.getReader();if(!reader)return error('입력 내용이 없습니다.')
    const chunks:Uint8Array[]=[];let size=0
    while(true){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>256000){await reader.cancel();error('상품 입력은 256KB 이하로 전송하세요.',413)}chunks.push(r.value)}
    try{const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!body||typeof body!=='object'||Array.isArray(body))throw Error();return body}catch{error('JSON 상품 입력을 확인하세요.')}
}
export async function commercePrincipal(req:Request):Promise<Principal>{
    const header=req.headers.get('authorization')||''
    if(header.startsWith('Bearer '+tokenPrefix)){
        const token=header.slice(7)
        if(!/^air_commerce_[a-f0-9-]{36}\.[A-Za-z0-9_-]{43}$/.test(token))error('상품 연동 인증이 필요합니다.',401)
        const row=await read(db.from('std_commerce_connections').select('id,owner_email,revoked_at,expires_at').eq('token_sha256',hash(token)).maybeSingle())
        if(!row||row.revoked_at||Date.parse(row.expires_at)<=Date.now())error('상품 연동 키가 만료되었거나 해제되었습니다.',401)
        return{owner:row.owner_email,connection_id:row.id,external:true}
    }
    const auth=await requireStdUser(req)
    if(!auth.ok)return error('AIR Studio 로그인이 필요합니다.',401)
    return{owner:auth.requester.email.toLowerCase(),external:false}
}
export async function commerceConnection(p:Principal,id?:string){
    const target=p.connection_id||id;if(!commerceUuid(target))error('상품 연동을 선택하세요.')
    if(p.connection_id&&id&&id!==p.connection_id)error('내 상품 연동을 확인하세요.',404)
    const row=await read(db.from('std_commerce_connections').select('id,owner_email,external_store_id,label,revoked_at,expires_at').eq('id',target).eq('owner_email',p.owner).maybeSingle())
    if(!row)error('내 상품 연동을 찾지 못했습니다.',404)
    if(row.revoked_at||Date.parse(row.expires_at)<=Date.now())error('상품 연동이 해제되었거나 만료되었습니다.',403)
    return row
}
export async function commerceConnections(p:Principal,body?:any){
    if(p.external)error('AIR Studio에서 연결을 관리하세요.',403)
    if(!body)return{items:await read(db.from('std_commerce_connections').select('id,external_store_id,label,created_at,expires_at,revoked_at').eq('owner_email',p.owner).order('created_at',{ascending:false}).limit(50))}
    if(body.action==='revoke'){
        if(!commerceUuid(body.id))error('연결 ID를 확인하세요.')
        return call('std_commerce_revoke',{p_owner:p.owner,p_connection:body.id})
    }
    if(body.action==='rotate'){
        if(!commerceUuid(body.id))error('연결 ID를 확인하세요.')
        const token=tokenPrefix+body.id+'.'+randomBytes(32).toString('base64url'),expires_at=new Date(Date.now()+90*86400000).toISOString()
        const result=await db.from('std_commerce_connections').update({token_sha256:hash(token),expires_at}).eq('id',body.id).eq('owner_email',p.owner).is('revoked_at',null).select('id,external_store_id,label,expires_at').maybeSingle()
        if(result.error)error('연동 키를 갱신하지 못했습니다.',503)
        if(!result.data)error('갱신할 내 상품 연결을 확인하세요.',404)
        return{connection:result.data,token,show_once:true}
    }
    if(body.action)error('상품 연결 동작을 확인하세요.')
    const store=body.external_store_id,label=body.label
    if(typeof store!=='string'||!store.trim()||store.length>160||typeof label!=='string'||!label.trim()||label.length>120)error('판매점 ID와 연결 이름을 입력하세요.')
    const profile=await read(db.from('profiles').select('id').eq('email',p.owner).maybeSingle());if(!profile)error('등록된 AIR 계정으로 로그인하세요.',403)
    const count=await read(db.from('std_commerce_connections').select('id').eq('owner_email',p.owner).is('revoked_at',null).limit(20));if(count.length>=20)error('사용하지 않는 연결을 해제한 뒤 추가하세요.',409)
    const id=randomUUID(),token=tokenPrefix+id+'.'+randomBytes(32).toString('base64url')
    const expires_at=new Date(Date.now()+90*86400000).toISOString()
    const r=await db.from('std_commerce_connections').insert({id,owner_email:p.owner,external_store_id:store.trim(),label:label.trim(),token_sha256:hash(token),expires_at}).select('id,external_store_id,label,expires_at').single()
    if(r.error)error(r.error.code==='23505'?'이미 연결된 판매점 ID입니다. 기존 연결을 해제한 뒤 다시 연결하세요.':'상품 연결을 저장하지 못했습니다.',r.error.code==='23505'?409:503)
    return{connection:r.data,token,show_once:true,scopes:['catalog:write','catalog:read','video:request','video:read','video:control']}
}
export async function commerceProducts(p:Principal,connectionId?:string){
    const c=await commerceConnection(p,connectionId)
    return{items:await read(db.from('std_commerce_products').select('id,external_id,name,revision,updated_at').eq('connection_id',c.id).order('updated_at',{ascending:false}).limit(50))}
}
export async function saveCommerceProduct(p:Principal,body:any){
    const c=await commerceConnection(p,body.connection_id),product=validatedCommerceProduct(body.product)
    if(!Number.isSafeInteger(body.expected_revision)||body.expected_revision<0)error('현재 상품 버전을 입력하세요. 신규 상품은 0입니다.')
    return call('std_commerce_product_save',{p_owner:p.owner,p_connection:c.id,p_expected:body.expected_revision,p_product:product,p_hash:hash(product)})
}
export async function commerceProduct(p:Principal,id:string){
    if(!commerceUuid(id))error('상품 ID를 확인하세요.')
    let query=db.from('std_commerce_products').select('id,connection_id,external_id,name,revision,updated_at').eq('id',id).eq('owner_email',p.owner)
    if(p.connection_id)query=query.eq('connection_id',p.connection_id)
    const product=await read(query.maybeSingle());if(!product)error('내 상품을 찾지 못했습니다.',404)
    await commerceConnection(p,product.connection_id)
    const version=await read(db.from('std_commerce_product_versions').select('snapshot,sha256').eq('product_id',id).eq('revision',product.revision).single())
    return{...product,product:version.snapshot,sha256:version.sha256}
}
export async function commerceVideoPreview(p:Principal,id:string,body:any){
    const current=await commerceProduct(p,id)
    const source=validatedCommerceBrief({contract:COMMERCE_BRIEF_CONTRACT,connection_id:current.connection_id,product_id:id,product_revision:current.revision,variant_id:body.variant_id,product:current.product})
    const input=body.settings||{}
    if(Object.keys(input).some(k=>!['audience','selling_points','format','visual_style','look','length_mode','target_seconds','image_count','video_scene_count','source_strategy','source_video_policy','publication_scope','assets','paid_voice_review','music'].includes(k)))error('지원하는 영상 설정만 입력하세요.')
    const settings=validatedShoppingSettings({contract:SHOPPING_AUTOMATION_CONTRACT,product_url:'',product_details:'',audience:'',selling_points:'',format:'auto',visual_style:'auto',look:'clean_studio',length_mode:'fixed',target_seconds:30,assets:defaultAssetSelection(),paid_voice_review:false,music:'none',...input,product_source:source})
    const settings_hash=hash(settings),creative=commerceCreativeSource(source)
    const inferred={name:source.product.name,evidence:[{field:'category',value:source.product.category},{field:'description',value:source.product.description},...source.product.facts]}
    const resolved=settings.source_strategy==='ai_tryon'||settings.format==='ugc_review'?resolveShoppingAssets(settings.format==='ugc_review'&&settings.assets.background_id==='auto'?{...settings.assets,background_id:'living-warm'}:settings.assets,inferApparelKind(inferred),`${current.connection_id}:${id}:${source.variant_id}`,inferApparelGender(inferred)):null
    const creative_hash=hash({...settings,product_source:{...creative,assets:creative.assets.map(({url,...a})=>a),source_videos:creative.source_videos?.map(({url,source_url,...v})=>v)}})
    return{product_id:id,product_revision:current.revision,connection_id:current.connection_id,variant_id:source.variant_id,settings,settings_hash,creative_hash,
        summary:{...shoppingSettingsSummary(settings),model:resolved?.model.name||null,model_id:resolved?.model.id||null,template:resolved?.template.label||null,background:resolved?.background.label||null,product_name:source.product.name,sku:creative.variant.sku,options:creative.variant.options,source_photos:creative.assets.map(a=>({id:a.id,sha256:a.sha256,role:a.role})),source_video_count:creative.source_videos?.length||0,source_video_policy:settings.source_video_policy,structure:'도입 → 특징·사용 정보 → 선택 포인트',spoken_gap_seconds:0.17},confirmation_required:true}
}
export async function requestCommerceVideo(p:Principal,body:any,publication?:{workflow_id:string}){
    if(body.confirmed!==true||!commerceUuid(body.id)||!commerceUuid(body.product_id)||!/^[a-f0-9]{64}$/.test(body.expected_settings_hash||''))error('표시된 상품·영상 설정을 확인하고 제작 시작을 눌러 주세요.')
    let priorQuery=db.from('std_commerce_request_receipts').select('id,connection_id,request_id,preview_sha256').eq('id',body.id).eq('owner_email',p.owner)
    if(p.connection_id)priorQuery=priorQuery.eq('connection_id',p.connection_id)
    const prior=await read(priorQuery.maybeSingle())
    if(prior){await commerceConnection(p,prior.connection_id);if(prior.preview_sha256!==body.expected_settings_hash)error('같은 요청 ID의 설정이 변경되었습니다.',409);return commerceVideoStatus(p,prior.request_id)}
    const profile=await read(db.from('profiles').select('id').eq('email',p.owner).maybeSingle());if(!profile)error('등록된 AIR 제작 계정을 확인하세요.',403)
    const preview=await commerceVideoPreview(p,body.product_id,body)
    if(body.expected_revision!==preview.product_revision||body.expected_settings_hash!==preview.settings_hash)error('상품·제작 설정이 바뀌었습니다. 최종 설정을 다시 확인하세요.',409)
    const {plan}=await saveProductionPlan(p.owner,shoppingProductionPlan({id:body.id,confirmed:true,settings:preview.settings,locale:'ko'}))
    if(publication){
        if(p.external||!commerceUuid(publication.workflow_id))error('통합 발행 작업을 확인하세요.',403)
        const store=new SocialStore(),key=socialKey(p.owner,'commerceplans',plan.id)
        const bound=await store.get(key)||await store.insert(key,{workflow_id:publication.workflow_id,owner:p.owner})||await store.get(key)
        if(!bound||store.unpack(bound).workflow_id!==publication.workflow_id||store.unpack(bound).owner!==p.owner)error('제작 요청의 통합 작업이 다릅니다.',409)
    }
    const result=await call('std_commerce_video_enqueue',{p_owner:p.owner,p_connection:preview.connection_id,p_product:body.product_id,p_revision:preview.product_revision,p_variant:preview.variant_id,p_id:body.id,p_plan:plan.id,p_plan_hash:plan.settings_sha256,p_preview_hash:preview.settings_hash,p_creative_hash:preview.creative_hash})
    return commerceVideoStatus(p,result.id)
}
export async function commerceVideoStatus(p:Principal,id:string){
    if(!commerceUuid(id))error('제작 요청 ID를 확인하세요.')
    let query=db.from('std_commerce_video_requests').select('id,connection_id,product_id,product_revision,variant_id,state,revision,run_id,plan_id,detail,created_at,updated_at').eq('id',id).eq('owner_email',p.owner)
    if(p.connection_id)query=query.eq('connection_id',p.connection_id)
    const row=await read(query.maybeSingle());if(!row)error('내 상품 제작 요청을 찾지 못했습니다.',404)
    await commerceConnection(p,row.connection_id)
    const run=row.run_id?await read(db.from('std_ai_chat_production_runs').select('id,plan_id,state,stage,revision,detail,project_id,final_asset_id,final_sha256,updated_at').eq('id',row.run_id).eq('owner_email',p.owner).maybeSingle()):null
    if(row.run_id&&!run)error('연결된 제작 상태를 확인하지 못했습니다.',503)
    if(run&&run.plan_id!==row.plan_id)error('제작 요청의 설정 연결이 다릅니다.',503)
    const final=run?.state==='completed'&&commerceUuid(run.project_id)&&commerceUuid(run.final_asset_id)&&/^[a-f0-9]{64}$/.test(run.final_sha256||'')
    const project=final?await read(db.from('std_projects').select('cover:project_payload->shorts_cover_design').eq('id',run.project_id).eq('employee_email',p.owner).maybeSingle()):null
    const cover=project?.cover?.production_run_id===run?.id&&commerceUuid(project?.cover?.final_asset_id)?project.cover.final_asset_id:null
    return{...row,state:run?.state||row.state,stage:run?.stage||'admission',run_revision:run?.revision??null,detail:run?.detail||(row.state==='cancelled'?'제작 접수가 취소되었습니다.':row.detail||'제작 슬롯·워커 준비 대기'),
        updated_at:run?.updated_at||row.updated_at,project_id:run?.project_id||null,result:final?{asset_id:run.final_asset_id,sha256:run.final_sha256,project_url:`/std?tab=render&projectId=${run.project_id}`,owner_video_url:`/api/std/projects/${run.project_id}/assets/file?assetId=${run.final_asset_id}`,owner_cover_url:cover?`/api/std/projects/${run.project_id}/assets/file?assetId=${cover}`:null} :null,paid_voice_review:false}
}
export async function commerceVideoRequests(p:Principal,connectionId?:string){
    const c=await commerceConnection(p,connectionId)
    const rows=await read(db.from('std_commerce_video_requests').select('id,product_id,product_revision,variant_id,state,revision,run_id,detail,created_at').eq('connection_id',c.id).order('created_at',{ascending:false}).limit(50))
    const ids=rows.map((r:any)=>r.run_id).filter(Boolean)
    const runs=ids.length?await read(db.from('std_ai_chat_production_runs').select('id,state,stage,revision,detail,project_id').eq('owner_email',p.owner).in('id',ids)):[]
    return{items:rows.map((row:any)=>{const run=runs.find((r:any)=>r.id===row.run_id);return{...row,state:run?.state||row.state,stage:run?.stage||'admission',detail:run?.detail||row.detail||'제작 슬롯·워커 준비 대기',run_revision:run?.revision??null,project_id:run?.project_id||null}})}
}
export async function controlCommerceVideo(p:Principal,id:string,body:any){
    const current=await commerceVideoStatus(p,id)
    if(!['cancel','retry'].includes(body.action)||!Number.isSafeInteger(body.expected_revision))error('제작 제어 요청을 확인하세요.')
    await call('std_commerce_video_control',{p_owner:p.owner,p_connection:current.connection_id,p_id:id,p_revision:body.expected_revision,p_run_revision:body.expected_run_revision??null,p_action:body.action})
    return commerceVideoStatus(p,id)
}
