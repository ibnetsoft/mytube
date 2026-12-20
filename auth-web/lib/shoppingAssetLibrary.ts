import library from './shoppingAssetLibrary.v1.json'

export const SHOPPING_ASSET_LIBRARY = library
export const ASSET_LABELS = {
    gender: { any: '전체', female: '여성', male: '남성' },
    age_band: { any: '전체', '20s': '20대', '30_40s': '30~40대', '50_60s': '50~60대' },
    body_type: { any: '전체', slender: '슬림', regular: '보통', fuller: '볼륨', athletic: '탄탄' },
    style: { any: '전체', casual: '캐주얼', office: '오피스', sporty: '스포츠', classic: '클래식', minimal: '미니멀' },
}
export type ApparelKind = 'tops' | 'outerwear'
export type ModelGender = 'female' | 'male'
export function inferApparelGender(product: { name: string; evidence: { field: string; value: string }[] }): ModelGender | null {
    const text=[product.name,...product.evidence.filter(e=>e.field==='category').map(e=>e.value)].join(' ').normalize('NFKC').toLowerCase()
    if(/남녀공용|젠더리스|\bunisex\b|\bgenderless\b/.test(text))return null
    const female=/(여성|여자|여성용|\bwomen(?:'s)?\b|\bfemale\b|\bladies\b)/.test(text)
    const male=/(남성|남자|남성용|\bmen(?:'s)?\b|\bmale\b)/.test(text)
    return female===male ? null : female ? 'female' : 'male'
}
export type ShoppingAssetSelection = {
    version: 1; mode: 'auto' | 'none' | ApparelKind; model_id: string; template_id: string; background_id: string;
    preferences: { gender: string; age_band: string; body_type: string; style: string };
}
export const defaultAssetSelection = (): ShoppingAssetSelection => ({ version: 1, mode: 'auto', model_id: 'auto', template_id: 'auto', background_id: 'auto', preferences: { gender: 'any', age_band: 'any', body_type: 'any', style: 'any' } })
export function normalizeShoppingAssets(raw: unknown): ShoppingAssetSelection | undefined {
    if (raw == null) return undefined // Preserve submissions made before the library existed.
    const value = raw as ShoppingAssetSelection
    const fail = () => { throw new Error('쇼핑 모델·착장 템플릿 선택을 확인하세요.') }
    if (!value || typeof value !== 'object' || value.version !== 1 || !['auto','none','tops','outerwear'].includes(value.mode)) return fail()
    for (const [key, rows] of [['model_id', library.models], ['template_id', library.templates], ['background_id', library.backgrounds]] as const) {
        if (typeof value[key] !== 'string' || (value[key] !== 'auto' && !rows.some(row => row.id === value[key] && row.status === 'ready'))) return fail()
    }
    const p = value.preferences
    if (!p || typeof p !== 'object' || Object.entries(ASSET_LABELS).some(([key, labels]) => typeof p[key as keyof typeof p] !== 'string' || !Object.hasOwn(labels, p[key as keyof typeof p]))) return fail()
    const template = library.templates.find(t => t.id === value.template_id)
    if (template && ['tops','outerwear'].includes(value.mode) && template.garment_kind !== value.mode) return fail()
    return { version: 1, mode: value.mode, model_id: value.model_id, template_id: value.template_id, background_id: value.background_id,
        preferences: { gender: p.gender, age_band: p.age_band, body_type: p.body_type, style: p.style } }
}
function hasWord(text: string, word: string) {
    const normalized=text.normalize('NFKC').toLowerCase()
    return /^[a-z0-9 ]+$/.test(word) ? new RegExp(`\\b${word}\\b`).test(normalized) : normalized.includes(word)
}
export function inferApparelKind(product: { name: string; evidence: { field: string; value: string }[] }): ApparelKind | null {
    // Prefer the product's own name/category over descriptive mentions of a matching outfit.
    const primary=[product.name,...product.evidence.filter(e=>e.field==='category').map(e=>e.value)].join(' ')
    const secondary=product.evidence.filter(e=>['description','provided_detail'].includes(e.field)).map(e=>e.value).join(' ')
    for(const text of [primary,secondary]) {
        const matches=Object.entries(library.garment_keywords).filter(([,words])=>words.some(w=>hasWord(text,w))).map(([kind])=>kind)
        if(matches.length===1)return matches[0] as ApparelKind
        if(matches.length>1)return null
    }
    return null
}
export function matchingShoppingModels(preferences: ShoppingAssetSelection['preferences']) {
    return library.models.filter(model=>model.status==='ready' && ['gender','age_band','body_type'].every(k=>preferences[k as keyof typeof preferences]==='any'||model[k as 'gender'|'age_band'|'body_type']===preferences[k as keyof typeof preferences]) && (preferences.style==='any'||model.styles.includes(preferences.style)))
}
export function resolveShoppingAssets(raw: unknown, inferred: ApparelKind | null, seed = '', inferredGender: ModelGender | null = null) {
    const selection=normalizeShoppingAssets(raw)
    if(!selection || selection.mode==='none')return null
    const templateChoice=library.templates.find(t=>t.id===selection.template_id)
    const kind=selection.mode==='auto' ? (templateChoice?.garment_kind || inferred) : selection.mode
    if(!kind)return null
    const template=templateChoice || library.templates.find(t=>t.garment_kind===kind && t.status==='ready')!
    if(template.garment_kind!==kind)throw new Error('선택한 의류 유형과 착장 템플릿이 다릅니다.')
    const effectivePreferences={...selection.preferences,gender:selection.preferences.gender==='any'&&inferredGender ? inferredGender : selection.preferences.gender}
    const models=matchingShoppingModels(effectivePreferences)
    let index=0;for(const c of seed)index=(index*31+c.codePointAt(0)!)%2147483647
    const model=selection.model_id==='auto' ? models[index%Math.max(1,models.length)] : library.models.find(m=>m.id===selection.model_id)
    if(!model)throw new Error('조건에 맞는 모델이 없습니다. 필터를 바꾸거나 모델을 직접 선택하세요.')
    const background=selection.background_id==='auto' ? library.backgrounds[0] : library.backgrounds.find(b=>b.id===selection.background_id)!
    return { contract:'shopping_asset_plan/v1', selection, garment_kind:kind as ApparelKind, model, template, background,
        status:'references_prepared_product_images_need_review', effective_preferences:effectivePreferences, source_requirements:template.required_product_views,
        safeguards:library.safeguards, library_version:library.version }
}
export type ShoppingAssetPlan = ReturnType<typeof resolveShoppingAssets>
export function shoppingAssetsForProject(project: any): NonNullable<ShoppingAssetPlan> | null {
    const payload=project?.project_payload||project||{}
    const plan=(payload.structure||project?.pregenerated_structure||{}).shopping_asset_plan
    return plan?.contract==='shopping_asset_plan/v1' ? plan : null
}
