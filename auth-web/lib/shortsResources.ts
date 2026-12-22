import catalog from './shortsResourceCatalog.json'

export const SHORTS_RESOURCE_CATEGORIES = catalog.categories
export const SHORTS_RESOURCE_SOURCE = catalog.source_url
export type ShortsResourceSelection = { version: 1; category_id: string; source_sha256: string }

export function shortsResourceSelection(value: unknown): ShortsResourceSelection | undefined {
    if (value == null || value === '') return undefined
    if (typeof value !== 'object' || Array.isArray(value)) throw new Error('쇼츠 생성 카테고리를 확인하세요.')
    const raw = value as Record<string, unknown>
    const category = catalog.categories.find(item => item.id === raw.category_id)
    if (raw.version !== 1 || !category) throw new Error('쇼츠 생성 카테고리를 확인하세요.')
    if (raw.source_sha256 != null && raw.source_sha256 !== category.source_sha256) throw new Error('쇼츠 리소스가 변경되었습니다. 카테고리를 다시 선택하세요.')
    return { version: 1, category_id: category.id, source_sha256: category.source_sha256 }
}

export function shortsResourceCategory(value: ShortsResourceSelection) {
    return catalog.categories.find(item => item.id === value.category_id)!
}
