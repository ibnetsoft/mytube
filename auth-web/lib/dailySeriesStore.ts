import {supabaseAdmin as db} from './supabaseAdmin'
import {seriesDefaults,schedulePrefix,appliedPrefix,originalRevision,controls,type DailyControls,type DailySeries} from './dailySeries'
export async function listSeries():Promise<DailySeries[]>{
    const keys=seriesDefaults.flatMap(c=>[schedulePrefix+c.id,appliedPrefix+c.id])
    const r=await db.from('global_settings').select('key,value,updated_at').in('key',keys).abortSignal(AbortSignal.timeout(8000))
    if(r.error)throw Error('제작 예약을 조회하지 못했습니다.')
    const rows=new Map(r.data.map(x=>[x.key,x]))
    return seriesDefaults.map(c=>{
        const row=rows.get(schedulePrefix+c.id),revision=row?.updated_at??originalRevision
        const value=controls(row?JSON.parse(row.value):{...c,enabled:true})
        return {...c,...value,revision,applied:rows.get(appliedPrefix+c.id)?.value===revision}
    })
}
export async function updateSeries(id:string,revision:string,value:DailyControls){
    const key=schedulePrefix+id
    const record={key,value:JSON.stringify(value),updated_at:new Date().toISOString()}
    const table=db.from('global_settings')
    const query=revision===originalRevision?table.insert(record):table.update(record).eq('key',key).eq('updated_at',revision)
    const r=await query.select('updated_at').maybeSingle()
    if(r.error?.code==='23505'||(!r.error&&!r.data))return false
    if(r.error)throw Error('예약을 저장하지 못했습니다.')
    return true
}
