import catalog from '@/public/fonts/catalog.json'

export type PointCaptionStyle = {
    fontFamily: string; fontWeight: 400 | 700; italic?: boolean; lineSpacing: number; maxChars: number
    background: boolean; backgroundColor: string; backgroundOpacity: number; backgroundPadding: number
}
export const DEFAULT_POINT_CAPTION_STYLE: PointCaptionStyle = {
    fontFamily: 'Black Han Sans', fontWeight: 400, lineSpacing: .24, maxChars: 40,
    background: false, backgroundColor: '#000000', backgroundOpacity: .5, backgroundPadding: 0,
}
export const pointCaptionFontUrl = (family: string) => {
    const file = Object.prototype.hasOwnProperty.call(catalog, family) ? (catalog as Record<string, string>)[family] : undefined
    if (!file) throw Error('포인트 자막에서 사용할 수 없는 글꼴입니다.')
    return '/fonts/' + file
}
export function parsePointCaptionStyle(value: any): PointCaptionStyle {
    if (!value || typeof value !== 'object') throw Error('포인트 자막 스타일을 확인해 주세요.')
    pointCaptionFontUrl(value.fontFamily)
    const range = (n: any, min: number, max: number) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max
    if ((value.italic !== undefined && typeof value.italic !== 'boolean')
        || ![400, 700].includes(value.fontWeight) || !range(value.lineSpacing, -.5, 1.5)
        || !Number.isInteger(value.maxChars) || !range(value.maxChars, 20, 40)
        || typeof value.background !== 'boolean' || !/^#[a-f\d]{6}$/i.test(value.backgroundColor)
        || !range(value.backgroundOpacity, 0, 1) || !range(value.backgroundPadding, -200, 200)) {
        throw Error('포인트 자막 스타일을 확인해 주세요.')
    }
    return { ...Object.fromEntries(Object.keys(DEFAULT_POINT_CAPTION_STYLE).map(key => [key, value[key]])),
        ...(value.italic !== undefined ? { italic: value.italic } : {}) } as PointCaptionStyle
}
const clamp = (value: unknown, min: number, max: number) => Math.min(max, Math.max(min, Number(value) || 0))
type Caption = { color: string; size: number; y: number; outline?: { enabled: boolean; color: string; width: number }; captionStyle?: PointCaptionStyle }
export function pointCaptionToolbarValues(item: Caption) {
    const style = item.captionStyle || DEFAULT_POINT_CAPTION_STYLE
    const outline = item.outline || { enabled: true, color: '#141722', width: 5 }
    return { subFontFamily: style.fontFamily, subFontWeight: String(style.fontWeight), subFontSize: String(Number((item.size * 100).toFixed(2))),
        subTextColor: item.color, subStrokeColor: outline.color, subStrokeWidth: String(outline.enabled ? outline.width : 0),
        subLineSpacing: String(style.lineSpacing), subMaxChars: String(style.maxChars), subPosY: Number(((1 - item.y) * 100).toFixed(1)),
        subBgStrip: style.background, subBgColor: style.backgroundColor, subBgOpacity: String(style.backgroundOpacity), subBgVOffset: String(style.backgroundPadding) }
}
export function pointCaptionToolbarPatch(item: Caption, values: Record<string, any>) {
    const v = { ...pointCaptionToolbarValues(item), ...values }
    const family = Object.prototype.hasOwnProperty.call(catalog, v.subFontFamily) ? v.subFontFamily : 'GmarketSansBold'
    const width = clamp(v.subStrokeWidth, 0, 40)
    return { color: v.subTextColor, size: Number((clamp(v.subFontSize, 1, 20) / 100).toFixed(4)), y: 1 - clamp(v.subPosY, 0, 100) / 100,
        outline: { enabled: width > 0, color: v.subStrokeColor, width: Math.max(1, width) },
        ...('subTextColor' in values ? { fillMode: 'solid' as const, gradient: undefined } : {}),
        captionStyle: parsePointCaptionStyle({ ...(item.captionStyle?.italic !== undefined ? { italic: item.captionStyle.italic } : {}),
            fontFamily: family, fontWeight: Number(v.subFontWeight), lineSpacing: clamp(v.subLineSpacing, -.5, 1.5),
            maxChars: Math.round(clamp(v.subMaxChars, 20, 40)), background: Boolean(v.subBgStrip), backgroundColor: v.subBgColor,
            backgroundOpacity: clamp(v.subBgOpacity, 0, 1), backgroundPadding: clamp(v.subBgVOffset, -200, 200) }) }
}
