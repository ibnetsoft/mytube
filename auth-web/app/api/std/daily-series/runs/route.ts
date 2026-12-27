import { requireStdUser } from '@/lib/stdWeb'
import { delegatedScheduleRequest, scheduleScope, seriesKeys, templates } from '@/lib/dailySeriesScope'
import { privateJson } from '@/lib/dailySeriesHttp'
import { listSeries } from '@/lib/dailySeriesStore'
import { dailySlot, koreanDay } from '@/lib/dailySeriesRun'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

export const dynamic = 'force-dynamic'
const conflict = () => privateJson({error:'진행 조건이 바뀌었거나 이미 처리한 회차입니다. 제작·업로드 기록을 확인하세요.'},409)

export async function POST(req:Request) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response
    const email = auth.requester.authenticatedEmail
    if (!email || delegatedScheduleRequest(req))
        return privateJson({error:'개인 제작 채팅이 연결된 본인 계정에서 사용하세요.'},403)
    const b = await req.json().catch(()=>null)
    if (!b || !templates.some(t=>t.id===b.id) || typeof b.day!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(b.day)
        || typeof b.attempt!=='string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(b.attempt)
        || !['claim','before-upload','finish'].includes(b.action)
        || (b.action==='finish' && (typeof b.videoId!=='string' || !/^[A-Za-z0-9_-]{11}$/.test(b.videoId))))
        return privateJson({error:'회차, 실행 ID, 작업 단계를 확인하세요.'},400)
    const seriesKey = seriesKeys(scheduleScope(email), b.id)
    if (seriesKey.legacy) return privateJson({error:'기존 제작 PC가 관리하는 예약입니다.'},403)
    try {
        if(b.action==='claim' && await (await import('@/lib/webSeriesStore')).webOwnsPersonalSeries(email,b.id))return conflict()
        const key = seriesKey.key + ':run:' + b.day
        const table = supabaseAdmin.from('global_settings')
        const {data:row,error} = await table.select('value').eq('key',key).maybeSingle()
        if (error) throw Error()
        const run = row && JSON.parse(row.value)
        if (run && run.attempt !== b.attempt) return conflict()
        if (b.action === 'finish') {
            if (run?.phase==='finished' && run.videoId===b.videoId) return privateJson({videoId:b.videoId})
            if (run?.phase!=='uploading') return conflict()
            const completed = await table.update({value:JSON.stringify({...run,phase:'finished',videoId:b.videoId})}).eq('key',key).eq('value',row!.value).select('key').maybeSingle()
            if (completed.error) throw Error()
            return completed.data ? privateJson({videoId:b.videoId}) : conflict()
        }
        const series = (await listSeries(email)).find(s=>s.id===b.id)
        if (!series?.enabled) return conflict()
        const now = new Date()
        if (b.action==='claim' && b.day!==koreanDay(now)) return conflict()
        const {start,publishAt} = dailySlot(series,b.day)
        if (now < start || (publishAt && Date.parse(publishAt)<=+now)) return conflict()
        const output = {id:b.id,day:b.day,channel:series.channel,publishAt,revision:series.revision}
        if (b.action==='claim') {
            if (run) return conflict()
            const write = await table.insert({key,value:JSON.stringify({attempt:b.attempt,phase:'claimed'})})
            if (write.error?.code==='23505') return conflict()
            if (write.error) throw Error()
        } else {
            if (run?.phase!=='claimed') return conflict()
            const write = await table.update({value:JSON.stringify({...run,phase:'uploading',...output})}).eq('key',key).eq('value',row!.value).select('key').maybeSingle()
            if (write.error) throw Error()
            if (!write.data) return conflict()
        }
        return privateJson(output)
    } catch { return privateJson({error:'회차 상태를 확인하지 못했습니다.'},503) }
}
