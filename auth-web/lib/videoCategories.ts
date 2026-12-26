import looks from './shoppingVideoLooks.json'

export type VideoFormat = 'longform' | 'shorts'
export type CategoryField = { label: string; required: boolean; options: string[] }
export type CategoryForm = { styles: string[]; lengths: number[]; fields: CategoryField[] }
export type VideoCategory = { name: string; format: VideoFormat; image?: string; form?: CategoryForm; revision?: string }
export type CategorySelection = { name: string; format: VideoFormat; revision?: string; style: string; length: number; answers: string[] }
export const defaultVideoCategories: VideoCategory[] = [
    { name: '중장년 이야기', format: 'longform' }, { name: '롱폼 웹툰', format: 'longform' },
    { name: '아마존 상품 쇼츠', format: 'shorts' }, { name: 'X 소재 이야기', format: 'shorts' }, { name: '여행 상품 쇼츠', format: 'shorts' },
]
export function workflow(c: VideoCategory) {
    if (c.format === 'shorts' && c.name === '아마존 상품 쇼츠') return 'shopping'
    if (c.format === 'shorts' && c.name === '여행 상품 쇼츠') return 'travel'
    return 'topic'
}
export function styleLabels(c: VideoCategory): Record<string,string> {
    if (workflow(c) !== 'topic') return Object.fromEntries(Object.entries(looks).map(([k,v]) => [k,v.label]))
    return { realistic:'실사', cinematic:'시네마틱', korean_webtoon:'한국 웹툰', wuxia_webtoon:'무협 웹툰', anime:'애니메이션', minimal:'미니멀', '3d':'3D' }
}
export function starterForm(c: VideoCategory): CategoryForm {
    const style = workflow(c) === 'travel' ? 'natural_lifestyle' : c.name === '롱폼 웹툰' ? 'wuxia_webtoon' : Object.keys(styleLabels(c))[0]
    return { styles:[style], lengths:c.format === 'longform' ? [10,15,20] : [30,15,45], fields:[] }
}
const shortText = (s: unknown, max: number): s is string => typeof s === 'string' && !!s.trim() && s.length <= max && !/[\u0000-\u001f]/.test(s)
export function parseVideoCategory(raw: unknown): VideoCategory | null {
    if (!raw || typeof raw !== 'object') return null
    const v = raw as Record<string, any>
    if (!shortText(v.name,60) || !['longform','shorts'].includes(v.format)) return null
    const c: VideoCategory = {name:v.name.trim().normalize('NFC'),format:v.format}
    if (v.image) {
        if (typeof v.image !== 'string' || !/^[a-f0-9]{64}$/.test(v.image)) return null
        c.image = v.image
    }
    if (v.form === undefined) return c
    const f = v.form
    if (!f || !Array.isArray(f.styles) || !f.styles.length || f.styles.length > 12 || !f.styles.every((s:unknown)=>typeof s==='string' && Object.hasOwn(styleLabels(c),s))) return null
    if (!Array.isArray(f.lengths) || !f.lengths.length || f.lengths.length>20 || !f.lengths.every((n:number)=>Number.isInteger(n) && (c.format==='longform'? n>=1 && n<=60 : n>=10 && n<=180) && (workflow(c)!=='travel'||[15,30,45].includes(n)))) return null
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
