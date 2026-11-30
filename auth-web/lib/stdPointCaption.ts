import type { EffectBrushPaths } from './stdEffectTextStyles'

export const POINT_CAPTION_ANIMATIONS = [
    ['fade', '페이드'], ['slide_up', '아래에서 등장'], ['pop', '팝 강조'],
] as const
export type PointCaptionAnimation = typeof POINT_CAPTION_ANIMATIONS[number][0]
export type PointCaptionLine = { text: string; bounds: [number, number, number, number] }
export type PointCaptionLayout = { width: number; height: number; paths: EffectBrushPaths; lines: PointCaptionLine[] }
export type PointCaptionKey = { t: number; dy: number; scale: number; opacity: number }

export function pointCaptionFrame(aspect = '16:9') {
    return aspect === '9:16' ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 }
}

export function normalizePointCaption(value: string) {
    const parts = value.normalize('NFC').replace(/\r\n?/g, '\n').split('\n').map(line => line.trim())
    const text = parts.join('\n')
    if (parts.length > 2 || parts.some(line => !line) || Array.from(text).length > 48 || /[\x00-\x09\x0b-\x1f\x7f-\x9f\u2028\u2029]/.test(text)) {
        throw Error('포인트 자막 문구를 1~48자, 빈 줄 없이 최대 두 줄로 입력해 주세요.')
    }
    return text
}

export function captionAnimationKeys(animation: PointCaptionAnimation, duration: number, shortEdge: number): PointCaptionKey[] {
    const enter = Math.min(animation === 'fade' ? .22 : .30, duration * .35)
    const fadeOut = Math.min(.20, duration * .25)
    const key = (t: number, dy = 0, scale = 1, opacity = 1) => ({ t, dy, scale, opacity })
    const first = key(0, animation === 'slide_up' ? shortEdge * .042 : 0, animation === 'pop' ? .80 : 1, 0)
    return [first, ...(animation === 'pop' ? [key(enter * .62, 0, 1.07)] : []), key(enter),
        key(duration - fadeOut), key(duration, 0, 1, 0)]
}

export function sampleCaptionKeys(keys: PointCaptionKey[], t: number) {
    if (t <= 0) return keys[0]
    for (let i = 1; i < keys.length; i++) {
        const a = keys[i - 1], b = keys[i]
        if (t <= b.t) {
            const progress = (t - a.t) / (b.t - a.t)
            return { dy: a.dy + (b.dy - a.dy) * progress, scale: a.scale + (b.scale - a.scale) * progress,
                opacity: a.opacity + (b.opacity - a.opacity) * progress }
        }
    }
    return keys[keys.length - 1]
}
