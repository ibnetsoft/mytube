import { wuxiaBubbleContour } from './stdWuxiaBubble'
import { wuxiaFontFamily, wuxiaTextLines } from './stdWuxiaGraphic'

// Animation/timing and speaker metadata do not change the artwork cache key.
export function bubbleImageKey(g: any) {
    return JSON.stringify([g.text, g.bubble_style, g.layout, g.geometry, g.style?.font, g.style?.size, g.style?.fill])
}

export function bubbleImageLayout(g: any) {
    if (g.geometry) {
        const a = g.geometry, all: number[][] = [...a.body, ...a.rays.flat()]
        const left = Math.floor(Math.min(...all.map(p => p[0])) - 8), top = Math.floor(Math.min(...all.map(p => p[1])) - 8)
        return { x: a.x, y: a.y, lines: a.lines as string[], size: a.font as number,
            shape: { path: `M ${a.body.map((p: number[]) => p.join(' ')).join(' L ')} Z`, points: a.body },
            rays: a.rays as number[][][], stroke: a.stroke as number, dash: a.dash as number[] | undefined, background: '#fff',
            left, top, width: Math.ceil(Math.max(...all.map(p => p[0])) + 8) - left, height: Math.ceil(Math.max(...all.map(p => p[1])) + 8) - top }
    }
    const l = g.layout, s = g.style || {}, x = l.center[0] * 1920, y = l.center[1] * 1080
    const w = l.size[0] * 1920, h = l.size[1] * 1080
    const lines = wuxiaTextLines(g.text, w * .72, s.size || 38)
    const size = Math.min(s.size || 38, h * .76 / (lines.length * 1.16))
    const shape = wuxiaBubbleContour([x, y], [w, h], l.offscreen_speaker ? undefined : l.tail?.map((n: number, i: number) => n * (i ? 1080 : 1920)), g.bubble_style)
    const left = Math.floor(Math.min(...shape.points.map(p => p[0])) - 4), top = Math.floor(Math.min(...shape.points.map(p => p[1])) - 4)
    const width = Math.ceil(Math.max(...shape.points.map(p => p[0])) + 4) - left
    const height = Math.ceil(Math.max(...shape.points.map(p => p[1])) + 4) - top
    return { x, y, lines, size, shape, left, top, width, height, rays: [] as number[][][], stroke: 3, dash: g.bubble_style === 'whisper' ? [12, 8] : undefined, background: '#fffef7' }
}

const cache = new Map<string, Promise<{ url: string; left: number; top: number; width: number; height: number }>>()
export function bubbleImage(g: any) {
    const key = bubbleImageKey(g)
    const saved = cache.get(key)
    if (saved) return saved
    const pending = (async () => {
        const a = bubbleImageLayout(g), family = wuxiaFontFamily(g.style?.font)
        const loaded = await document.fonts.load(`700 ${a.size}px "${family}"`, g.text)
        if (!loaded.length) throw Error('말풍선 글꼴을 불러오지 못했습니다.')
        const canvas = document.createElement('canvas'), scale = 2
        canvas.width = a.width * scale; canvas.height = a.height * scale
        const ctx = canvas.getContext('2d')!
        ctx.scale(scale, scale); ctx.translate(-a.left, -a.top)
        ctx.fillStyle = '#0a0a0a'
        for (const ray of a.rays) { const p = new Path2D(`M ${ray.map(p => p.join(' ')).join(' L ')} Z`); ctx.fill(p) }
        ctx.fillStyle = a.background; ctx.strokeStyle = g.geometry ? '#0a0a0a' : '#151b22'; ctx.lineWidth = a.stroke; ctx.lineJoin = 'round'
        ctx.setLineDash(a.dash || [])
        const path = new Path2D(a.shape.path)
        ctx.fill(path); if (a.stroke) ctx.stroke(path); ctx.setLineDash([])
        ctx.font = `700 ${a.size}px "${family}"`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        const fill = g.style?.fill
        ctx.fillStyle = Array.isArray(fill) ? `rgb(${fill.slice(0, 3).map((n: number) => Math.round(n * 255)).join(',')})` : g.geometry ? '#0a0a0a' : '#151b22'
        a.lines.forEach((line, i) => ctx.fillText(line, a.x, a.y + (i - (a.lines.length - 1) / 2) * a.size * (g.geometry ? 1.2 : 1.16)))
        return { url: canvas.toDataURL('image/png'), left: a.left, top: a.top, width: a.width, height: a.height }
    })()
    cache.set(key, pending)
    // Bounded cache; a changed source string always creates fresh pixels.
    if (cache.size > 128) cache.delete(cache.keys().next().value!)
    pending.catch(() => { if (cache.get(key) === pending) cache.delete(key) })
    return pending
}
