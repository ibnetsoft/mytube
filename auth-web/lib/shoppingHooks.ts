import catalog from './shoppingHookCatalog.json'
import type { ShoppingProduct } from './shoppingShorts'

type Hook = {label:string; keywords:string[]; first_frame:string; script:string}
const hooks:Record<string,Hook> = catalog.hooks
const categories:Record<string,string[]> = catalog.categories
const fields = ['name','category','description','specification','material','size','model','provided_detail']
function contains(text:string, word:string) {
    const value=text.normalize('NFKC').toLowerCase()
    return /^[a-z0-9 ]+$/.test(word) ? new RegExp(`\\b${word}\\b`,'i').test(value) : value.includes(word)
}
export function shoppingHookCandidates(product:ShoppingProduct, category:string) {
    const facts=product.evidence.filter(f=>fields.includes(f.field)&&f.value.trim())
    const detailed=facts.some(f=>!['name','category'].includes(f.field))
    const profiles=catalog.profiles.filter(p=>p.categories.includes(category)).map(p=>({...p,
        score:facts.reduce((n,f)=>n+(p.keywords.some(w=>contains(f.value,w))?(['name','category'].includes(f.field)?4:1):0),0)
    })).sort((a,b)=>b.score-a.score)
    const profile=profiles[0]?.score>0&&profiles[0].score>(profiles[1]?.score||0)?profiles[0]:null
    const ids=detailed?(profile?.candidates||categories[category]||categories.general):categories.general
    const candidates=ids.map((id,index)=>({id,label:hooks[id].label,
        score:ids.length-index+2*facts.filter(f=>hooks[id].keywords.some(w=>contains(f.value,w))).length,
        evidence_ids:facts.filter(f=>hooks[id].keywords.some(w=>contains(f.value,w))).map(f=>f.id),
        first_frame:hooks[id].first_frame,script:hooks[id].script
    })).sort((a,b)=>b.score-a.score)
    return {contract:'shopping_hook/v1',state:'proposed',profile:profile?.id||category,
        selected_id:candidates[0].id,label:candidates[0].label,candidates,
        excluded:catalog.excluded,
        reason:detailed?'상품 정보와 구매 이유로 후보를 좁혔습니다. 실제 자료 검수 후 첫 화면·발화·후속 설명을 함께 확정합니다.':'상세 근거가 부족해 구매 전 확인형으로 제한합니다.',
        evidence_ids:facts.map(f=>f.id)}
}

export function shoppingHookComposition(hook:any):string {
    if(hook?.contract!=='shopping_hook/v1'||hook.state!=='bound')return ''
    return `\n[Selected shopping hook] ${hook.label}. Opening screen text: ${JSON.stringify(hook.opening?.screen_text)}. First-frame direction: ${hook.opening?.visual_direction}. Continue with: ${hook.continuation?.direction}. Use only the bound reviewed source; a still photo is not product operation or a demonstration.`
}
