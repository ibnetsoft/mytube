import { requireStdUser } from '@/lib/stdWeb'
import { listVideoCategories } from '@/lib/videoCategoryStore'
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
        const [categories, series] = await Promise.all([
            listVideoCategories(),
            email && !delegatedScheduleRequest(req) ? listSeries(email) : [],
        ])
        const enabled = new Set(series.filter(c => c.enabled).map(c => c.id))
        return privateJson({categories:categories.map(c => ({...c, dailyEnabled:enabled.has(categoryPreset(c)?.asset ?? '')}))})
    } catch { return privateJson({error:'영상 카테고리 조회 실패'}, 502) }
}
