/** Replace one scene's visual projection while preserving unsaved speech and every other cut. */
export function mergeSceneRefresh(previous:any,projectId:string,number:number,data:any,imageUrl:string,videoUrl:string){
    if(!previous||previous.project.id!==projectId||Number(data.scene?.scene_number)!==number)return previous
    const assets=new Map((previous.assets||[]).map((asset:any)=>[asset.id,asset]))
    for(const asset of data.assets||[])if(asset.project_id===projectId&&Number(asset.scene_number)===number)assets.set(asset.id,asset)
    const payload=previous.project.project_payload||{}
    const clips={...payload.wuxia_state_clips}
    for(const id of data.state_ids||[])delete clips[id]
    Object.assign(clips,data.state_clips||{})
    return {...previous,assets:[...assets.values()],project:{...previous.project,
        project_payload:{...payload,wuxia_state_clips:clips,...(data.reviewed_source_scene?.source_image_sha256?{structure:{...payload.structure,
            scenes:(payload.structure?.scenes||[]).map((cut:any)=>Number(cut.scene_number)===number?{...cut,
                source_image_sha256:data.reviewed_source_scene.source_image_sha256,gcs_bucket:data.reviewed_source_scene.gcs_bucket,
                gcs_path:data.reviewed_source_scene.gcs_path,image_use_status:data.reviewed_source_scene.image_use_status,
                anatomy_review:data.reviewed_source_scene.anatomy_review}:cut)}}:{})}},
        scenes:previous.scenes.map((scene:any)=>Number(scene.scene_number)===number?{...scene,
            image_url:imageUrl||scene.image_url,video_url:videoUrl||null,video_prompt:data.scene.video_prompt,
            metadata:{...scene.metadata,...data.scene.metadata},updated_at:data.scene.updated_at}:scene)}
}
