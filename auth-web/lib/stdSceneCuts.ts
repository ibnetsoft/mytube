export type SceneCut = {
    id: string; title: string; start_frame: number; end_frame: number;
    thumbnail?: { asset_id: string; sha256: string; frame: number };
    row_ids?: string[]; speech_anchors?: { row_id: string; text: string }[];
    framing?: string;
}
export type SceneCutView = {
    fps: number; cuts: SceneCut[]; planned: SceneCut[]; stale: boolean; frames: number;
}
const sha = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)
const validCut = (v: any): v is SceneCut => Boolean(v && typeof v.id === 'string' && v.id.length < 200
    && typeof v.title === 'string' && v.title.length <= 300
    && Number.isInteger(v.start_frame) && Number.isInteger(v.end_frame)
    && v.start_frame >= 0 && v.end_frame > v.start_frame)

/** Dialogue rows and frame-edit segments are deliberately never used as shot boundaries. */
export function sceneCutView(project: any, number: number, sceneDuration: number): SceneCutView {
    const p = project?.project_payload || {}, index = p.scene_cut_index
    const entry = index?.contract === 'scene_cut_index/v1' && Array.isArray(index.scenes)
        ? index.scenes.find((s: any) => s.scene_number === number) : null
    const fps = Number(entry?.fps || index?.fps) || 24
    const empty: SceneCutView = {fps, cuts: [], planned: [], stale: false, frames: 0}
    if (!entry || !Number.isInteger(fps) || fps < 1 || fps > 60) return empty
    const planned = Array.isArray(entry.planned_cuts) ? entry.planned_cuts.filter(validCut) : []
    const clip = p.wuxia_state_clips?.[entry.state_asset_id || `scene-plate-${number}`]
    const stale = !clip || clip.asset_id !== entry.clip_asset_id || !sha(entry.clip_sha256)
        || clip.sha256 !== entry.clip_sha256 || clip.source_state_sha256 !== entry.source_state_sha256
        || !entry.source_window || ['source_in_seconds','play_seconds','start_offset_seconds','duration_seconds'].some(key =>
            !Number.isFinite(entry.source_window[key]) || Math.abs(entry.source_window[key] - Number(clip[key] ?? 0)) > 0.000001)
        || entry.reviewed_source_sha256 !== clip.sha256 || entry.review_status !== 'reviewed_actual_frames'
        || !Number.isInteger(entry.duration_frames) || entry.duration_frames < 1
        || !Number.isFinite(entry.editor_duration_seconds) || entry.editor_duration_seconds <= 0
        || !Array.isArray(entry.cuts)
        || !Number.isFinite(sceneDuration) || Math.abs(entry.editor_duration_seconds - sceneDuration) > 1 / fps + 0.00001
    if (stale) return {...empty, planned, stale: true}
    let end = 0
    const ids = new Set<string>(), cuts: SceneCut[] = []
    for (const v of entry.cuts) {
        if (!validCut(v) || ids.has(v.id) || v.start_frame !== end || v.end_frame > entry.duration_frames) {
            return {...empty, planned, stale: true}
        }
        if (v.thumbnail && (!v.thumbnail.asset_id || !sha(v.thumbnail.sha256)
            || !Number.isInteger(v.thumbnail.frame) || v.thumbnail.frame < v.start_frame || v.thumbnail.frame >= v.end_frame)) {
            return {...empty, planned, stale: true}
        }
        ids.add(v.id);end = v.end_frame;cuts.push(v)
    }
    if (!cuts.length || end !== entry.duration_frames) return {...empty, planned, stale: true}
    return {fps, cuts, planned, stale: false, frames: entry.duration_frames}
}

export function sceneCutDialogue(cut: SceneCut, rows: any[], sceneStart: number, fps: number, planned = false) {
    if (planned) return (cut.speech_anchors || []).flatMap(anchor => {
        const row = rows.find(r => r.id === anchor.row_id && r.text === anchor.text)
        return row ? [row] : []
    })
    const start = sceneStart + cut.start_frame / fps, end = sceneStart + cut.end_frame / fps
    return rows.filter(r => Number(r.start_num ?? r.start_time) < end - .000001
        && Number(r.end_num ?? r.end_time) > start + .000001 && r.kind && String(r.text || '').trim())
}

export function sceneCutSeek(cut: SceneCut, rows: any[], sceneStart: number, fps: number) {
    const seconds = sceneStart + cut.start_frame / fps
    const row = rows.find(r => Number(r.start_num ?? r.start_time) <= seconds + .000001
        && Number(r.end_num ?? r.end_time) > seconds + .000001) || rows[0]
    return {seconds, subtitleIndex: row?.subtitleIndex}
}

export function cutClock(seconds: number) {
    const value = Math.max(0, seconds)
    return `${Math.floor(value / 60)}:${(value % 60).toFixed(2).padStart(5, '0')}`
}
