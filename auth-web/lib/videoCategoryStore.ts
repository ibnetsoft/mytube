import { supabaseAdmin } from './supabaseAdmin'
import { defaultVideoCategories, starterForm, storageName, parseVideoCategory, selectionNotes, workflow, type CategorySelection, type VideoCategory } from './videoCategories'

const keyFor = (c: VideoCategory) => 'video-catalog-v1:' + c.format + ':' + storageName(c).toLowerCase()
const builtIn = (c:VideoCategory) => defaultVideoCategories.some(item => keyFor(item)===keyFor(c))
function decode(row:{value:string;updated_at:string}):VideoCategory {
    const category=parseVideoCategory(JSON.parse(row.value))
    if (!category) throw Error('등록된 카테고리 형식을 확인하세요.')
    return {...category,form:category.form ?? starterForm(category),revision:row.updated_at}
}
export async function listVideoCategories() {
    const { data,error } = await supabaseAdmin.from('global_settings').select('value,updated_at').like('key','video-catalog-v1:%').order('key')
    if(error) throw Error('영상 카테고리 조회 실패')
    const rows=new Map(defaultVideoCategories.map(c=>[keyFor(c),c]))
    for(const row of data || []) { const c=decode(row); rows.set(keyFor(c),c) }
    return [...rows.values()]
}
export async function saveCategory(category:VideoCategory, editing:boolean, revision?:string) {
    if (!revision && builtIn(category)!==editing) return null
    if (revision && !editing) return null
    const key=keyFor(category)
    const values={key,value:JSON.stringify(category),updated_at:new Date().toISOString()}
    const table=supabaseAdmin.from('global_settings')
    const query=revision ? table.update(values).eq('key',key).eq('updated_at',revision) : table.insert(values)
    const {data,error}=await query.select('value,updated_at').maybeSingle()
    if(error?.code==='23505') return null
    if(error) throw Error('저장 실패')
    return data ? decode(data) : null
}
export async function readSelection(s:CategorySelection, expected:ReturnType<typeof workflow>) {
    const identity=parseVideoCategory({name:s?.name,format:s?.format})
    if (!identity || workflow(identity)!==expected) throw Error('카테고리와 제작 방식이 다릅니다.')
    const {data,error}=await supabaseAdmin.from('global_settings').select('value,updated_at').eq('key',keyFor(identity)).maybeSingle()
    if(error) throw Error('카테고리 설정을 다시 불러오세요.')
    const category=data ? decode(data) : defaultVideoCategories.find(c=>keyFor(c)===keyFor(identity))
    if (!category) throw Error('카테고리 설정을 다시 불러오세요.')
    return {category, notes:selectionNotes(category,s)}
}
