import { SCENE_DIRECTION_GROUPS } from './stdSceneEffectCatalog'

export const DEFAULT_IMPACT_SHAKE_SECONDS = 0.25
export const MIN_EFFECT_DURATION_SECONDS = 0.10
const outgoingIds = new Set(SCENE_DIRECTION_GROUPS.transition.flatMap(group => group.entries.map(([id]) => id)))

export function isOutgoingEffectDirection(id: string) {
    return outgoingIds.has(id)
}

export function isEffectDurationSeconds(value: unknown): value is number {
    return typeof value === 'number' && value >= MIN_EFFECT_DURATION_SECONDS
        && Number.isSafeInteger(Math.round(value * 30))
}

export function effectDurationWindow(id: string, sceneSeconds: number, fps: number, at: number, seconds?: number, displayedFrames?: number) {
    if (!Number.isFinite(sceneSeconds) || sceneSeconds <= 0 || (fps !== 24 && fps !== 30)
        || !Number.isFinite(at) || at < 0 || at > 1) {
        return { startFrame: 0, frameCount: 0, availableFrames: 0, maxSeconds: 0 }
    }
    const frameCount = id !== 'impact_shake' && displayedFrames !== undefined && Number.isSafeInteger(displayedFrames)
        ? displayedFrames : Math.floor(sceneSeconds * fps + 1e-7)
    const outgoing = isOutgoingEffectDirection(id)
    const anchorFrame = outgoing ? 0 : Math.round(at * sceneSeconds * fps)
    // A shake includes a final neutral sample. Other windows use an exclusive end frame.
    const availableFrames = Math.max(0, frameCount - anchorFrame - (id === 'impact_shake' ? 1 : 0))
    const maxHundredths = Math.ceil((availableFrames + 0.5) * 100 / fps) - 1
    const maxSeconds = availableFrames >= 2 ? maxHundredths / 100 : 0
    const startFrame = outgoing && isEffectDurationSeconds(seconds)
        ? Math.max(0, frameCount - Math.round(seconds * fps)) : anchorFrame
    return { startFrame, frameCount, availableFrames, maxSeconds }
}

export function effectDurationFits(id: string, seconds: number, sceneSeconds: number, fps: number, at: number, displayedFrames?: number) {
    if (!isEffectDurationSeconds(seconds)) return false
    const span = Math.round(seconds * fps)
    const { availableFrames } = effectDurationWindow(id, sceneSeconds, fps, at, seconds, displayedFrames)
    return Number.isSafeInteger(span) && span >= 2 && span <= availableFrames
}
