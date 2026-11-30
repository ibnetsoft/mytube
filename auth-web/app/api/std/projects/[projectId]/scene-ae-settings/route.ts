import { NextResponse } from 'next/server'
import { requireStdUser } from '@/lib/stdWeb'
import { supabaseAdmin } from '@/lib/supabaseAdmin'

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i

export async function PATCH(req: Request, { params }: { params: { projectId: string } }) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response
    if (!uuid.test(params.projectId)) return NextResponse.json({ error: '프로젝트를 찾을 수 없습니다.' }, { status: 404 })
    const body = await req.json().catch(() => null)
    if (typeof body?.enabled !== 'boolean' || Object.keys(body).length !== 1) {
        return NextResponse.json({ error: '씬별 AE 편집 사용 여부를 선택해 주세요.' }, { status: 400 })
    }
    const { data, error } = await supabaseAdmin.rpc('std_set_scene_ae_editing', {
        p_project_id: params.projectId, p_owner: auth.requester.email, p_enabled: body.enabled,
    })
    if (data?.error === 'not_found') return NextResponse.json({ error: '프로젝트를 찾을 수 없습니다.' }, { status: 404 })
    if (data?.error === 'locked') return NextResponse.json({ error: '현재 프로젝트 상태에서는 편집 설정을 바꿀 수 없습니다.' }, { status: 409 })
    if (error || !data?.success || data.enabled !== body.enabled) {
        return NextResponse.json({ error: '씬별 AE 편집 설정을 저장하지 못했습니다.' }, { status: 503 })
    }
    return NextResponse.json({ success: true, enabled: data.enabled })
}
