import reviewedPrompts from './wuxiaStateClipPrompts.json'
import {withSceneVideoSourceReviews} from './stdSceneVideoSource'
/** Source-bound, optional footage inside an existing still-state window. */
export const WUXIA_CLIP = 'wuxia_state_clip/v1'
export function canEditWuxiaClip(status: string, completedDelivery: boolean) {
    if (['approved','canceled','cancelled'].includes(status)) return false
    return status !== 'review_requested' || completedDelivery
}
/** Earlier webtoon deliveries store one source-bound still per cut rather than a state package. */
export function legacyClipState(scene: any, number: number, excluded: any[]) {
    const sha = String(scene.source_image_sha256 || '').toLowerCase()
    if (!/^[a-f0-9]{64}$/.test(sha) || !scene.gcs_bucket || !scene.gcs_path || !number) return null
    const review = scene.anatomy_review || scene.anatomy_approval
    if (excluded.includes(scene.cut_id) || scene.anatomy_hold || ['excluded','failed','uncertain','review_required','repair_required'].includes(scene.image_use_status)
        || (review?.source_sha256 === sha && ['failed','fail','uncertain','review_required','repair_required'].includes(review.decision || review.verdict))) return null
    return {
        scene_number: number, asset_id: `scene-plate-${number}`, sha256: sha,
        ...(review?.source_sha256 === sha && review.passed !== false && ['pass','passed'].includes(review.decision || review.verdict)
            ? { anatomy_approval: { ...review, decision: 'passed', source_sha256: sha } } : {}),
        gcs_bucket: scene.gcs_bucket, gcs_path: scene.gcs_path, start: 0, end: 1,
        media_url: `/api/std/assets/gcs-file?bucket=${encodeURIComponent(scene.gcs_bucket)}&path=${encodeURIComponent(scene.gcs_path)}`,
        description: scene.visual_action || scene.scene_title || '', preview_duration_seconds: Number(scene.duration_seconds || scene.target_duration) || 0,
    }
}
export function wuxiaClipStates(project: any, sceneNumber?: number): any[] {
    const payload = project?.project_payload || project || {}
    const structure = payload.structure || {}, pkg = structure.wuxia_ae_package || payload.wuxia_ae_package
    if (!pkg) {
        if ((structure.image_style || payload.image_style || structure.effective_user_settings?.image_style) !== 'wuxia_webtoon') return []
        return (structure.scenes || []).flatMap((scene: any, index: number) => {
            const number = Number(scene.scene_number || scene.scene_order || index + 1)
            const state = (!sceneNumber || number === sceneNumber) && legacyClipState(scene, number, structure.excluded_image_cut_ids || [])
            return state ? [state] : []
        })
    }
    return (pkg.scenes || []).flatMap((scene: any) => {
        const number = Number(String(scene.scene_id).match(/S(\d+)$/)?.[1])
        return sceneNumber && number !== sceneNumber ? [] : (scene.states || []).map((state: any) => ({ ...state, scene_number: number }))
    })
}

export function legacyAttachedPlate(project: any, number: number) {
    const p = project?.project_payload || {}
    if (p.structure?.wuxia_ae_package || p.wuxia_ae_package || !p.wuxia_state_clips?.[`scene-plate-${number}`]) return null
    return wuxiaClipStates(project, number)[0] || null
}

/** Isolate explicitly picked native settings; a delivery's historical values may already be baked into its footage. */
function legacyPickerRow(project: any, number: number) {
    const p = project?.project_payload
    if (!p || p.structure?.wuxia_ae_package || p.wuxia_ae_package) return null
    const row = (p.structure?.scenes || []).find((s: any, i: number) => Number(s.scene_number || s.scene_order || i + 1) === number)
    const meta = row?.metadata || {}
    const camera = meta.picker_camera_selected || row?.picker_camera_selected
    const transition = meta.picker_transition_selected || row?.picker_transition_selected
    if (!camera && !transition) return null
    return {
        scene_number: number,
        image_effect: camera ? (meta.image_effect ?? row.image_effect ?? 'none') : 'none',
        motion_speed: meta.motion_speed ?? row.motion_speed,
        transition_effect: transition ? (meta.transition_effect ?? row.transition_effect ?? 'none') : 'none',
    }
}

export function legacyPickerPlate(project: any, number: number) {
    return legacyPickerRow(project, number) ? wuxiaClipStates(project, number)[0] || null : null
}

