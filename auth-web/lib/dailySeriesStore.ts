import { supabaseAdmin as db } from './supabaseAdmin'
import { originalRevision, type DailyControls } from './dailySeries'
import { scheduleScope, seriesKeys, seriesFromRows, templates } from './dailySeriesScope'

export async function listSeries(email:string) {
    const scope = scheduleScope(email)
    const keys = templates.flatMap(({id}) => {
        const {key, ack} = seriesKeys(scope, id)
        return ack ? [key, ack] : [key]
    })
    const result = await db.from('global_settings').select('key,value,updated_at').in('key', keys).abortSignal(AbortSignal.timeout(8000))
    if (result.error) throw Error('제작 예약을 조회하지 못했습니다.')
    return seriesFromRows(scope, result.data)
}

export async function updateSeries(email:string, id:string, revision:string, value:DailyControls) {
    const {key} = seriesKeys(scheduleScope(email), id)
    const record = {key, value:JSON.stringify(value), updated_at:new Date().toISOString()}
    const table = db.from('global_settings')
    const query = revision === originalRevision ? table.insert(record) : table.update(record).eq('key', key).eq('updated_at', revision)
    const result = await query.select('updated_at').maybeSingle()
    if (result.error?.code === '23505' || (!result.error && !result.data)) return false
    if (result.error) throw Error('예약을 저장하지 못했습니다.')
    return true
}
