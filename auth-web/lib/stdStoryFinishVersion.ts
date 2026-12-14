/** Additional reviewed cuts are private, immutable companions to the submitted master. */
export function matchingFinishVersion(run:any,asset:any,master:any){
    const m=asset?.metadata
    if(!run||run.state!=='completed'||run.stage!=='done'||run.cancel_requested
        ||!run.project_id||!run.final_asset_id||!run.render_job_id||!run.voice_sha256
        ||asset?.project_id!==run.project_id||asset?.asset_type!=='other'||asset?.status!=='uploaded'
        ||asset?.mime_type!=='video/mp4'||m?.kind!=='story_finish_version'||m?.contract!=='story_finish_version/v1'
        ||m.production_run_id!==run.id||m.job_id!==run.render_job_id||m.source_asset_id!==run.final_asset_id
        ||m.source_sha256!==run.final_sha256||m.final_voice_sha256!==run.voice_sha256
        ||!master?.gcs_bucket||master.gcs_bucket!==m.gcs_bucket||master.sha256!==run.final_sha256
        ||master.job_id!==run.render_job_id||master.kind!=='motion_final'||m.upload_excluded!==true
        ||!/^[a-f0-9]{64}$/.test(m.sha256)||m.sha256===run.final_sha256
        ||m.review?.render_sha256!==m.sha256||m.review?.decoded!==true||m.review?.audio_source_verified!==true
        ||m.gcs_path!==`std-motion/${run.render_job_id}/versions/${run.final_sha256}/${m.sha256}.mp4`)return false
    return true
}
