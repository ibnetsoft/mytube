import { parse } from 'opentype.js'
import type { EffectBrushPaths } from './stdEffectText'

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

export function parseBrushFont(buffer: ArrayBuffer) {
    return parse(buffer)
}
