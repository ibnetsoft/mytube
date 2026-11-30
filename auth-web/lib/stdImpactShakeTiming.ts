export const DEFAULT_IMPACT_SHAKE_SECONDS = 0.25
export const MIN_IMPACT_SHAKE_SECONDS = 0.10

export function isImpactShakeSeconds(value: unknown): value is number {
    return typeof value === 'number' && value >= MIN_IMPACT_SHAKE_SECONDS
        && Number.isSafeInteger(Math.round(value * 30))
}

export function impactShakeWindow(sceneSeconds: number, fps: number, at: number) {
    if (!Number.isFinite(sceneSeconds) || sceneSeconds <= 0 || (fps !== 24 && fps !== 30)
        || !Number.isFinite(at) || at < 0 || at > 1) {
        return { startFrame: 0, availableFrames: 0, maxSeconds: 0 }
    }
    const startFrame = Math.round(at * sceneSeconds * fps)
    const lastFrame = Math.floor(sceneSeconds * fps + 1e-7) - 1
    const availableFrames = Math.max(0, lastFrame - startFrame)
    // The ending neutral frame must be visible. A value exactly at the half-frame rounds up.
    const maxHundredths = Math.ceil((availableFrames + 0.5) * 100 / fps) - 1
    const maxSeconds = availableFrames >= 2 ? maxHundredths / 100 : 0
    return { startFrame, availableFrames, maxSeconds }
}

export function impactShakeFits(seconds: number, sceneSeconds: number, fps: number, at: number) {
    if (!isImpactShakeSeconds(seconds)) return false
    const span = Math.round(seconds * fps)
    const { availableFrames } = impactShakeWindow(sceneSeconds, fps, at)
    return Number.isSafeInteger(span) && span >= 2 && span <= availableFrames
}
