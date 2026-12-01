import { subtitleDialogueSpeakerName } from './stdDialogueSceneIndex'
import { faceBoxesOverlap, isFaceMotionId, parseFaceMotion, type FaceBox, type FaceMotionId } from './stdFaceMotion'
import type { StdSceneEffectDirection } from './stdSceneEffectChoice'

type SpeechRow = { editor_row: number; text: string; dialogue_kind?: string; start: number; end: number }
type Range = { start_frame: number; end_frame: number }
type Cue = {
    mode: FaceMotionId
    character: string
    boxes: FaceBox[]
    ranges: Range[]
    speech?: { start: number; end: number }[]
}

export function freezeFaceMotion(directions: StdSceneEffectDirection[], subtitles: SpeechRow[], clock: {
    number: number; start: number; end: number; fps: number; frames?: number
}) {
    const cues: Cue[] = []
    const rows = new Map(subtitles.map(row => [row.editor_row, row]))
    const duration = clock.end - clock.start
    const frames = clock.frames ?? Math.ceil(duration * clock.fps - 1e-7)
    const range = (start: number, end: number): Range => {
        const first = Math.round(start * clock.fps)
        const last = Math.min(frames, Math.round(end * clock.fps))
        if (!Number.isFinite(first) || !Number.isFinite(last) || start < -1e-6 || end > duration + 1e-6 || last - first < 3)
            throw Error(`${clock.number}번 씬의 입모양 또는 눈 깜빡임 시간이 너무 짧거나 씬 구간을 벗어났습니다.`)
        return { start_frame: first, end_frame: last }
    }
    let fingerprint: string | undefined
    for (const direction of directions) {
        if (!isFaceMotionId(direction.id)) continue
        const parsed = parseFaceMotion(direction.id, direction.face_motion)
        if (!parsed) throw Error(`${clock.number}번 씬의 입모양 또는 눈 영역을 다시 지정해 주세요.`)
        for (const cue of parsed) {
            fingerprint ??= cue.source_fingerprint
            if (fingerprint !== cue.source_fingerprint) throw Error(`${clock.number}번 씬의 원화가 변경되었습니다. 입이나 눈을 다시 지정해 주세요.`)
            if ('mouth' in cue) {
                const speech = cue.dialogue.map(({ row, text }) => {
                    const line = rows.get(row)
                    if (line?.dialogue_kind !== 'dialogue' || line.text !== text || subtitleDialogueSpeakerName(line) !== cue.character)
                        throw Error(`${clock.number}번 씬에서 ${cue.character}의 대사가 변경되었습니다. 음성을 확정한 뒤 대사를 다시 선택해 주세요.`)
                    return { start: line.start, end: line.end }
                })
                cues.push({ mode: direction.id, character: cue.character, boxes: [cue.mouth], speech,
                    ranges: speech.map(row => range(row.start - clock.start, row.end - clock.start)) })
            } else {
                cues.push({ mode: direction.id, character: cue.character, boxes: [cue.left, cue.right],
                    ranges: [range(cue.start, cue.start + cue.duration)] })
            }
        }
    }
    for (const [index, cue] of cues.entries()) {
        const overlaps = cues.slice(0, index).some(previous => cue.boxes.some(box => previous.boxes.some(other => faceBoxesOverlap(box, other)))
            && cue.ranges.some(a => previous.ranges.some(b => a.start_frame < b.end_frame && b.start_frame < a.end_frame)))
        if (overlaps) {
            throw Error(`${clock.number}번 씬의 입 또는 눈 영역과 시간이 겹칩니다. 팝업에서 구간을 조정해 주세요.`)
        }
    }
    return cues.length ? { fingerprint, cues, fps: clock.fps } : null
}

export function matchingFaceMotionReceipt(input: any, result: any) {
    if (!input) return true
    const receipt = result?.editor_face_motion
    const hash = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
    return input.version === 1 && receipt?.version === 1 && Array.isArray(input.cues) && Array.isArray(receipt.cues)
        && input.cues.length > 0 && input.cues.length === receipt.cues.length
        && input.cues.every((cue: Cue, index: number) => {
            const actual = receipt.cues[index]
            return actual?.mode === cue.mode && actual?.character === cue.character
                && hash(actual.source_sha256) && (!input.source_sha256 || actual.source_sha256 === input.source_sha256)
                && Array.isArray(actual.ranges) && cue.ranges.length === actual.ranges.length
                && cue.ranges.every((range, i) => actual.ranges[i]?.start_frame === range.start_frame && actual.ranges[i]?.end_frame === range.end_frame)
                && Array.isArray(actual.patches) && actual.patches.length === (cue.mode === 'editor_mouth_motion' ? 3 : 2)
                && actual.patches.every(hash) && hash(actual.render_review?.frame_sha256)
                && typeof actual.render_review?.passed === 'boolean' && Boolean(actual.render_review?.reason)
        })
}
