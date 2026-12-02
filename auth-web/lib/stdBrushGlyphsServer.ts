import { DEFAULT_POINT_CAPTION_STYLE, pointCaptionFontUrl, type PointCaptionStyle } from './stdPointCaptionStyle'
import type { EffectText } from './stdEffectText'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { brushOutline, inkOutline, parseBrushFont, pointCaptionOutline } from './stdBrushGlyphs'

let font: Promise<ReturnType<typeof parseBrushFont>> | undefined
export async function loadServerBrushOutline() {
    font ??= readFile(join(process.cwd(),'public','fonts','effect-brush','NanumBrushScript-Regular.ttf'))
        .then(bytes => parseBrushFont(Uint8Array.from(bytes).buffer))
        .catch(error => { font = undefined; throw error })
    const ready = await font
    return (text: string, horizontal?: boolean) => brushOutline(ready,text,horizontal)
}

let inkFont: Promise<ReturnType<typeof parseBrushFont>> | undefined
async function loadInkFont() {
    inkFont ??= readFile(join(process.cwd(),'public','fonts','BlackHanSans-Regular.ttf'))
        .then(bytes => parseBrushFont(Uint8Array.from(bytes).buffer))
        .catch(error => { inkFont = undefined; throw error })
    return inkFont
}

export async function loadServerInkOutline() {
    const ready = await loadInkFont()
    return (text: string) => inkOutline(ready,text)
}

export async function assertPanelCaptionGlyphs(text: string) {
    if (!text) return
    const font=await loadInkFont()
    if(Array.from(text).some(ch=>!font.charToGlyphIndex(ch)))throw Error('패널 자막 글꼴로 표시할 수 없는 문자가 있습니다.')
}

const captionFonts = new Map<string, Promise<ReturnType<typeof parseBrushFont>>>()
export async function loadServerPointCaptionOutline(items: EffectText[] = []) {
    const families = new Set([DEFAULT_POINT_CAPTION_STYLE.fontFamily, ...items.filter(item => item.kind === 'point_caption')
        .map(item => item.captionStyle?.fontFamily || DEFAULT_POINT_CAPTION_STYLE.fontFamily)])
    const loaded = new Map(await Promise.all([...families].map(async family => {
        if (!captionFonts.has(family)) captionFonts.set(family, readFile(join(process.cwd(), 'public', pointCaptionFontUrl(family)))
            .then(bytes => parseBrushFont(Uint8Array.from(bytes).buffer))
            .catch(error => { captionFonts.delete(family); throw error }))
        return [family, await captionFonts.get(family)!] as const
    })))
    return (text: string, aspect: string, size: number, style?: PointCaptionStyle) => {
        const font = loaded.get(style?.fontFamily || DEFAULT_POINT_CAPTION_STYLE.fontFamily)
        if (!font) throw Error('포인트 자막 글꼴을 불러오지 못했습니다.')
        return pointCaptionOutline(font, text, aspect, size, style)
    }
}