/** In-memory adapter for just the cut being previewed/frozen, never saved into the project. */
export function projectForAttachedPlate(project: any, number: number, start: number, duration: number, stillSource = true) {
    const p = project?.project_payload
    if (!p || p.structure?.wuxia_ae_package || p.wuxia_ae_package) return project
    const attached = legacyAttachedPlate(project, number)
    const picked = stillSource && legacyPickerRow(project, number)
    if (!attached && !picked) return project
    const plate = attached || wuxiaClipStates(project, number)[0]
    if (!plate) throw Error(`${number}번 씬 원화의 사용 상태와 저장 위치·SHA를 확인해 주세요.`)
    const previous = number > 1 && wuxiaClipStates(project, number - 1)[0]
    if (number > 1 && !previous && picked && /^(wipe_(left|right|up|down)|dissolve)$/.test(picked.transition_effect))
        throw Error(`${number - 1}번 씬의 전환 배경으로 사용할 원화를 확인해 주세요.`)
    const scenes = [
        ...(previous ? [{ scene_id: `S${number-1}`, states: [previous], graphics: [] }] : []),
        { scene_id: `S${number}`, states: [plate], graphics: [], preview_start_seconds: start, preview_duration_seconds: duration || plate.preview_duration_seconds },
    ]
    return { ...project, project_payload: { ...p, structure: { ...p.structure,
        ...(picked ? {scenes: [picked]} : {}),
        wuxia_ae_package: { contract: 'wuxia_still_ae_episode/v1', scenes } } } }
}
export function validWuxiaClip(clip: any): boolean {
    const finite = (v: any) => typeof v === 'number' && Number.isFinite(v)
    return clip?.contract === WUXIA_CLIP && /^[a-f0-9]{64}$/.test(clip.sha256 || '')
        && /^[a-f0-9]{64}$/.test(clip.source_state_sha256 || '') && !!clip.asset_id
        && typeof clip.gcs_bucket === 'string' && !!clip.gcs_bucket
        && typeof clip.gcs_path === 'string' && !!clip.gcs_path && !clip.gcs_path.split('/').includes('..')
        && Number.isInteger(clip.width) && Number.isInteger(clip.height) && clip.width >= 640 && clip.height >= 360
        && clip.width * clip.height <= 16_000_000 && Math.abs(clip.width / clip.height - 16 / 9) < .01
        && finite(clip.duration_seconds) && clip.duration_seconds > 0 && clip.duration_seconds <= 30
        && finite(clip.source_in_seconds) && clip.source_in_seconds >= 0
        && finite(clip.play_seconds) && clip.play_seconds > 0
        && clip.source_in_seconds + clip.play_seconds <= clip.duration_seconds + 1e-6
        && finite(clip.start_offset_seconds) && clip.start_offset_seconds >= 0
}
export function withWuxiaStateClips(project: any, assets: any[]) {
    project=withSceneVideoSourceReviews(project,assets)
    const states = new Map(wuxiaClipStates(project).map(s => [s.asset_id, s]))
    const clips: Record<string, any> = {}, issues: string[] = [], restoreIds: Record<string,string> = {}, seen = new Set<string>()
    for (const asset of [...assets].filter(a => a.metadata?.kind === 'wuxia_state_clip' && a.metadata?.ready === true)
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)))) {
        const clip = asset.metadata.clip, state = states.get(clip?.state_asset_id)
        if (!state || seen.has(state.asset_id)) continue
        seen.add(state.asset_id) // A disabled latest attachment must not resurrect older footage.
        if (!['uploaded', 'assigned'].includes(asset.status) || asset.metadata.enabled === false) continue
        restoreIds[state.asset_id] = asset.id
        if (state.sha256 !== clip.source_state_sha256 || !validWuxiaClip(clip)) { issues.push(`${state.asset_id}: 원화 또는 영상 연결이 달라졌습니다. 원화로 복원하거나 다시 업로드해 주세요.`); continue }
        clips[state.asset_id] = { ...clip, media_url: `/api/std/projects/${encodeURIComponent(project.id)}/assets/file?assetId=${encodeURIComponent(asset.id)}` }
    }
    return { ...project, project_payload: { ...project.project_payload, wuxia_state_clips: clips, wuxia_state_clip_issues: issues, wuxia_state_clip_restore_ids: restoreIds } }
}
export function wuxiaStateClipFrame(project: any, state: any, seconds: number, start: number, end: number, fps: number) {
    const clip = (project?.project_payload || project)?.wuxia_state_clips?.[state?.asset_id]
    if (!clip) return null
    if (!validWuxiaClip(clip) || clip.source_state_sha256 !== state.sha256) throw Error('영상과 원화의 연결이 달라졌습니다.')
    const from = Number(state.start || 0) * (end - start) + clip.start_offset_seconds
    const until = Number(state.end ?? 1) * (end - start)
    if (from + clip.play_seconds > until + 1e-6) throw Error('영상 사용 길이가 상태 컷 구간보다 깁니다. 사용 구간을 줄여 주세요.')
    const local = Math.floor(Math.max(0, seconds - start) * fps + 1e-7) / fps
    if (local < from - 1e-7 || local >= from + clip.play_seconds - 1e-7) return null
    return { clip, source_seconds: clip.source_in_seconds + local - from }
}
/** A source-checked attachment owns its scene preview, including its original-still tail. */
export function hasAttachedWuxiaClip(project: any, states: readonly any[]) {
    const clips = project?.project_payload?.wuxia_state_clips || {}
    return states.some(state => !state.anatomy_hold && validWuxiaClip(clips[state.asset_id])
        && clips[state.asset_id].source_state_sha256 === state.sha256)
}
export function wuxiaClipPrompt(state: any): string {
    const reviewed=(reviewedPrompts as Record<string, {prompt:string}>)[state?.sha256]
    if(reviewed)return reviewed.prompt
    return `Create a single image-to-video shot using ONLY the attached original state artwork as the visual reference. Preserve the exact character faces, anatomy, outfits, injuries, weapon shape and ownership, setting, framing and lighting. 16:9. Fixed camera; no zoom. Animate only the action already supported by this image: ${String(state.description || 'a restrained continuation of the depicted moment')}. One clear action, then settle naturally. Do not introduce another character, new object, next scene, camera transition, text, lettering, speech bubbles or subtitles. No dialogue, narration, music or audio. Do not duplicate or morph hands, weapons or faces. Do not add impact flashes or debris before actual contact. Keep motion small enough to remain consistent with the following still. Deliver a short clip; the editor will use the explicitly selected source interval at normal speed.`
}
