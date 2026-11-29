import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { brushOutline, parseBrushFont } from './stdBrushGlyphs'

let font: Promise<ReturnType<typeof parseBrushFont>> | undefined
export async function loadServerBrushOutline() {
    font ??= readFile(join(process.cwd(),'public','fonts','effect-brush','NanumBrushScript-Regular.ttf'))
        .then(bytes => parseBrushFont(Uint8Array.from(bytes).buffer))
        .catch(error => { font = undefined; throw error })
    const ready = await font
    return (text: string, horizontal?: boolean) => brushOutline(ready,text,horizontal)
}
