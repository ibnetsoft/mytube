import { controls, validatePublication } from './dailySeries'
import { delegatedScheduleRequest, scheduleScope, seriesKeys, templates } from './dailySeriesScope'
import { listSeries, updateSeries } from './dailySeriesStore'

export const privateHeaders = {'Cache-Control':'private, no-store', Vary:'Authorization, Cookie, X-Impersonate-Email'}
export const privateJson = (body:unknown, status=200) => Response.json(body, {status, headers:privateHeaders})

export async function scheduleRequest(req:Request, email:string | undefined) {
    if (!email || delegatedScheduleRequest(req)) return privateJson({error:'본인 계정에서 예약을 관리하세요.'}, 403)
    if (req.method === 'PUT') {
        const body = await req.json().catch(() => null)
        const template = templates.find(item => item.id === body?.id)
        if (!template || typeof body.revision !== 'string') return privateJson({error:'예약 종류와 변경 버전을 확인하세요.'}, 400)
        let value
        try {
            value = controls(body)
            validatePublication(value, template.zone)
        } catch (e) { return privateJson({error:(e as Error).message}, 400) }
        try {
            if (value.enabled && seriesKeys(scheduleScope(email),template.id).legacy &&
                await (await import('./webSeriesStore')).channelUsedByWeb(template.id,value.channel))
                return privateJson({error:'같은 채널·카테고리에 웹 예약 또는 오늘 회차가 있습니다.'},409)
            if (!await updateSeries(email, template.id, body.revision, value)) return privateJson({error:'다른 변경이 먼저 저장됐습니다. 새로고침 후 다시 확인하세요.'}, 409)
        } catch { return privateJson({error:'예약 저장 상태를 다시 조회하세요.'}, 503) }
    }
    try {
        const scope = scheduleScope(email)
        const managedIds = templates.filter(t=>seriesKeys(scope,t.id).legacy).map(t=>t.id)
        const web=await import('./webSeriesStore')
        const migrated=new Set((await web.ownedSchedules(email)).map(row=>web.decode<import('./webSeriesStore').Schedule>(row).series))
        const series=(await listSeries(email)).filter(s=>managedIds.includes(s.id)||!migrated.has(s.id))
        return privateJson({series, templates, managed:scope.managed, managedIds})
    }
    catch { return privateJson({error:'예약 조회 실패'}, 503) }
}
