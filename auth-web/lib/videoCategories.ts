export type VideoFormat = 'longform' | 'shorts'
export type VideoCategory = { name: string; format: VideoFormat }
export const defaultVideoCategories: VideoCategory[] = [
    { name: '중장년 이야기', format: 'longform' },
    { name: '롱폼 웹툰', format: 'longform' },
    { name: '아마존 상품 쇼츠', format: 'shorts' },
    { name: 'X 소재 이야기', format: 'shorts' },
    { name: '여행 상품 쇼츠', format: 'shorts' },
]
export function parseVideoCategory(input: unknown): VideoCategory | null {
    if (!input || typeof input !== 'object' || !('name' in input) || !('format' in input)) return null
    const name = typeof input.name === 'string' ? input.name.trim().normalize('NFC') : ''
    if (!name || name.length > 60 || /[\u0000-\u001f]/.test(name)) return null
    if (input.format !== 'longform' && input.format !== 'shorts') return null
    return { name, format: input.format }
}
