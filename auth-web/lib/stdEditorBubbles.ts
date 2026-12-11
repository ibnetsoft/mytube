import catalog from './wuxiaBubblePresets.json'
import { wuxiaTextLines } from './stdWuxiaGraphic'

export const WUXIA_BUBBLE_PRESETS = catalog.presets
export const WUXIA_BUBBLE_VERSION = catalog.version
export const bubblePreset = (id: string) => WUXIA_BUBBLE_PRESETS.find(preset => preset.id === id)
export type BubbleChoice = { row: number; text: string; style: string; center: [number, number]; tail?: [number, number] }

/** Rebind only an explicitly edited source row; stale/reordered choices stay excluded. */
export function rebindBubbleChoiceText(choices: BubbleChoice[], row: number, previousText: string, text: string): BubbleChoice[] {
    const before = previousText.trim(), after = text.trim()
    if (before === after || !choices.some(choice => choice.row === row && choice.text === before)) return choices
    return choices.flatMap(choice => choice.row === row && choice.text === before
        ? after ? [{ ...choice, text: after }] : [] : [choice])
}
type Point = [number, number]
const bound = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

export function bubbleGeometry(style: string, text: string, center: Point, tail?: Point) {
    const preset = bubblePreset(style)!
    const length = Array.from(text).length
    const font = length > 200 ? 29 : length > 100 ? 35 : 40
    // Size the body to the lettering while keeping space for a connected tail or rays.
    const w = bound(length * 40 + 148, 260, length > 100 ? 1200 : style === 'thought_radial' ? 1000 : 820)
    const lines = wuxiaTextLines(text, w * .67, font)
    const h = Math.max(158, lines.length * font * 1.2 + 110)
    const radial = preset.shape === 'radial'
    const x = bound(center[0] * 1920, w / 2 + (radial ? 160 : 48), 1920 - w / 2 - (radial ? 160 : 48))
    const y = bound(center[1] * 1080, h / 2 + (radial ? 85 : 48), 1080 - h / 2 - (radial ? 85 : 48))
    const rx = w / 2, ry = h / 2
    const direction = preset.tail && (tail || [x / 1920 + .08, y / 1080 + .12])
    const dx = direction ? direction[0] * 1920 - x : 0, dy = direction ? direction[1] * 1080 - y : 0
    const angle = Math.atan2(dy / ry, dx / rx)
    const chamfer = Math.min(ry * .32, rx * .2)
    const contour = (a: number, index = 0): Point => {
        const co = Math.cos(a), si = Math.sin(a)
        // The same vertices are sent to the browser and AE. Round shapes
        // sample their curves densely and are rendered as closed vector paths.
        if (preset.shape === 'rect' || preset.shape === 'bevel') {
            const factor = Math.min(1 / Math.max(1e-6, Math.abs(co)), 1 / Math.max(1e-6, Math.abs(si)))
            const diagonal = preset.shape === 'bevel' ? (rx + ry - chamfer) / Math.max(1e-6, Math.abs(co) * rx + Math.abs(si) * ry) : factor
            const snap = Math.min(factor, diagonal)
            return [x + rx * co * snap, y + ry * si * snap]
        }
        const power = preset.shape === 'rounded' ? .42 : 1
        const radius = preset.shape === 'cloud' ? .92 + .08 * Math.cos(a * 9) : preset.shape === 'spike' && index % 2 ? (preset.teeth === 9 ? .79 : .87) : 1
        return [x + rx * Math.sign(co) * Math.pow(Math.abs(co), power) * radius, y + ry * Math.sign(si) * Math.pow(Math.abs(si), power) * radius]
    }
    const root = contour(angle)
    const distance = Math.hypot(dx, dy)
    const tailLength = distance > Math.hypot(root[0] - x, root[1] - y) + 10 ? 58 : 0
    const gap = tailLength ? Math.min(.17, 23 / Math.hypot(rx * Math.sin(angle), ry * Math.cos(angle))) : 0
    const steps = preset.teeth ? preset.teeth * 2 : 160
    const body = Array.from({ length: steps + (tailLength ? 1 : 0) }, (_, i) =>
        contour(angle + gap + (Math.PI * 2 - gap * 2) * i / steps, i))
    if (tailLength) body.push([bound(root[0] + tailLength * dx / distance, 3, 1917), bound(root[1] + tailLength * dy / distance, 3, 1077)])
    const rays = Array.from({ length: preset.rays || 0 }, (_, i): Point[] => {
        const a = i * Math.PI * 2 / preset.rays!
        const strength = .5 + ((i * 23) % 27) / 43
        const whiteEdge = contour(a)
        const outer = [x + (rx + 133 * strength) * Math.cos(a), y + (ry + 70 * strength) * Math.sin(a)] as Point
        const width = 1.8 + i % 5 * .95
        return [[whiteEdge[0] + Math.sin(a) * width, whiteEdge[1] - Math.cos(a) * width],
            outer, [whiteEdge[0] - Math.sin(a) * width, whiteEdge[1] + Math.cos(a) * width]]
    })
    return { body, rays, x, y, lines, font, stroke: preset.stroke ?? 3, dash: preset.dash }
}
