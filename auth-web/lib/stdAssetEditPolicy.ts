import { isComicProject } from './stdComic'
import { isStdVideoPromptScene } from './stdPolicy'
import { isWuxiaMovingtoon } from './stdWuxiaPresentation'

/** An editable scene in the shared AE workspace can receive its own source artwork or clip. */
export function optInSceneVisualUpload(project: any, sceneNumber: number | null, assetType: string): boolean {
    if (project?.scene_ae_editing !== true || isWuxiaMovingtoon(project)
        || !['claimed', 'in_progress'].includes(project.status) || project.submitted_at
        || !Number.isSafeInteger(sceneNumber) || Number(sceneNumber) < 1
        || !['image', 'video'].includes(assetType)) return false
    return project.project_payload?.strict_content_identity !== true || assetType === 'image' || isStdVideoPromptScene(sceneNumber, project)
}

/** Submitted longform projects may replace an original clip before approval. */
export function canEditStdAsset(project: any, assetType: string, sceneNumber: number | null): boolean {
    const status = String(project?.status || '')
    if (status === 'approved' || status === 'canceled') return false
    if (status !== 'review_requested') return true
    if (['sfx', 'bgm'].includes(assetType) && sceneNumber == null) return true
    return assetType === 'video' && sceneNumber != null && !isComicProject(project)
        && isStdVideoPromptScene(sceneNumber, project)
}
