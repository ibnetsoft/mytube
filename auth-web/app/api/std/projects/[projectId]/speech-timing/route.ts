import { NextResponse } from 'next/server'
import { requireStdUser } from '@/lib/stdWeb'
import { supabaseAdmin as db } from '@/lib/supabaseAdmin'

export const dynamic = 'force-dynamic'
export async function GET(req: Request, { params }: { params: { projectId: string } }) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response
    const result = await db.rpc('current_std_speech_timing', {
        p_project_id: params.projectId, p_user_id: auth.requester.user.id,
    })
    const headers = { 'Cache-Control': 'private, no-store' }
    if (result.error) return NextResponse.json({ error: '타이밍 보조 검증 상태를 불러오지 못했습니다.' }, { status: 503, headers })
    if (!result.data) return NextResponse.json({ error: '프로젝트를 찾을 수 없습니다.' }, { status: 404, headers })
    return NextResponse.json(result.data, { headers })
}
