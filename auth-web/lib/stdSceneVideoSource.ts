/** Adapt a legacy plate only after an explicit, SHA-bound actual-pixel review.
 * A legacy "reviewed" string alone never grants anatomy approval.
 */
export function sceneVideoSourceProject(project:any,scene:any){
    const structure=project?.project_payload?.structure
    const cut=structure?.scenes?.find((s:any,i:number)=>Number(s.scene_number??s.scene_order??i+1)===Number(scene.scene_number))
    const review=scene.metadata?.video_source_anatomy_review
    const asset=cut?.metadata?.cowork_image_asset
    if(!cut||!asset||!review||review.contract!=='wuxia_anatomy_review/v1'||review.passed!==true||review.decision!=='passed'
        ||review.source_sha256!==asset.sha256||review.pixel_evidence?.source_sha256!==asset.sha256
        ||review.scene_id!==cut.cut_id||review.gcs_bucket!==asset.gcs_bucket||review.gcs_path!==asset.gcs_path
        ||['head_neck','torso','shoulders_arms','wrists_hands_digits','pelvis_legs_knees','ankles_feet','left_right','prop_axis'].some(key=>review.checks?.[key]!==true)
        ||!Array.isArray(review.pixel_evidence?.observations)||!review.pixel_evidence.observations.length
        ||!/^[a-f0-9]{64}$/.test(asset.sha256||'')||!asset.gcs_bucket||!asset.gcs_path
        ||cut.anatomy_hold||structure.excluded_image_cut_ids?.includes(cut.cut_id)
        ||['excluded','failed','uncertain','review_required','repair_required'].includes(cut.image_use_status)
        ||['failed','fail','uncertain'].includes(cut.anatomy_review?.decision||cut.anatomy_review?.verdict))return project
    const adapted={...cut,source_image_sha256:asset.sha256,gcs_bucket:asset.gcs_bucket,gcs_path:asset.gcs_path,
        image_use_status:'approved',anatomy_review:{...review,verdict:'pass'}}
    return {...project,project_payload:{...project.project_payload,structure:{...structure,
        scenes:structure.scenes.map((s:any)=>s===cut?adapted:s)}}}
}

export function withSceneVideoSourceReviews(project:any,assets:any[]){
    for(const asset of assets){
        if(asset.project_id!==project.id||!['uploaded','assigned'].includes(asset.status)||asset.metadata?.kind!=='scene_video_source_review')continue
        project=sceneVideoSourceProject(project,{scene_number:asset.scene_number,metadata:{video_source_anatomy_review:asset.metadata.review}})
    }
    return project
}
