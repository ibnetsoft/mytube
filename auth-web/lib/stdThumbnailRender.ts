import { persistentThumbnailUrl } from './stdThumbnailUrl'

export const THUMBNAIL_CONTRACT = 'editable-background-v1'
export type ThumbnailLayer = { id: string; text: string; fontSize: number; fontFamily: string;
    color: string; strokeColor: string; strokeWidth: number; x: number; y: number }
export type CoverFrame = { fit: 'cover' | 'contain'; focus_x: number; focus_y: number }

/** A flattened final is never an editable background, even on legacy records. */
export function thumbnailEditorBackground(project: any = {}, progress: any = {}): string {
    const design = project.thumbnail_design || progress.thumbnail_design || {}
    const finals = new Set([design.thumbnail_url, project.thumbnail_url, progress.thumbnail_url].filter(Boolean))
    return persistentThumbnailUrl(...[design.editor_bg_url, design.bg_url, project.thumbnail_bg_url, progress.thumbnail_bg_url]
        .filter(url => !finals.has(url)))
}

export function editableThumbnailError(design: any, finalUrl: unknown, completed: unknown): string {
    if (design?.contract !== THUMBNAIL_CONTRACT) return '' // Legacy records remain readable.
    const raw = persistentThumbnailUrl(design.editor_bg_url, design.bg_url)
    if (!completed && design.render_status === 'awaiting_background' && !design.editor_bg_url && !design.bg_url) return ''
    if (!raw || !Array.isArray(design.text_layers)) return '편집 배경과 문구 레이어를 먼저 저장해 주세요.'
    if (completed && (design.render_status !== 'completed' || !persistentThumbnailUrl(finalUrl)
        || finalUrl !== design.thumbnail_url || finalUrl === raw)) {
        return '배경과 문구를 합성한 최종 썸네일을 저장해 주세요.'
    }
    return ''
}

export async function loadThumbnailBackground(url: string, headers?: HeadersInit): Promise<HTMLImageElement> {
    if (!url) throw new Error('글자 없는 썸네일 배경 이미지를 먼저 준비해 주세요.')
    const response = await fetch(url, { headers })
    if (!response.ok) throw new Error(`썸네일 배경을 불러오지 못했습니다. (${response.status})`)
    const blob = await response.blob()
    if (!blob.type.startsWith('image/')) throw new Error('썸네일 배경이 이미지 파일이 아닙니다.')
    const objectUrl = URL.createObjectURL(blob)
    try {
        return await new Promise((resolve, reject) => {
            const image = new Image()
            image.onload = () => resolve(image)
            image.onerror = () => reject(new Error('썸네일 배경 이미지를 읽지 못했습니다.'))
            image.src = objectUrl
        })
    } finally { URL.revokeObjectURL(objectUrl) }
}

export function thumbnailLines(context: Pick<CanvasRenderingContext2D, 'measureText'>, text: string, maxWidth = 456): string[] {
    const lines: string[] = []
    for (const paragraph of text.split('\n')) {
        let line = ''
        for (const char of Array.from(paragraph)) {
            if (line && context.measureText(line + char).width > maxWidth) { lines.push(line); line = '' }
            line += char
        }
        lines.push(line)
    }
    return lines
}

/** Shared by preview and Save: 480-wide editor units -> 1280x720 PNG. */
export async function drawThumbnail(canvas: HTMLCanvasElement, image: HTMLImageElement, layers: ThumbnailLayer[], aspect: '16:9'|'9:16' = '16:9', frame: CoverFrame = {fit:'cover',focus_x:.5,focus_y:.5}) {
    await Promise.all(layers.map(layer => document.fonts.load(`900 ${layer.fontSize}px "${layer.fontFamily}"`, layer.text)))
    await document.fonts.ready
    const portrait = aspect === '9:16'
    canvas.width = portrait ? 1080 : 1280; canvas.height = portrait ? 1920 : 720
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('썸네일 캔버스를 만들지 못했습니다.')
    const scale = (portrait && frame.fit === 'contain' ? Math.min : Math.max)(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight)
    const w = image.naturalWidth * scale, h = image.naturalHeight * scale
    if (portrait) { ctx.fillStyle = '#111827'; ctx.fillRect(0,0,canvas.width,canvas.height) }
    const focus = (v:number) => Math.max(0,Math.min(1,Number.isFinite(v)?v:.5))
    ctx.drawImage(image, (canvas.width - w) * (portrait && w > canvas.width ? focus(frame.focus_x) : .5), (canvas.height - h) * (portrait && h > canvas.height ? focus(frame.focus_y) : .5), w, h)
    ctx.save(); ctx.scale(canvas.width / 480, canvas.width / 480)
    for (const layer of layers) {
        let size = Math.max(6, Number(layer.fontSize) || 28)
        ctx.font = `900 ${size}px "${layer.fontFamily || 'sans-serif'}"`
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'
        ctx.fillStyle = layer.color || '#fff'; ctx.strokeStyle = layer.strokeColor || '#000'
        ctx.lineWidth = Math.max(0, Number(layer.strokeWidth) || 0) * 2
        let lines = thumbnailLines(ctx, layer.text, portrait ? 408 : 456)
        while (portrait && lines.length > 4 && size > 6) {
            size -= 1
            ctx.font = `900 ${size}px "${layer.fontFamily || 'sans-serif'}"`
            lines = thumbnailLines(ctx, layer.text, 408)
        }
        const rawX = (Number.isFinite(layer.x) ? layer.x : 50) * 4.8
        const halfWidth = Math.max(...lines.map(line => ctx.measureText(line).width)) / 2 + ctx.lineWidth / 2
        const x = portrait ? Math.max(halfWidth, Math.min(480-halfWidth, rawX)) : rawX
        const rawY = (Number.isFinite(layer.y) ? layer.y : 50) * (portrait ? 480 * 16 / 900 : 2.7)
        const margin = size * (.6 + (lines.length-1) * .575)
        const y = portrait ? Math.max(margin, Math.min(480*16/9-margin, rawY)) : rawY
        lines.forEach((line, i) => {
            const lineY = y + (i - (lines.length - 1) / 2) * size * 1.15
            if (ctx.lineWidth > 0) ctx.strokeText(line, x, lineY)
            ctx.fillText(line, x, lineY)
        })
    }
    ctx.restore()
}

export async function renderThumbnailFile(url: string, layers: ThumbnailLayer[], headers?: HeadersInit, aspect: '16:9'|'9:16' = '16:9', frame?: CoverFrame): Promise<File> {
    const image = await loadThumbnailBackground(url, headers)
    const canvas = document.createElement('canvas')
    await drawThumbnail(canvas, image, layers, aspect, frame)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('최종 썸네일 PNG 생성에 실패했습니다.')
    return new File([blob], `std_thumbnail_${Date.now()}.png`, { type: 'image/png' })
}
