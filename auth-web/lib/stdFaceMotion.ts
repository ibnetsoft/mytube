export const faceMotionLabels = {
    editor_mouth_motion: '입모양 움직임',
    editor_eye_blink: '눈 깜빡임',
} as const

export type FaceMotionId = keyof typeof faceMotionLabels
export type FaceBox = [number, number, number, number]
export type FaceMotionCue = {
    character: string
    source_fingerprint: string
} & (
    { mouth: FaceBox; dialogue: { row: number; text: string }[] }
    | { left: FaceBox; right: FaceBox; start: number; duration: number }
)

export const MAX_FACE_MOTION_CUES = 12

export function isFaceMotionId(id: string): id is FaceMotionId {
    return Object.hasOwn(faceMotionLabels, id)
}

export function isFaceBox(raw: unknown): raw is FaceBox {
    return Array.isArray(raw) && raw.length === 4
        && raw.every(value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1)
        && raw[2] - raw[0] >= .005 && raw[3] - raw[1] >= .005
        && raw[2] - raw[0] <= .35 && raw[3] - raw[1] <= .28
}

export function faceBoxesOverlap(a: FaceBox, b: FaceBox) {
    return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
}

export function parseFaceMotion(id: FaceMotionId, raw: unknown): FaceMotionCue[] | null {
    if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_FACE_MOTION_CUES) return null
    const cues: FaceMotionCue[] = []
    const usedRows = new Set<number>()
    for (const cue of raw) {
        if (!cue || typeof cue.character !== 'string' || !cue.character.trim() || cue.character.length > 80
            || /[\x00-\x1f]/.test(cue.character)
            || typeof cue.source_fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(cue.source_fingerprint)
            || cues.some(previous => previous.source_fingerprint !== cue.source_fingerprint)) return null
        const common = { character: cue.character.trim(), source_fingerprint: cue.source_fingerprint }
        if (id === 'editor_mouth_motion') {
            if (!isFaceBox(cue.mouth) || !Array.isArray(cue.dialogue) || !cue.dialogue.length || cue.dialogue.length > 50) return null
            const dialogue: { row: number; text: string }[] = []
            for (const line of cue.dialogue) {
                if (!line || !Number.isSafeInteger(line.row) || line.row < 0 || usedRows.has(line.row)
                    || typeof line.text !== 'string' || !line.text.trim() || line.text.length > 2000) return null
                usedRows.add(line.row)
                dialogue.push({ row: line.row, text: line.text })
            }
            cues.push({ ...common, mouth: cue.mouth, dialogue: dialogue.sort((a, b) => a.row - b.row) })
        } else {
            if (!isFaceBox(cue.left) || !isFaceBox(cue.right) || cue.left[0] >= cue.right[0] || faceBoxesOverlap(cue.left, cue.right)
                || !Number.isFinite(cue.start) || !Number.isFinite(cue.duration) || cue.start < 0
                || cue.duration < .1 || cue.duration > 3 || cue.start + cue.duration > 3600) return null
            cues.push({ ...common, left: cue.left, right: cue.right, start: cue.start, duration: cue.duration })
        }
    }
    return cues
}

export function faceMotionSetting(cues: FaceMotionCue[] | undefined) {
    return JSON.stringify(cues || [], (_, value) => value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value)
}
