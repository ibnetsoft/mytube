export const EDITABLE_BUBBLES = 'editable_scene_bubbles/v1'
export type BubbleBox = { x: number; y: number; width: number; height: number }
export type EditableBubble = { id: string; row_id: string; text: string; speaker: string; start_frame: number; end_frame: number;
    image_asset_id: string; image_sha256: string; box: BubbleBox; default_box: BubbleBox; fade_in_frames?: number; fade_out_frames?: number }
export type EditableBubbles = { contract: typeof EDITABLE_BUBBLES; scene: number; width: number; height: number; fps: number; frames: number;
    source_clip_asset_id: string; source_clip_sha256: string; source_state_sha256: string; state_asset_id: string;
    clean_asset_id: string; clean_sha256: string; clock_sha256: string; cues: EditableBubble[] }
export function clampBubbleBox(box: BubbleBox): BubbleBox {
    const width = Math.max(.06, Math.min(.94, box.width)), height = Math.max(.035, Math.min(.8, box.height))
    return { x: Math.max(0, Math.min(1 - width, box.x)), y: Math.max(0, Math.min(1 - height, box.y)), width, height }
}
export function validateBubbleEdits(composition: EditableBubbles, edits: unknown): EditableBubble[] {
    if (!Array.isArray(edits) || edits.length !== composition.cues.length) throw Error('말풍선 목록이 달라졌습니다. 다시 열어 주세요.')
    const seen = new Set<string>()
    return composition.cues.map(cue => {
        const edit = edits.find((item: any) => item?.id === cue.id), b = edit?.box
        if (!b || seen.has(edit.id) || Object.keys(b).sort().join() !== 'height,width,x,y'
            || !Object.values(b).every(v => typeof v === 'number' && Number.isFinite(v))) throw Error('말풍선 위치와 크기를 확인해 주세요.')
        seen.add(edit.id)
        const box = clampBubbleBox(b)
        if (Object.keys(box).some(k => Math.abs(box[k as keyof BubbleBox] - b[k]) > 1e-6)) throw Error('말풍선이 화면 밖으로 나갑니다.')
        return { ...cue, box }
    })
}
export function bubblePixelBox(box: BubbleBox, width: number, height: number) {
    return { x: Math.round(box.x * width), y: Math.round(box.y * height), width: Math.max(2, Math.round(box.width * width)), height: Math.max(2, Math.round(box.height * height)) }
}
export function bubbleClockRows(rows: any[], scene: number) {
    const selected = rows.filter(r => Number(r.scene_number) === scene), start = Math.min(...selected.map(r => Number(r.start_num ?? r.start_time)))
    return selected.map(r => ({ id: r.id, text: r.text, speaker: r.speaker, voice_id: r.voice_id,
        start: Math.round((Number(r.start_num ?? r.start_time) - start) * 1e6), end: Math.round((Number(r.end_num ?? r.end_time) - start) * 1e6) }))
}
