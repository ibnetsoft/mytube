import {supabaseAdmin as db} from './supabaseAdmin'
import {collect,channels,reportKey,type Report} from './channelPerformance'

async function youtube(method:string,params:Record<string,string>){
    const key=process.env.YOUTUBE_API_KEY?.trim()
    if(!key)throw Error('YouTube API configuration')
    const response=await fetch('https://www.googleapis.com/youtube/v3/'+method+'?'+new URLSearchParams(params),{
        headers:{'X-Goog-Api-Key':key},cache:'no-store',signal:AbortSignal.timeout(10000)})
    if(!response.ok)throw Error('YouTube HTTP '+response.status)
    const {items}=await response.json()
    if(!Array.isArray(items))throw Error('Invalid YouTube response')
    return items
}
export async function tick(now=Date.now()){
    const rows=await db.from('global_settings').select('key,value,updated_at').in('key',channels.map(reportKey)).abortSignal(AbortSignal.timeout(8000))
    if(rows.error)throw Error('Cannot read channel measurements')
    const results=await Promise.allSettled(channels.map(async channel=>{
        const key=reportKey(channel),row=rows.data.find(r=>r.key===key)
        const old:Report|undefined=row?JSON.parse(row.value):undefined
        const next=await collect(channel,old,now,youtube)
        if(!next)return 0
        const data={key,value:JSON.stringify(next),updated_at:new Date(Math.max(Date.now(),Date.parse(row?.updated_at||'1970-01-01')+1)).toISOString()}
        const table=db.from('global_settings')
        const result=await (row?table.update(data).eq('key',key).eq('updated_at',row.updated_at):table.insert(data)).abortSignal(AbortSignal.timeout(8000))
        if(result.error&&result.error.code!=='23505')throw Error('Cannot store channel measurements')
        return next.videos.filter(v=>!v.hidden).length
    }))
    return {checked:channels.length,failed:results.filter(r=>r.status==='rejected').length}
}
