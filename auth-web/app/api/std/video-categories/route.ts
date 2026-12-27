import { requireStdUser } from '@/lib/stdWeb'
import { listVideoCategories } from '@/lib/videoCategoryStore'
import {ownedSchedules,decode,type Schedule} from '@/lib/webSeriesStore'
import { listSeries } from '@/lib/dailySeriesStore'
import { delegatedScheduleRequest } from '@/lib/dailySeriesScope'
import { privateJson } from '@/lib/dailySeriesHttp'
import { categoryPreset } from '@/lib/videoCategories'

export const dynamic = 'force-dynamic'
export async function GET(req:Request) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response
    const email = auth.requester.authenticatedEmail
    try {
        const [categories, series, scheduled] = await Promise.all([
            listVideoCategories(),
            email && !delegatedScheduleRequest(req) ? listSeries(email) : [],
            email && !delegatedScheduleRequest(req) ? ownedSchedules(email) : [],
        ])
        const web=scheduled.map(row=>decode<Schedule>(row))
        const owned=new Set(web.map(s=>s.series))
        const enabled = new Set(series.filter(c => c.enabled && !owned.has(c.id)).map(c => c.id))
        const enabledWeb = new Set(web.filter(s=>s.enabled).map(s=>s.format+':'+s.category))
        return privateJson({categories:categories.map(c => ({...c, dailyEnabled:enabledWeb.has(c.format+':'+c.name)||enabled.has(categoryPreset(c)?.asset ?? '')}))})
    } catch { return privateJson({error:'영상 카테고리 조회 실패'}, 502) }
}
