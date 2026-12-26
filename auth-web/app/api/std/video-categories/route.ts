import { requireStdUser } from '@/lib/stdWeb'
import { listVideoCategories } from '@/lib/videoCategoryStore'

export const dynamic = 'force-dynamic'
export async function GET(req: Request) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response
    try { return Response.json({ categories: await listVideoCategories() }) }
    catch { return Response.json({ error: '영상 카테고리 조회 실패' }, { status: 502 }) }
}
