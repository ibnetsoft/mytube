import catalog from './shoppingUgcCatalog.json'
export function shoppingUgcDirection(format:string,category:string){
    if(format!=='ugc_review')return null
    const profile=catalog.profiles[category as keyof typeof catalog.profiles]||catalog.profiles.default
    return{contract:catalog.contract,...profile,speech:catalog.speech,editing:catalog.editing,motion:catalog.motion,disclosure:catalog.disclosure,verified_personal_experience:false}
}
export function ugcRenderDisclosure(project:any,end:number){
    const plan=(project.project_payload?.structure||project.structure||project.pregenerated_structure||{}).shopping_video_plan
    return plan?.format==='ugc_review'&&plan?.ugc?.contract===catalog.contract&&Number.isFinite(end)&&end>0?{shopping_ugc_disclosure:{text:catalog.disclosure,start:0,end}}:{}
}
/** Owner/run-scoped delivery permission, never a visual-review pass. */
export function ugcReviewInput(input:any,settings:any){
    const shopping=settings?.script?.shopping
    return shopping?.contract==='shopping_video_settings/v1'&&shopping.format==='ugc_review'
        &&input?.provider==='flow'&&input.execution_scope==='shopping_apparel/v1'&&input.shopping_motion_policy
        ?{...input,shopping_motion_policy:{...input.shopping_motion_policy,review_profile:'ugc_design_identity/v1'}}:input
}
export function ugcQualityNotesDelivery(policy:any,input:any,review:any,runId:string,projectId:string,scene:number){
    return policy?.contract==='ugc_quality_notes_delivery/v1'&&policy.run_id===runId&&policy.project_id===projectId
        &&policy.source_sha256===input?.source?.sha256&&policy.anatomy_required===true
        &&Array.isArray(policy.allowed_scene_numbers)&&policy.allowed_scene_numbers.includes(scene)&&input?.provider==='flow'&&input?.shopping_motion_policy?.review_profile==='ugc_design_identity/v1'
        &&review?.anatomy_passed===true&&review.face_review_evidence?.source_face_found===true&&review.face_review_evidence.sample_count>=8&&review.disposition==='usable_with_quality_notes'
        &&review.delivery_policy?.contract===policy.contract&&review.delivery_policy.run_id===runId
        &&review.delivery_policy.source_sha256===policy.source_sha256&&review.delivery_policy.visual_review_approved===false&&review.automated_disposition==='rejected'
        &&Array.isArray(review.notes)&&review.notes.length>0&&review.notes.length<=30
        &&review.notes.every((n:unknown)=>typeof n==='string'&&n.trim().length>0&&n.length<=3000)
}
