import catalog from './shoppingShortsCatalog.json'
import { shoppingHookCandidates, shoppingHookComposition } from './shoppingHooks'
import {shoppingUgcDirection} from './shoppingUgc'
import { inferApparelGender, inferApparelKind, SHOPPING_ASSET_LIBRARY, shoppingAssetsForProject } from './shoppingAssetLibrary'

export const SHOPPING_CATALOG = catalog
export type ShoppingSelection = { version: 1; format: string; visual_style: string }
export type ProductEvidence = { id: string; field: string; value: string; source: string }
export type ShoppingProduct = { name: string; evidence: ProductEvidence[]; images: unknown[]; unknown_fields?: string[]; selected_options?: Record<string,string|null>; shared_detail_images?: string[] }
const formats: Record<string, { label: string; structure: string; beats: string[] }> = catalog.formats
const visuals: Record<string, { label: string; direction: string }> = catalog.visual_styles
export function shoppingSelection(raw: unknown): ShoppingSelection {
    if (raw == null) return { version: 1, format: 'auto', visual_style: 'auto' }
    const value = raw as ShoppingSelection
    if (typeof value !== 'object' || value.version !== 1 ||
        typeof value.format !== 'string' || (value.format !== 'auto' && !Object.hasOwn(formats, value.format)) ||
        typeof value.visual_style !== 'string' || (value.visual_style !== 'auto' && !Object.hasOwn(visuals, value.visual_style))) throw new Error('쇼핑 영상 구성·화면 스타일을 확인하세요.')
    return { version: 1, format: value.format, visual_style: value.visual_style }
}
function contains(text: string, word: string) {
    const value = text.normalize('NFKC').toLowerCase()
    return /^[a-z0-9 ]+$/.test(word) ? new RegExp(`\\b${word}\\b`, 'i').test(value) : value.includes(word)
}
export function recommendShopping(product: ShoppingProduct, raw?: unknown) {
    const selection = shoppingSelection(raw)
    const ranked = catalog.categories.map(category => {
        const keywords=category.id==='fashion' ? [...category.keywords,...Object.values(SHOPPING_ASSET_LIBRARY.garment_keywords).flat()] : category.keywords
        const matches = product.evidence.filter(f => ['name', 'category', 'description', 'specification', 'provided_detail'].includes(f.field) && keywords.some(w => contains(f.value, w)))
        const score = matches.reduce((sum, f) => sum + (['name', 'category'].includes(f.field) ? 4 : 1), 0)
        return { ...category, score, evidence_ids: matches.map(f => f.id) }
    }).sort((a, b) => b.score - a.score)
    const best = ranked[0], identified = best.score > 0 && best.score > ranked[1].score
    const hasDetails = product.evidence.some(f => ['description', 'specification', 'material', 'size', 'model', 'provided_detail'].includes(f.field))
    const category = identified ? { id: best.id, label: best.label, confidence: best.score >= 4 && hasDetails ? 'supported' : 'tentative', evidence_ids: best.evidence_ids }
        : { id: 'general', label: '분류 확인 필요', confidence: 'uncertain', evidence_ids: [] as string[] }
    const recommendedFormat = identified && hasDetails ? best.format : 'purchase_check'
    const recommendedVisual = identified && hasDetails && product.images.length ? best.visual_style : 'detail_graphic'
    const format = selection.format === 'auto' ? recommendedFormat : selection.format
    const visual = selection.visual_style === 'auto' ? recommendedVisual : selection.visual_style
    const missing = [...(product.unknown_fields || [])]
    if (!hasDetails) missing.push('product_details')
    if (['demonstration', 'before_after'].includes(format) || ['hands_demo', 'lifestyle'].includes(visual)) missing.push('reviewed_usage_material')
    if (format === 'before_after') missing.push('same_condition_before_after_evidence')
    return {
        contract: 'shopping_shorts_plan/v1', product_name: product.name, category, apparel_kind: category.id==='fashion' ? inferApparelKind(product) : null, apparel_model_gender: category.id==='fashion' ? inferApparelGender(product) : null,
        selected_options:product.selected_options||null,
        recommended: { format: recommendedFormat, visual_style: recommendedVisual }, selection,
        hook: shoppingHookCandidates(product, category.id),
        format, format_label: formats[format].label, visual_style: visual, visual_label: visuals[visual].label,
        structure: formats[format].structure, beats: formats[format].beats, visual_direction: visuals[visual].direction,
        reasons: [identified ? best.reason : '상품 유형을 특정할 근거가 부족해 구매 전 확인할 정보를 중심으로 추천합니다.',
            ...(!hasDetails ? ['상세 정보가 부족해 효능·성능·사용 결과를 추정하지 않는 구성을 추천합니다.'] : []),
            ...(!product.images.length ? ['상품 이미지 자료가 없어 설명 그래픽 중심으로 추천합니다.'] : [])],
        available_material: { image_candidates: product.images.length, pixel_reviewed: false, verified_usage_footage: false },
        missing_material: [...new Set(missing)], guardrails: catalog.guardrails,
        ...(format==='ugc_review'?{ugc:shoppingUgcDirection(format,category.id)}:{}),
    }
}
export type ShoppingPlan = ReturnType<typeof recommendShopping>

export function shoppingCompositionForProject(project: any): string {
    const payload = project?.project_payload || project || {}
    const plan = (payload.structure || project?.pregenerated_structure || {}).shopping_video_plan
    if (plan?.contract !== 'shopping_shorts_plan/v1' || !Object.hasOwn(visuals, plan.visual_style)) return ''
    const assets=shoppingAssetsForProject(project)
    const wearing=assets ? `\n[Selected shopping references] Model ${assets.model.name}: ${assets.model.reference.path} SHA256 ${assets.model.reference.sha256}; background ${assets.background.reference.path} SHA256 ${assets.background.reference.sha256}. Attach the actual reviewed model reference and actual reviewed product photos before generating a wearing image. Keep this face/body, replace only wardrobe with the exact product option. Template: ${assets.template.label}. The reference gray T-shirt and template preview garments are NOT the sales product. Missing garment details must remain unknown; do not generate an unreviewed product try-on as a fallback.` : ''
    return `[Shopping product composition]\n${visuals[plan.visual_style].direction} Use the product as the focal subject. Preserve confirmed image art style and product identity. Product-page facts are seller claims, not verified tests. Never fabricate performance, endorsements or before/after results. A generated illustration is not real usage evidence.${wearing}${shoppingHookComposition(plan.hook)}`
}
