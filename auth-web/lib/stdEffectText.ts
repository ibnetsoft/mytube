import { parsePointCaptionStyle, type PointCaptionStyle } from './stdPointCaptionStyle'
import { effectPaint, effectTextStyle, usesHorizontalOutline, type EffectBrushPaths, type EffectPaint, type EffectTextAppearance, type EffectTextPreset } from './stdEffectTextStyles'
import { captionAnimationKeys, normalizePointCaption, POINT_CAPTION_ANIMATIONS, pointCaptionFrame, sampleCaptionKeys,
    type PointCaptionAnimation, type PointCaptionLayout, type PointCaptionKey } from './stdPointCaption'
export { POINT_CAPTION_ANIMATIONS, pointCaptionFrame, type PointCaptionLayout, type PointCaptionAnimation } from './stdPointCaption'
export type { EffectBrushPaths, EffectTextGradient, EffectTextOutline } from './stdEffectTextStyles'

/** The same frozen coordinates and motion curve drive browser and native AE. */
export type EffectText = {
    kind?: 'point_caption'; animation?: PointCaptionAnimation; captionStyle?: PointCaptionStyle
    text: string; preset: EffectTextPreset; color: string; x: number; y: number; size: number; angle: number
    motion: 'right' | 'left' | 'up' | 'down' | 'still'; start: number; duration: number
} & EffectTextAppearance

export const EFFECT_MOTIONS = [
    ['right', '오른쪽으로'], ['left', '왼쪽으로'], ['up', '위로'], ['down', '아래로'], ['still', '고정'],
] as const

export const NEW_EFFECT_TEXT: EffectText = {
    text: '슈욱', preset: 'brush_glow', color: '#aa111f', x: .26, y: .43, size: .22, angle: -12, motion: 'right', start: 0, duration: .65,
}
export const NEW_POINT_CAPTION: EffectText = {
    kind: 'point_caption', animation: 'fade', text: '', preset: 'ink', color: '#ffffff',
    x: .5, y: .75, size: .082, angle: 0, motion: 'still', start: 0, duration: 1.8,
    fillMode: 'solid', outline: { enabled: true, color: '#141722', width: 5 },
}

export const needsBrushOutline = (item: EffectText) => item.preset !== 'ink' && !!item.text.trim()
    && (item.preset !== 'brush_glow' || item.text.trim().normalize('NFC') !== '슈욱')
export const needsInkOutline = (item: EffectText) => item.kind !== 'point_caption' && item.preset === 'ink' && !!item.text.trim()
    && (item.fillMode === 'solid' || item.outline !== undefined || item.gradient !== undefined)

const point = (x: number, y: number) => [x, y] as [number, number]
// Original brush lettering, centered on a 400 × 580 design box. The reversed
// inner contour in the circular stroke preserves the enclosed counter.
const rushPaths = [
    [point(-160,-76),point(-146,-113),point(-102,-163),point(-63,-214),point(19,-281),point(37,-287),point(23,-247),point(-1,-200),point(-30,-161),point(-79,-111),point(-132,-83)],
    [point(-62,-159),point(-16,-139),point(67,-136),point(83,-125),point(59,-104),point(10,-83),point(-22,-127)],
    [point(-185,-50),point(-131,-62),point(-56,-78),point(18,-102),point(119,-142),point(182,-171),point(170,-150),point(96,-93),point(9,-53),point(-61,-27),point(-186,-14)],
    [point(-112,-22),point(-82,-33),point(-72,-18),point(-88,16),point(-124,59),point(-148,77),point(-138,43)],
    [point(-35,-38),point(0,-47),point(6,-28),point(-22,15),point(-63,51),point(-80,58),point(-55,17)],
    [point(-36,115),point(-34,84),point(-16,53),point(15,29),point(65,14),point(99,25),point(117,51),point(109,82),point(78,121),point(23,144),point(-15,137)],
    [point(7,99),point(25,112),point(50,105),point(76,81),point(79,61),point(64,56),point(36,63),point(13,81)],
    [point(-117,185),point(-61,164),point(10,143),point(72,122),point(153,93),point(186,71),point(168,104),point(104,147),point(22,188),point(-70,218),point(-131,216)],
    [point(-12,198),point(28,186),point(65,170),point(100,162),point(100,180),point(79,220),point(44,258),point(-3,287),point(16,255),point(40,209),point(0,227),point(-21,222)],
]
const shift = { right: [-92,0], left: [92,0], up: [0,72], down: [0,-72], still: [0,0] } as const

type EffectTextDesign = EffectText & {
    vector: boolean; paths: EffectBrushPaths; offset: readonly [number, number]; paint?: EffectPaint[]
    entry: number; fade: number; scale: number
    caption?: Omit<PointCaptionLayout, 'paths'> & { keys: PointCaptionKey[] }
}

