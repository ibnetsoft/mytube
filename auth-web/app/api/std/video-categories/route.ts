import { requireStdUser } from '@/lib/stdWeb'
import { listVideoCategories } from '@/lib/videoCategoryStore'

import {listSeries} from '@/lib/dailySeriesStore'
import {categoryPreset} from '@/lib/videoCategories'
export const dynamic = 'force-dynamic'
export async function GET(req: Request) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response
    try {
        const [categories,series]=await Promise.all([listVideoCategories(),listSeries()])
        const enabled=new Set(series.filter(c=>c.enabled).map(c=>c.id))
        return Response.json({categories:categories.map(c=>({...c,dailyEnabled:enabled.has(categoryPreset(c)?.asset??'')}))})
    }
    catch { return Response.json({ error: '영상 카테고리 조회 실패' }, { status: 502 }) }
}
