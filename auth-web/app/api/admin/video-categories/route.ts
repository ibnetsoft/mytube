import { requireAdmin, isAuthResponse } from '../_auth'
import { parseVideoCategory } from '@/lib/videoCategories'
import { listVideoCategories, addVideoCategory } from '@/lib/videoCategoryStore'

export const dynamic = 'force-dynamic'
export async function GET(req: Request) {
    const auth = await requireAdmin(req)
    if (isAuthResponse(auth)) return auth
    try { return Response.json({ categories: await listVideoCategories() }) }
    catch { return Response.json({ error: '영상 카테고리 조회 실패' }, { status: 502 }) }
}
export async function POST(req: Request) {
    const auth = await requireAdmin(req)
    if (isAuthResponse(auth)) return auth
    const category = parseVideoCategory(await req.json().catch(() => null))
    if (!category) return Response.json({ error: '형식과 카테고리 이름(1~60자)을 확인하세요.' }, { status: 400 })
    try {
        if (!await addVideoCategory(category)) return Response.json({ error: '같은 형식에 이미 있는 이름입니다.' }, { status: 409 })
        return Response.json({ category }, { status: 201 })
    } catch { return Response.json({ error: '영상 카테고리 저장 실패' }, { status: 502 }) }
}