export function effectTextDesign(item: EffectText, brushPaths?: EffectBrushPaths, layout?: PointCaptionLayout): EffectTextDesign {
    if (item.kind === 'point_caption') {
        const { width, height, paths, lines } = layout ?? { ...pointCaptionFrame(), paths: [], lines: [] }
        const keys = captionAnimationKeys(item.animation || 'fade', item.duration, Math.min(width, height))
        const outline = item.outline ?? NEW_POINT_CAPTION.outline!
        const paint = effectPaint('ink', item.color, paths, 'still', { ...item, fillMode: 'solid', outline })?.layers
        if (item.captionStyle && paint) {
            const style = item.captionStyle
            if (style.fontWeight === 700) {
                const fill = paint.find(layer => layer.role === 'glyph-fill')
                if (fill) Object.assign(fill, { stroke: item.color, width: Math.min(width, height) * item.size * .025 })
            }
            if (style.background && lines.length) {
                const left = Math.min(...lines.map(line => line.bounds[0])) - 18
                const right = Math.max(...lines.map(line => line.bounds[2])) + 18
                const pad = Math.max(0, 10 + style.backgroundPadding)
                const top = Math.min(...lines.map(line => line.bounds[1])) - pad
                const bottom = Math.max(...lines.map(line => line.bounds[3])) + pad
                paint.unshift({ role: 'caption-background', fill: style.backgroundColor, opacity: style.backgroundOpacity,
                    paths: [[[left, top], [right, top], [right, bottom], [left, bottom]]] })
            }
        }
        const border = outline.enabled ? outline.width / 2 : 0
        const extent = (axis: number) => Math.max(0, ...lines.map(line => Math.max(Math.abs(line.bounds[axis]), Math.abs(line.bounds[axis + 2]))), ...((paint || []).flatMap(layer => layer.paths || []).flatMap(path => path.map(point => Math.abs(point[axis])))))
        const peak = Math.max(...keys.map(k => k.scale))
        const padX = (extent(0) + border) * peak / width + .05
        const padY = (extent(1) + border) * peak / height + .05
        const x = Math.max(padX, Math.min(1 - padX, item.x))
        const y = Math.max(padY, Math.min(1 - padY - keys[0].dy / height, item.y))
        return { ...item, x, y, paths, vector: !!paths.length, offset: [0, 0], paint, scale: 1,
            entry: keys[keys.length - 3].t, fade: item.duration - keys[keys.length - 2].t, caption: { width, height, lines, keys } }
    }
    const source = item.preset === 'brush_glow' && item.text.trim().normalize('NFC') === '슈욱' ? rushPaths : brushPaths || []
    const appearance = effectPaint(item.preset,item.color,source,item.motion,item)
    const paths = appearance?.geometry || source
    const vector = paths.length > 0
    return { ...item, vector, paths, offset: shift[item.motion], ...(appearance ? { paint: appearance.layers } : {}),
        entry: Math.min(.10, item.duration * .26), fade: Math.min(.16, item.duration * .36),
        scale: item.size * 1920 / (vector && item.preset !== 'ink' ? 400 : 600) }
}

export function effectTextPose(item: ReturnType<typeof effectTextDesign>, time: number) {
    const t = time - item.start
    if (item.caption) {
        const pose = sampleCaptionKeys(item.caption.keys, t)
        return { x: item.x * item.caption.width, y: item.y * item.caption.height + pose.dy, scale: pose.scale, opacity: pose.opacity }
    }
    const progress = Math.max(0, Math.min(1, t / item.entry))
    return { x: item.x * 1920 + item.offset[0] * (1-progress), y: item.y * 1080 + item.offset[1] * (1-progress),
        opacity: Math.max(0, Math.min(progress, (item.duration - t) / item.fade)), scale: item.scale * (.90 + .10 * progress) }
}

const inRange = (value: unknown, min: number, max: number): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
const hexColor = (value: unknown): value is string => typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value)

