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
