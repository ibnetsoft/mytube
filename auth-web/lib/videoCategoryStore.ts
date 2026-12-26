import { supabaseAdmin } from './supabaseAdmin'
import { defaultVideoCategories, parseVideoCategory, type VideoCategory } from './videoCategories'

const prefix = 'video-catalog-v1:'
export async function listVideoCategories() {
    const { data, error } = await supabaseAdmin.from('global_settings').select('value').like('key', prefix + '%').order('key')
    if (error) throw Error('영상 카테고리를 불러오지 못했습니다.')
    return [...defaultVideoCategories, ...(data || []).map(row => parseVideoCategory(JSON.parse(row.value))).filter((v): v is VideoCategory => !!v)]
}
export async function addVideoCategory(category: VideoCategory) {
    const keyFor = (c: VideoCategory) => prefix + c.format + ':' + c.name.toLowerCase()
    const key = keyFor(category)
    if (defaultVideoCategories.some(c => keyFor(c) === key)) return false
    const { error } = await supabaseAdmin.from('global_settings').insert({ key, value: JSON.stringify(category) })
    if (error?.code === '23505') return false
    if (error) throw Error('영상 카테고리를 저장하지 못했습니다.')
    return true
}