export function parseEffectTexts(value: unknown): EffectText[] {
    if (!Array.isArray(value) || value.length > 12) throw Error('씬에 넣을 효과 글자를 확인해 주세요.')
    return value.map(item => {
        if (item?.kind !== undefined && item.kind !== 'point_caption') throw Error('글자 연출 종류를 확인해 주세요.')
        const caption = item?.kind === 'point_caption'
        let text: string
        if (caption) {
            if (typeof item.text !== 'string') throw Error('포인트 자막 문구를 입력해 주세요.')
            text = normalizePointCaption(item.text)
            if (item.preset !== 'ink' || item.motion !== 'still' || item.angle !== 0 || !inRange(item.size, .01, .20)
                || !POINT_CAPTION_ANIMATIONS.some(([id]) => id === item.animation)
                || !inRange(item.x, 0, 1) || !inRange(item.y, 0, 1)
                || !inRange(item.start, 0, 3600) || !inRange(item.duration, .13, 12)) throw Error('포인트 자막의 애니메이션, 위치, 크기 또는 표시 시간을 확인해 주세요.')
        } else if (typeof item?.text !== 'string' || !item.text.trim() || item.text.trim().length > 12 || /[\r\n]/.test(item.text)
            || !effectTextStyle(item.preset)
            || !EFFECT_MOTIONS.some(([id]) => id === item.motion) || !inRange(item.x,0,1) || !inRange(item.y,0,1)
            || !inRange(item.size,.04,.50) || !inRange(item.angle,-90,90)
            || !inRange(item.start,0,3600) || !inRange(item.duration,.13,6)) {
            throw Error('효과 글자, 위치, 크기 또는 표시 시간을 확인해 주세요.')
        } else text = item.text.trim().normalize('NFC')
        if (!hexColor(item.color)) throw Error('효과 글자의 채움 색상을 확인해 주세요.')
        if (item.fillMode !== undefined && item.fillMode !== 'solid') throw Error('효과 글자의 채움 방식을 확인해 주세요.')
        const outline = item.outline, gradient = item.gradient
        if (outline !== undefined && (typeof outline?.enabled !== 'boolean' || !hexColor(outline.color) || !inRange(outline.width,1,40)))
            throw Error('효과 글자의 외곽선 색상과 두께(1~40 디자인 px)를 확인해 주세요.')
        if (gradient !== undefined && (!hexColor(gradient?.endColor) || !['horizontal','vertical','diagonal'].includes(gradient.direction)))
            throw Error('효과 글자의 그라데이션 끝 색상과 방향을 확인해 주세요.')
        return { ...(caption && {kind:'point_caption' as const, animation:item.animation, ...(item.captionStyle !== undefined ? {captionStyle:parsePointCaptionStyle(item.captionStyle)} : {})}), text, preset:item.preset, color:item.color.toLowerCase(),
            x:item.x,y:item.y,size:item.size,angle:item.angle,motion:item.motion,start:item.start,duration:item.duration,
            ...(item.fillMode === 'solid' && {fillMode:'solid' as const}),
            ...(outline !== undefined && {outline:{enabled:outline.enabled,color:outline.color.toLowerCase(),width:outline.width}}),
            ...(gradient !== undefined && {gradient:{endColor:gradient.endColor.toLowerCase(),direction:gradient.direction}}) }
    })
}

export function readSavedEffectTexts(value: unknown): EffectText[] {
    const parsed=parseEffectTexts(value)
    // JSONB reorders nested keys. Customized text always freezes in parser order.
    // Unchanged legacy jobs retain their original serialized fingerprint.
    return parsed.some(item=>item.kind === 'point_caption' || item.fillMode || item.outline || item.gradient) ? parsed : value as EffectText[]
}

export function freezeEffectTexts(items: EffectText[], scene: number, duration: number, fps: number,
    outline?: (text: string, horizontal?: boolean) => EffectBrushPaths, ink?: (text: string) => EffectBrushPaths,
    captionOutline?: (text: string, aspect: string, size: number, style?: PointCaptionStyle) => PointCaptionLayout, aspect = '16:9') {
    return items.map(item => {
        const visible = Math.min(item.duration, duration - item.start)
        if (visible < 3 / fps - 1e-7) throw Error(scene + (item.kind === 'point_caption' ? '씬 포인트 자막을' : '씬 효과 글자를') + ' 표시할 시간이 부족합니다. 시작 시점을 앞당겨 주세요.')
        if (item.kind === 'point_caption') {
            const layout = captionOutline?.(item.text, aspect, item.size, item.captionStyle)
            if (!layout?.paths.length || !layout.lines.length) throw Error('포인트 자막의 글자 윤곽을 준비하지 못했습니다.')
            return effectTextDesign({ ...item, duration: visible }, undefined, layout)
        }
        const paths = needsInkOutline(item) ? ink?.(item.text) :
            needsBrushOutline(item) ? outline?.(item.text, usesHorizontalOutline(item.preset)) : undefined
        if (needsBrushOutline(item) && !paths?.length) throw Error('붓글씨 모양을 준비하지 못했습니다.')
        if (needsInkOutline(item) && !paths?.length) throw Error('먹 글자의 윤곽을 준비하지 못했습니다.')
        return effectTextDesign({ ...item, duration: visible }, paths)
    })
}
