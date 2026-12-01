import { SCENE_MOTIONS } from './stdSceneMotion'
import { WUXIA_MOTIONS } from './stdWuxiaMotion'
import { WUXIA_TRANSITIONS } from './stdWuxiaTransition'
import { STD_SCENE_DIRECTIONS } from './stdSceneEffectCatalog'
import { effectDurationFits, isEffectDurationSeconds, isOutgoingEffectDirection } from './stdEffectDuration'
import { FACE_EXPRESSION_DIRECTION, parseFaceExpressionList, type FaceExpression } from './stdFaceExpression'
import { faceMotionLabels, isFaceMotionId, parseFaceMotion, type FaceMotionCue } from './stdFaceMotion'

export type StdSceneEffectDirection = {
    kind: 'direction'
    id: string
    label: string
    note: string
    x: number
    y: number
    at: number
    duration_seconds?: number
    face_expression?: FaceExpression
    face_expressions?: FaceExpression[]
    face_motion?: FaceMotionCue[]
}
export type StdSceneEffectChoice =
    | { kind: 'transition'; id: string }
    | { kind: 'camera'; id: string; speed?: number }
    | StdSceneEffectDirection

export type StdSceneEffectMutation = StdSceneEffectChoice | { kind: 'remove_direction'; id: string }

export const ordinaryTransitions = ['diagonal_wipe', 'morph', 'darken', 'brighten', 'color_blend', 'grayscale_fade', 'wipe_down', 'focus', 'ripple', 'clockwise', 'blinds', 'circle_spread', 'horizontal_lines', 'push', 'zoom', 'wipe_left', 'wipe_right', 'wipe_up', 'none', 'dissolve', 'blur', 'directional_warp', 'static', 'mosaic']
const transitions = new Set<string>([...ordinaryTransitions, ...WUXIA_TRANSITIONS.map(item => item.id)])
const motions = new Set<string>([...SCENE_MOTIONS.map(item => item.id), ...WUXIA_MOTIONS.map(item => item.id)])
const fraction = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1

export function parseSceneEffectMutation(raw: unknown): StdSceneEffectMutation | null {
    if (!raw || typeof raw !== 'object') return null
    const v = raw as Record<string, unknown>
    if (typeof v.id !== 'string') return null
    if (v.duration_seconds !== undefined && (v.kind !== 'direction' || !isEffectDurationSeconds(v.duration_seconds))) return null
    if (v.kind === 'transition' && transitions.has(v.id)) return { kind: 'transition', id: v.id }
    if (v.kind === 'camera' && motions.has(v.id)) {
        if (v.speed === undefined) return { kind: 'camera', id: v.id }
        if (typeof v.speed === 'number' && [.5, 1, 1.5, 2, 3].includes(v.speed)) return { kind: 'camera', id: v.id, speed: v.speed }
        return null
    }
    // Allow removal of previously saved direction IDs even if a preset is later retired.
    if (v.kind === 'remove_direction' && /^[a-z0-9_-]{1,64}$/.test(v.id)) return { kind: 'remove_direction', id: v.id }
    if (v.kind === 'direction' && isFaceMotionId(v.id) && v.duration_seconds === undefined) {
        const cues = parseFaceMotion(v.id, v.face_motion)
        if (!cues) return null
        const first = cues[0]
        const box = 'mouth' in first ? first.mouth : first.left
        return { kind: 'direction', id: v.id, label: faceMotionLabels[v.id], note: '',
            x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2, at: 0, face_motion: cues }
    }
    if (v.kind === 'direction' && v.id === FACE_EXPRESSION_DIRECTION && v.duration_seconds === undefined) {
        try {
            const faces = parseFaceExpressionList(v)
            return { kind: 'direction', id: FACE_EXPRESSION_DIRECTION, label: '얼굴 표정',
                note: '', x: faces[0].center[0], y: faces[0].center[1], at: 0,
                ...(v.face_expressions === undefined ? { face_expression: faces[0] } : { face_expressions: faces }) }
        } catch { /* Reject malformed structured directions before calling the scene edit RPC. */ }
        return null
    }
    if (v.kind !== 'direction' || !fraction(v.x) || !fraction(v.y) || !fraction(v.at)
        || typeof v.note !== 'string' || v.note.length > 600) return null
    const preset = STD_SCENE_DIRECTIONS.find(item => item.id === v.id)
    if (!preset) return null
    return { kind: 'direction', id: preset.id, label: preset.label, note: v.note.trim(), x: v.x, y: v.y, at: v.at,
        ...(typeof v.duration_seconds === 'number' && { duration_seconds: v.duration_seconds }) }
}

export function assertSceneEffectTiming(directions: StdSceneEffectDirection[], sceneNumber: number, seconds: number, fps: number, displayedFrames?: number) {
    for (const direction of directions) {
        if (direction.duration_seconds !== undefined
            && !effectDurationFits(direction.id, direction.duration_seconds, seconds, fps, direction.at, displayedFrames)) {
            const adjustment = isOutgoingEffectDirection(direction.id) ? '지속시간을 줄여 주세요.' : '시작 지점을 앞당기거나 지속시간을 줄여 주세요.'
            throw new Error(`${sceneNumber}번 씬의 ${direction.label} 지속시간이 확정된 씬 구간에 맞지 않습니다. ${adjustment}`)
        }
    }
}

export function sceneEffectDirectionText(directions: StdSceneEffectDirection[]): string {
    return directions.filter(direction => direction.id !== FACE_EXPRESSION_DIRECTION && !isFaceMotionId(direction.id)).map(({ id, label, note, x, y, at, duration_seconds }) => {
        const percent = (n: number) => Math.round(n * 10000) / 100 + '%'
        const timing = duration_seconds !== undefined && isOutgoingEffectDirection(id)
            ? '씬 끝에 맞춰 전환' : '씬 시작 기준 ' + percent(at)
        return label + ' · ' + timing + ', 화면 왼쪽·위 기준 (' + percent(x) + ', ' + percent(y) + ')'
            + (duration_seconds === undefined ? '' : ' · 지속시간 ' + duration_seconds + '초') + (note ? ' · ' + note : '')
    }).join('\n')
}
