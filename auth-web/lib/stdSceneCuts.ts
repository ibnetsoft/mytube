export type SceneCut = {
    id: string; title: string; start_frame: number; end_frame: number;
    thumbnail?: { asset_id: string; sha256: string; frame: number };
    row_ids?: string[]; speech_anchors?: { row_id: string; text: string }[];
    framing?: string;
}
export type SceneCutView = {
    fps: number; cuts: SceneCut[]; planned: SceneCut[]; stale: boolean; frames: number;
}
export type SceneCutSource = {asset_id:string;sha256:string;source_state_sha256:string;source_in_seconds:number;play_seconds:number;start_offset_seconds:number;duration_seconds:number}
const sha = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)
const validCut = (v: any): v is SceneCut => Boolean(v && typeof v.id === 'string' && v.id.length < 200
    && typeof v.title === 'string' && v.title.length <= 300
    && Number.isInteger(v.start_frame) && Number.isInteger(v.end_frame)
    && v.start_frame >= 0 && v.end_frame > v.start_frame)

/** Dialogue rows and frame-edit segments are deliberately never used as shot boundaries. */
export function sceneCutView(project: any, number: number, sceneDuration: number, videoSource?:SceneCutSource|null): SceneCutView {
    const p = project?.project_payload || {}, index = p.scene_cut_index
    const entry = index?.contract === 'scene_cut_index/v1' && Array.isArray(index.scenes)
        ? index.scenes.find((s: any) => s.scene_number === number) : null
    const fps = Number(entry?.fps || index?.fps) || 24
    const empty: SceneCutView = {fps, cuts: [], planned: [], stale: false, frames: 0}
    if (!entry || !Number.isInteger(fps) || fps < 1 || fps > 60) return empty
    const planned = Array.isArray(entry.planned_cuts) ? entry.planned_cuts.filter(validCut) : []
    const clip = entry.source_kind==='video_asset' ? videoSource : p.wuxia_state_clips?.[entry.state_asset_id || `scene-plate-${number}`]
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

/** Bind ordinary webtoon footage to the same asset the existing scene player selects. */
export function sceneVideoCutSource(project:any,number:number,assets:readonly any[],duration:number,aeClipId?:string|null):SceneCutSource|null {
    const scoped=assets.filter(a=>a.project_id===project.id&&Number(a.scene_number)===number&&['uploaded','assigned'].includes(a.status))
        .sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')))
    const asset=aeClipId?scoped.find(a=>a.id===aeClipId):scoped.find(a=>a.asset_type==='video')
    const m=asset?.metadata||{},r=aeClipId?m.result||{}:m
    const image=scoped.find(a=>a.asset_type==='image')
    const imageSha=image?.metadata?.sha256||m.scene_directed_preview?.source_image_sha256||m.source_image_sha256
    const seconds=Number(r.duration_seconds||m.scene_directed_preview?.duration_seconds)
    if(!asset||!sha(r.sha256)||!sha(imageSha)||!Number.isFinite(seconds)||seconds<=0||!Number.isFinite(duration)||duration<=0)return null
    return {asset_id:asset.id,sha256:r.sha256,source_state_sha256:imageSha,source_in_seconds:0,play_seconds:Math.min(seconds,duration),start_offset_seconds:0,duration_seconds:seconds}
}

export function sceneCutDialogue(cut: SceneCut, rows: any[], sceneStart: number, fps: number, planned = false) {
    if (planned) return (cut.speech_anchors || []).flatMap(anchor => {
        const row = rows.find(r => r.id === anchor.row_id && r.text === anchor.text)
        return row ? [row] : []
    })
    const start = sceneStart + cut.start_frame / fps, end = sceneStart + cut.end_frame / fps
    return rows.filter(r => Number(r.start_num ?? r.start_time) < end - .000001
        && Number(r.end_num ?? r.end_time) > start + .000001 && (r.kind || r.dialogue_kind) && String(r.text || '').trim())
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
