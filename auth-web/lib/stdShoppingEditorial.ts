import {outputFormatForProject} from './stdOutputFormat'

/** A separate final edit must not be confused with the protected source timeline. */
export function selectedShoppingEditorial(project:any):any|null {
    const value=project?.project_payload?.shopping_editorial_revision,progress=project?.progress_payload||{}
    if(value?.contract!=='shopping_editorial/v1')return null
    if(outputFormatForProject(project).mode!=='shorts'
        ||value.final_asset_id!==progress.shopping_final_asset_id||value.render_version!==progress.latest_render_version
        ||!Number.isFinite(value.duration_seconds)||value.duration_seconds<=0||!Array.isArray(value.shots)||!Array.isArray(value.subtitles))return null
    return value
}

/** A completed caption edit is speech-free; an unchecked "none" preference is not completion. */
export function isCaptionOnlyShoppingEditorial(project:any):boolean {
    const edit=selectedShoppingEditorial(project)
    return Boolean(edit?.caption_contract==='shopping_caption_ad/v1' && edit.narration_mode==='none'
        && project.project_payload?.narration_mode==='none' && project.progress_payload?.narration_required===false
        && !edit.source_audio_asset_id && !edit.derived_audio_asset_id)
}
export function hasReadyCaptionOnlyShoppingEditorial(project:any,assets:any[]=[]):boolean {
    if(!isCaptionOnlyShoppingEditorial(project) || project.progress_payload?.script_changed_requires_audio_regeneration)return false
    const edit=selectedShoppingEditorial(project)
    return edit.subtitles.length>0 && edit.subtitles.every((row:any)=>row.screen_only===true && row.spoken===false
        && Number.isFinite(row.start_num) && Number.isFinite(row.end_num)
        && row.start_num>=0 && row.end_num>row.start_num && row.end_num<=edit.duration_seconds+.05)
        && assets.some(asset=>asset.id===edit.final_asset_id
        && asset.project_id===project.id && asset.asset_type==='video' && ['uploaded','assigned'].includes(asset.status)
        && asset.metadata?.kind==='motion_final' && asset.metadata?.gcs_path
        && asset.metadata?.narration_mode==='none' && asset.metadata?.review?.audio_streams===0
        && ['reviewed_actual_output_samples','reviewed_actual_output'].includes(asset.metadata?.review?.visual_review)
        && /^[a-f0-9]{64}$/.test(String(asset.metadata?.sha256||''))
        && asset.metadata?.editorial_revision_id===edit.revision_id && asset.metadata?.render_version===edit.render_version
        && (project.project_payload?.strict_content_identity!==true
            || Boolean(project.project_payload?.content_identity?.script_sha256
                && asset.metadata?.content_identity?.script_sha256===project.project_payload.content_identity.script_sha256)))
}

export function editorialTimeRange(row:any):string {
    const start=Number(row?.start ?? row?.start_num ?? row?.start_time)
    const end=Number(row?.end ?? row?.end_num ?? row?.end_time)
    return Number.isFinite(start) && Number.isFinite(end) && start>=0 && end>start
        ? `${start.toFixed(2)}–${end.toFixed(2)}초` : '시간 정보 없음'
}
