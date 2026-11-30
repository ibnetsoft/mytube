import { SCENE_MOTIONS } from './stdSceneMotion'
import { WUXIA_MOTIONS } from './stdWuxiaMotion'
import { WUXIA_TRANSITIONS } from './stdWuxiaTransition'
import { STD_SCENE_DIRECTIONS } from './stdSceneEffectCatalog'
import { impactShakeFits, isImpactShakeSeconds } from './stdImpactShakeTiming'

export type StdSceneEffectDirection = {
    kind: 'direction'
    id: string
    label: string
    note: string
    x: number
    y: number
    at: number
    duration_seconds?: number
}
export type StdSceneEffectChoice =
    | { kind: 'transition'; id: string }
    | { kind: 'camera'; id: string; speed?: number }
    | StdSceneEffectDirection

export type StdSceneEffectMutation = StdSceneEffectChoice | { kind: 'remove_direction'; id: string }

const ordinaryTransitions = ['diagonal_wipe', 'morph', 'darken', 'brighten', 'color_blend', 'grayscale_fade', 'wipe_down', 'focus', 'ripple', 'clockwise', 'blinds', 'circle_spread', 'horizontal_lines', 'push', 'zoom', 'wipe_left', 'wipe_right', 'wipe_up', 'none', 'dissolve', 'blur', 'directional_warp', 'static', 'mosaic']
const transitions = new Set<string>([...ordinaryTransitions, ...WUXIA_TRANSITIONS.map(item => item.id)])
const motions = new Set<string>([...SCENE_MOTIONS.map(item => item.id), ...WUXIA_MOTIONS.map(item => item.id)])
const fraction = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1

export function parseSceneEffectMutation(raw: unknown): StdSceneEffectMutation | null {
    if (!raw || typeof raw !== 'object') return null
    const v = raw as Record<string, unknown>
    if (typeof v.id !== 'string') return null
    if (v.duration_seconds !== undefined && (v.kind !== 'direction' || v.id !== 'impact_shake'
        || !isImpactShakeSeconds(v.duration_seconds))) return null
    if (v.kind === 'transition' && transitions.has(v.id)) return { kind: 'transition', id: v.id }
    if (v.kind === 'camera' && motions.has(v.id)) {
        if (v.speed === undefined) return { kind: 'camera', id: v.id }
        if (typeof v.speed === 'number' && [.5, 1, 1.5, 2, 3].includes(v.speed)) return { kind: 'camera', id: v.id, speed: v.speed }
        return null
    }
    // Allow removal of previously saved direction IDs even if a preset is later retired.
    if (v.kind === 'remove_direction' && /^[a-z0-9_-]{1,64}$/.test(v.id)) return { kind: 'remove_direction', id: v.id }
    if (v.kind !== 'direction' || !fraction(v.x) || !fraction(v.y) || !fraction(v.at)
        || typeof v.note !== 'string' || v.note.length > 600) return null
    const preset = STD_SCENE_DIRECTIONS.find(item => item.id === v.id)
    if (!preset) return null
    return { kind: 'direction', id: preset.id, label: preset.label, note: v.note.trim(), x: v.x, y: v.y, at: v.at,
        ...(typeof v.duration_seconds === 'number' && { duration_seconds: v.duration_seconds }) }
}

export function assertSceneEffectTiming(directions: StdSceneEffectDirection[], sceneNumber: number, seconds: number, fps: number) {
    for (const direction of directions) {
        if (direction.id === 'impact_shake' && direction.duration_seconds !== undefined
            && !impactShakeFits(direction.duration_seconds, seconds, fps, direction.at)) {
            throw new Error(`${sceneNumber}번 씬의 충격 흔들림이 확정된 씬 구간에 맞지 않습니다. 시작 지점을 앞당기거나 지속시간을 줄여 주세요.`)
        }
    }
}

export function sceneEffectDirectionText(directions: StdSceneEffectDirection[]): string {
    return directions.map(({ label, note, x, y, at, duration_seconds }) => {
        const percent = (n: number) => Math.round(n * 10000) / 100 + '%'
        return label + ' · 씬 시작 기준 ' + percent(at) + ', 화면 왼쪽·위 기준 (' + percent(x) + ', ' + percent(y) + ')'
            + (duration_seconds === undefined ? '' : ' · 지속시간 ' + duration_seconds + '초') + (note ? ' · ' + note : '')
    }).join('\n')
}
