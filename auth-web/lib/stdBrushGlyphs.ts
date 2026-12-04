import type { PointCaptionStyle } from './stdPointCaptionStyle'
import { parse } from 'opentype.js'
import type { EffectBrushPaths } from './stdEffectText'
import { normalizePointCaption, pointCaptionFrame, type PointCaptionLayout, type PointCaptionLine } from './stdPointCaption'

type Point = [number, number]
type Font = ReturnType<typeof parse>
type Outline = ReturnType<Font['getPath']>
export const BRUSH_FONT_URL = '/fonts/effect-brush/NanumBrushScript-Regular.ttf'
export const INK_FONT_URL = '/fonts/BlackHanSans-Regular.ttf'

function outlinePolygons(path: Outline): Point[][] {
    const result: Point[][] = []
    let current: Point[] = []
    const finish = () => { if (current.length > 2) result.push(current); current = [] }
    for (const c of path.commands) {
        if (c.type === 'M') { finish(); current.push([c.x,c.y]) }
        else if (c.type === 'L') { current.push([c.x,c.y]) }
        else if (c.type === 'Q' || c.type === 'C') {
            const from = current[current.length-1]
            const span = Math.hypot(c.x-from[0],c.y-from[1])
                + Math.hypot(c.x1-from[0],c.y1-from[1])
            const pieces = Math.min(7,Math.max(2,Math.ceil(span / 70)))
            for (let i=1;i<=pieces;i++) {
                const t=i/pieces,u=1-t
                current.push(c.type === 'Q'
                    ? [u*u*from[0]+2*u*t*c.x1+t*t*c.x,u*u*from[1]+2*u*t*c.y1+t*t*c.y]
                    : [u*u*u*from[0]+3*u*u*t*c.x1+3*u*t*t*c.x2+t*t*t*c.x,
                        u*u*u*from[1]+3*u*u*t*c.y1+3*u*t*t*c.y2+t*t*t*c.y])
            }
        } else if (c.type === 'Z') finish()
    }
    finish()
    return result
}

function fit(path: Outline, width: number, height: number, x: number, y: number): Point[][] {
    const bounds = path.getBoundingBox()
    const centerX=(bounds.x1+bounds.x2)/2, centerY=(bounds.y1+bounds.y2)/2
    const scale = Math.min(width/Math.max(1,bounds.x2-bounds.x1),height/Math.max(1,bounds.y2-bounds.y1))
    // Slant each glyph with its contour, retaining holes in the drawn strokes.
    return outlinePolygons(path).map(contour => contour.map(([px,py]) => [
        Math.round((x+(px-centerX-.11*(py-centerY))*scale)*100)/100,
        Math.round((y+(py-centerY)*scale)*100)/100,
    ]))
}

export function brushOutline(font: Font, value: string, horizontal = false): EffectBrushPaths {
    const text=value.trim().normalize('NFC')
    const letters=Array.from(text)
    if (letters.some(letter => !font.charToGlyphIndex(letter))) throw Error('붓글씨로 표시할 수 없는 문자가 있습니다.')
    if (horizontal || !/^[가-힣]{2,4}$/.test(text)) return fit(font.getPath(text,0,0,1000),390,360,0,0)
    // Short sound words read like stacked brush lettering in a webtoon panel.
    const spacing=letters.length === 2 ? 195 : 400/(letters.length-1)
    const size=letters.length === 2 ? 285 : letters.length === 3 ? 222 : 198
    return letters.flatMap((letter,i) => {
        const offset=i-(letters.length-1)/2
        return fit(font.getPath(letter,0,0,1000),size,size,offset*(letters.length===2?135:72),offset*spacing)
    })
}

