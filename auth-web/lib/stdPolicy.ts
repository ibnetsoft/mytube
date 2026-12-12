import {isFlowAllScenes} from './stdFlowAllScenes'
import { isNonverbalProject } from './stdNonverbal'
import { isComicProject } from './stdComic'
import { motionForProject } from './stdMotionStudio'
import { shortsSelectedVideoScenes } from './stdShortsProduction'

// Legacy projects were authored with 18 required video scenes. New script-worker
// packages persist the requested count so every web execution path shares it.
export const STD_REQUIRED_CLIP_SCENE_END = 18

/** Explicit project opt-in: every scene starts as a still and may receive a clip. */
export function isStdImageFirstProject(project: any): boolean {
    if(isFlowAllScenes(project))return false
    return project?.project_payload?.image_first_optional_video === true || shortsSelectedVideoScenes(project) !== null
}

function positiveInteger(value: unknown): number | null {
    if (value == null || value === '') return null
    const parsed = Number(value)
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : null
}

function structureFrom(value: any): any {
    return value?.pregenerated_structure
        || value?.structure
        || value?.project_payload?.structure
        || {}
}

export function stdRequiredVideoSceneCount(projectOrTopic?: any): number {
    if(isFlowAllScenes(projectOrTopic)){
        const scenes=structureFrom(projectOrTopic)?.scenes
        return Array.isArray(scenes)?scenes.length:0
    }
    if (shortsSelectedVideoScenes(projectOrTopic) !== null) return 0
    // Topic 3197 was explicitly extended to 18 source-video scenes. Its legacy
    // worker snapshot still marks only the first 12, so honor the approved scope.
    if (projectOrTopic?.id === '10b3d223-1457-415a-ba40-7b947c6c1b3d') return 18
    if (isComicProject(projectOrTopic) || isNonverbalProject(projectOrTopic) || motionForProject(projectOrTopic)?.enabled) return 0
    const projectPayload = projectOrTopic?.project_payload || {}
    const sourcePayload = projectOrTopic?.source_payload || {}
    const progressPayload = projectOrTopic?.progress_payload || {}
    const structures = [
        structureFrom(projectOrTopic),
        structureFrom(projectPayload),
        structureFrom(sourcePayload),
        structureFrom(sourcePayload?.progress_payload),
    ]
    const candidates = [
        projectOrTopic?.required_video_scene_count,
        projectOrTopic?.video_scene_count,
        projectPayload?.required_video_scene_count,
        projectPayload?.video_scene_count,
        progressPayload?.required_video_scene_count,
        progressPayload?.video_scene_count,
        sourcePayload?.required_video_scene_count,
        sourcePayload?.video_scene_count,
        ...structures.flatMap(structure => [
            structure?.required_video_scene_count,
            structure?.video_scene_count,
            structure?.video_scenes,
        ]),
        projectOrTopic?.video_scenes,
        projectPayload?.video_scenes,
        progressPayload?.video_scenes,
        sourcePayload?.video_scenes,
    ]
    for (const candidate of candidates) {
        const parsed = positiveInteger(candidate)
        if (parsed != null) return parsed
    }

    for (const structure of structures) {
        const scenes = Array.isArray(structure?.scenes) ? structure.scenes : []
        const required = scenes
            .filter((scene: any) => scene?.video_prompt_required === true || scene?.video_generation_mode === 'user_upload')
            .map((scene: any, index: number) => Number(scene?.scene_number || scene?.scene_order || index + 1))
            .filter((sceneNumber: number) => Number.isInteger(sceneNumber) && sceneNumber > 0)
        if (required.length > 0) return Math.max(...required)
    }
    return STD_REQUIRED_CLIP_SCENE_END
}

export function isStdMiddleVideoScene(sceneNumber: any, project?: any): boolean {
    return isStdRequiredClipScene(sceneNumber, project)
}

export function isStdVideoPromptScene(sceneNumber: any, project?: any): boolean {
    const shorts = shortsSelectedVideoScenes(project)
    if (shorts !== null) return shorts.includes(Number(sceneNumber))
    if (isStdRequiredClipScene(sceneNumber, project)) return true
    if (isComicProject(project) || isNonverbalProject(project)) return false
    const parsed = Number(sceneNumber)
    if (!Number.isInteger(parsed) || parsed < 1) return false
    // Explicit documentary motion-graphic scenes are additional prompt slots,
    // not a contiguous extension of the mandatory opening footage range.
    const structure = structureFrom(project)
    const selected = structure?.motion_graphic_video_scenes
    const wuxiaSelected = structure?.wuxia_video_prompt_scenes
    return [selected, wuxiaSelected].some(values => Array.isArray(values) && values.some((value: unknown) => Number(value) === parsed))
}

export function isStdRequiredVideoScene(sceneNumber: any, project?: any): boolean {
    return isStdRequiredClipScene(sceneNumber, project)
}

export function isStdRequiredClipScene(sceneNumber: any, project?: any): boolean {
    if(isFlowAllScenes(project))return Number.isInteger(Number(sceneNumber))&&Number(sceneNumber)>=1&&Number(sceneNumber)<=stdRequiredVideoSceneCount(project)
    if(project?.project_payload?.render_settings?.motion?.enabled===true && project.project_payload.render_settings.motion.edit_mode==='horizontal_webtoon')return false
    if (isComicProject(project)) return false
    const parsed = Number(sceneNumber)
    return Number.isFinite(parsed) && parsed >= 1 && parsed <= stdRequiredVideoSceneCount(project)
}

/** Revisioned documentaries accept source stills and only explicitly selected videos. */
export function strictRevisionSceneUploadAllowed(project: any, sceneNumber: number, assetType: string): boolean {
    if (project?.project_payload?.strict_content_identity !== true || assetType !== 'video') return true
    return isStdVideoPromptScene(sceneNumber, project)
}
