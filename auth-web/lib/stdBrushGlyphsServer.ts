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

export async function loadServerPointCaptionOutline() {
    const ready = await loadInkFont()
    return (text: string, aspect: string, size: number) => pointCaptionOutline(ready, text, aspect, size)
}
