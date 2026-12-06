import { isStdRequiredVideoScene, isStdVideoPromptScene, stdRequiredVideoSceneCount } from './stdPolicy'
import { shortsSelectedVideoScenes } from './stdShortsProduction'

// Image-page completion: opening video clips plus a saved visual for every
// remaining scene. Later animation/render review has its own readiness gates.
export function savedStdVisualStepStatus(project: any, assets: any[] = []) {
    const payload = project.project_payload || {}
    const sceneData = Array.isArray(payload.scenes) && payload.scenes.length
        ? payload.scenes : (payload.structure?.scenes || payload.pregenerated_structure?.scenes
            || project.pregenerated_structure?.scenes || project.structure?.scenes || [])
    const scenes = Array.isArray(sceneData) ? sceneData : []
    const strict = payload.strict_content_identity === true
    const revisionHash = String(payload.content_identity?.script_sha256 || '')
    const media = assets.filter(asset => (!strict || (/^[a-f0-9]{64}$/.test(revisionHash)
        && asset.metadata?.content_identity?.script_sha256 === revisionHash)) && ['uploaded', 'assigned'].includes(asset.status)
        && asset.id && (asset.metadata?.gcs_path || asset.metadata?.storage_path
            || asset.metadata?.gcs_signed_url || asset.metadata?.gcs_public_url))
    const uploadedAssetsCount = scenes.filter((scene: any, index: number) => {
        const number = Number(scene.scene_number || scene.scene_order || index + 1)
        const matching = media.filter(asset => Number(asset.scene_number) === number)
        const video = Boolean((!strict && scene.video_url) || matching.some(asset => asset.asset_type === 'video'))
        if (strict) return isStdVideoPromptScene(number, project) ? video : matching.some(asset => asset.asset_type === 'image')
        return isStdRequiredVideoScene(number, project) ? video
            : Boolean(video || scene.image_url || matching.some(asset => asset.asset_type === 'image'))
    }).length
    const isImageDone = scenes.length > 0 && uploadedAssetsCount === scenes.length
    const structures = [payload.structure, payload.pregenerated_structure, project.pregenerated_structure, project.structure,
        project.source_payload?.pregenerated_structure, project.source_payload?.structure]
    const extraVideoScenes = new Set<number>()
    for (const number of shortsSelectedVideoScenes(project) || []) extraVideoScenes.add(number)
    structures.forEach(structure => {
        if (Array.isArray(structure?.motion_graphic_video_scenes)) structure.motion_graphic_video_scenes.forEach((value: unknown) => {
            const number = Number(value)
            if (Number.isInteger(number) && number > 0) extraVideoScenes.add(number)
        })
    })
    scenes.forEach((scene: any, index: number) => {
        if (scene.video_prompt_required === true || scene.video_generation_mode === 'user_upload')
            extraVideoScenes.add(Number(scene.scene_number || scene.scene_order || index + 1))
    })
    const extraVideosReady = [...extraVideoScenes].every(number => scenes.some((scene: any, index: number) =>
        Number(scene.scene_number || scene.scene_order || index + 1) === number && !strict && Boolean(scene.video_url))
        || media.some(asset => Number(asset.scene_number) === number && asset.asset_type === 'video'))
    const isVideoStepDone = extraVideoScenes.size > 0 ? isImageDone && extraVideosReady
        : isImageDone || stdRequiredVideoSceneCount(project) === 0
    // Optional directions/clips indicate video scope without becoming required uploads.
    const hasOptionalVideo = structures.some(structure => Array.isArray(structure?.wuxia_video_prompt_scenes)
        && structure.wuxia_video_prompt_scenes.length > 0)
        || scenes.some((scene: any) => Boolean(scene.video_prompt?.trim() || scene.video_url))
        || media.some(asset => asset.asset_type === 'video')
        || Object.keys(payload.wuxia_state_clips || {}).length > 0
    const videoNotRequired = stdRequiredVideoSceneCount(project) === 0 && extraVideoScenes.size === 0 && !hasOptionalVideo
    return { isImageDone, isVideoStepDone, videoNotRequired,
        uploadedAssetsCount, totalScenesCount: scenes.length }
}
