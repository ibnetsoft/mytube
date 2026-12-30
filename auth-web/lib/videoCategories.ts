import presets from './videoCatalogDefaults.json'
import looks from './shoppingVideoLooks.json'

export type VideoFormat = 'longform' | 'shorts'
export type CategoryField = { label: string; required: boolean; options: string[] }
export type CategoryForm = { styles: string[]; lengths: number[]; fields: CategoryField[] }
export type VideoCategory = { name: string; format: VideoFormat; image?: string; dailyEnabled?: boolean; form?: CategoryForm; revision?: string }
export type CategorySelection = { name: string; format: VideoFormat; revision?: string; style: string; length: number; answers: string[] }
// Previous releases stored edits and in-flight selections under these names.
const previousNames: Record<string,string> = {
    'longform:한국 중장년 반전극':'중장년 이야기', 'longform:무협 웹툰':'롱폼 웹툰',
    'shorts:미국 아마존 상품 쇼츠':'아마존 상품 쇼츠', 'shorts:X 사연 반전 웹툰':'X 소재 이야기',
    'shorts:여행상품 쇼츠':'여행 상품 쇼츠',
}
export function storageName(c:VideoCategory) { return previousNames[c.format+':'+c.name] ?? c.name }
export function categoryPreset(c:VideoCategory) { return presets.find(p=>p.format===c.format && (p.name===c.name || previousNames[p.format+':'+p.name]===c.name)) }
export function categoryArt(c:VideoCategory) {
    if(c.image) return '/api/std/video-category-images/'+c.image
    const preset=categoryPreset(c)
    return preset ? '/img/video-catalog/'+preset.asset+'.webp' : undefined
}
export const defaultVideoCategories: VideoCategory[] = presets.map(p=>({name:p.name,format:p.format as VideoFormat,form:p.form}))
export function workflow(c: VideoCategory) {
    const id=categoryPreset(c)?.asset
    if (id==='screen-review') return 'review'
    if (id==='defense') return 'news'
    if (id==='amazon') return 'shopping'
    if (id==='travel') return c.format==='longform'?'travel_longform':'travel'
    return 'topic'
}
export function styleLabels(c: VideoCategory): Record<string,string> {
    if (workflow(c)==='review') return { mixed:'스틸과 클립 교차 편집', stills:'스틸 중심', trailers:'클립 중심' }
    if (workflow(c)==='news') return { media_first:'보도 사진·자료영상', graphics:'정보 그래픽' }
    if (workflow(c) !== 'topic') return Object.fromEntries(Object.entries(looks).map(([k,v]) => [k,v.label]))
    return { realistic:'실사', cinematic:'시네마틱', korean_webtoon:'한국 웹툰', wuxia_webtoon:'무협 웹툰', anime:'애니메이션', minimal:'미니멀', '3d':'3D' }
}
export function starterForm(c: VideoCategory): CategoryForm {
    const preset=categoryPreset(c)
    if (preset) return preset.form
    return { styles:[Object.keys(styleLabels(c))[0]], lengths:c.format === 'longform' ? [10,15,20] : [30,15,45], fields:[] }
}
const shortText = (s: unknown, max: number): s is string => typeof s === 'string' && !!s.trim() && s.length <= max && !/[\u0000-\u001f]/.test(s)
export function parseVideoCategory(raw: unknown): VideoCategory | null {
    if (!raw || typeof raw !== 'object') return null
    const v = raw as Record<string, any>
    if (!shortText(v.name,60) || !['longform','shorts'].includes(v.format)) return null
    const c: VideoCategory = {name:v.name.trim().normalize('NFC'),format:v.format}
    c.name=categoryPreset(c)?.name ?? c.name
    if (v.image) {
        if (typeof v.image !== 'string' || !/^[a-f0-9]{64}$/.test(v.image)) return null
        c.image = v.image
    }
    if (v.form === undefined) return c
    const f = v.form
    if (!f || !Array.isArray(f.styles) || !f.styles.length || f.styles.length > 12 || !f.styles.every((s:unknown)=>typeof s==='string' && Object.hasOwn(styleLabels(c),s))) return null
    if (!Array.isArray(f.lengths) || !f.lengths.length || f.lengths.length>20 || !f.lengths.every((n:number)=>Number.isInteger(n) && (c.format==='longform'? n>=(workflow(c)==='news'?2:1) && n<=60 : n>=10 && n<=180) && (workflow(c)!=='travel'||[15,30,45].includes(n)))) return null
    if (!Array.isArray(f.fields) || f.fields.length>10) return null
    const fields: CategoryField[] = []
    for (const item of f.fields) {
        if (!item || !shortText(item.label,50) || typeof item.required!=='boolean' || !Array.isArray(item.options) || item.options.length>20 || !item.options.every((x:unknown)=>shortText(x,80))) return null
        const label=item.label.trim()
        if (fields.some(field=>field.label===label)) return null
        fields.push({label,required:item.required,options:Array.from(new Set<string>(item.options.map((x:string)=>x.trim())))})
    }
    c.form={styles:Array.from(new Set<string>(f.styles)),lengths:Array.from(new Set<number>(f.lengths)),fields}
    return c
}
export function selectionNotes(c:VideoCategory,s:CategorySelection) {
    const f=c.form
    if (!f || c.revision!==s.revision || !f.styles.includes(s.style) || !f.lengths.includes(s.length) || !Array.isArray(s.answers) || s.answers.length!==f.fields.length) throw Error('카테고리 설정이 변경되었습니다. 페이지를 새로 고쳐 주세요.')
    return f.fields.map((field,i)=>{
        const value=s.answers[i]
        if (typeof value!=='string' || value.length>300 || (!value.trim() && field.required) || (value.trim() && field.options.length && !field.options.includes(value))) throw Error(field.label+' 항목을 확인하세요.')
        return value.trim() ? field.label+' · '+value.trim() : ''
    }).filter(Boolean).join('\n')
}