/** Match the native ink layer's Black Han Sans sizing and center anchor. */
export function inkOutline(font: Font, value: string): EffectBrushPaths {
    const text=value.trim().normalize('NFC')
    if (Array.from(text).some(letter=>!font.charToGlyphIndex(letter))) throw Error('먹 글자 글꼴로 표시할 수 없는 문자가 있습니다.')
    const path=font.getPath(text,0,0,Math.min(235,560/Math.max(2,text.length)))
    const box=path.getBoundingBox(), cx=(box.x1+box.x2)/2,cy=(box.y1+box.y2)/2
    return outlinePolygons(path).map(contour=>contour.map(([x,y])=>[
        Math.round((x-cx)*100)/100,Math.round((y-cy)*100)/100,
    ]))
}

/** Keep the font's horizontal advances, shared baseline and counters for each line. */
export function pointCaptionOutline(font: Font, value: string, aspect = '16:9', size = .082, style?: PointCaptionStyle): PointCaptionLayout {
    const text = normalizePointCaption(value), frame = pointCaptionFrame(aspect)
    if (Array.from(text).some(c => c !== '\n' && !font.charToGlyphIndex(c))) throw Error('포인트 자막 글꼴이 지원하지 않는 문자가 있습니다.')
    const em = Math.min(frame.width, frame.height) * size
    // Reserve space for the widest selectable stroke and the pop overshoot.
    const maxWidth = frame.width * .90 / 1.07 - 40
    let rows = text.split('\n')
    if (rows.length === 1 && (font.getAdvanceWidth(text, em) > maxWidth || (style && Array.from(text).length > style.maxChars))) {
        const letters = Array.from(text)
        const candidates = letters.slice(1).map((_, i) => {
            const left = letters.slice(0, i + 1).join('').trimEnd(), right = letters.slice(i + 1).join('').trimStart()
            const width = Math.max(font.getAdvanceWidth(left, em), font.getAdvanceWidth(right, em))
            return { rows: [left, right], width, word: /\s/.test(letters[i]) || /\s/.test(letters[i+1]) }
        }).filter(c => c.rows.every(Boolean))
        // Prefer whole words while both lines fit; a long unbroken word can wrap between glyphs.
        const words = candidates.filter(c => c.word && c.width <= maxWidth)
        const best = (words.length ? words : candidates).sort((a,b) => a.width - b.width)[0]
        if (best) rows = best.rows
    }
    const shapes = rows.map((row, i) => font.getPath(row, 0, i * em * (style ? 1 + style.lineSpacing : 1.24), em))
    const boxes = shapes.map(path => path.getBoundingBox())
    const top = Math.min(...boxes.map(b=>b.y1)), bottom = Math.max(...boxes.map(b=>b.y2))
    const slant = style?.italic ? Math.tan(12 * Math.PI / 180) : 0
    const width = Math.max(...boxes.map(b=>b.x2-b.x1 + slant * (b.y2-b.y1)))
    const fit = Math.min(1, maxWidth / Math.max(1, width))
    const paths: EffectBrushPaths = [], lines: PointCaptionLine[] = []
    const rounded = (v: number) => Math.round(v * 100) / 100
    shapes.forEach((path, i) => {
        const box = boxes[i], cx = (box.x1 + box.x2) / 2, cy = (top + bottom) / 2
        const x = (n: number) => rounded((n - cx) * fit), y = (n: number) => rounded((n - cy) * fit)
        const contours = outlinePolygons(path)
        if (!contours.length) throw Error('화면에 표시할 수 있는 포인트 자막 문구를 입력해 주세요.')
        const linePaths = contours.map(contour => contour.map(([px, py]): Point =>
            [x(px - slant * (py - (box.y1 + box.y2) / 2)), y(py)]))
        paths.push(...linePaths)
        const points = slant ? linePaths.flat() : []
        lines.push({ text: rows[i], bounds: slant
            ? [Math.min(...points.map(p=>p[0])), y(box.y1), Math.max(...points.map(p=>p[0])), y(box.y2)]
            : [x(box.x1), y(box.y1), x(box.x2), y(box.y2)] })
    })
    return { ...frame, paths, lines }
}

export function parseBrushFont(buffer: ArrayBuffer) {
    return parse(buffer)
}
