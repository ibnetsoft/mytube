import { NextResponse } from 'next/server'
import { requireStdUser } from '@/lib/stdWeb'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { parseSceneEffectMutation } from '@/lib/stdSceneEffectChoice'
import { FACE_EXPRESSION_DIRECTION } from '@/lib/stdFaceExpression'
import { isFaceMotionId } from '@/lib/stdFaceMotion'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

export async function PATCH(req: Request, { params }: { params: { projectId: string } }) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response
    let body: any
    try { body = await req.json() } catch { return NextResponse.json({ success: false, error: 'Invalid JSON' }, { status: 400 }) }
    const field = body?.field
    const value = body?.value
    const numbers = body?.scene_numbers
    if (!Array.isArray(numbers)
        || !numbers.length || numbers.length > 500
        || numbers.some(n => !Number.isInteger(n) || n < 1) || new Set(numbers).size !== numbers.length
        || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(params.projectId)) {
        return NextResponse.json({ success: false, error: 'Invalid scene effect' }, { status: 400 })
    }
    if (body.choice !== undefined) {
        const choice = parseSceneEffectMutation(body.choice)
        if (!choice || ((choice.id === FACE_EXPRESSION_DIRECTION || isFaceMotionId(choice.id)) && numbers.length !== 1)) {
            return NextResponse.json({ success: false, error: '연출과 설정값을 확인해 주세요.' }, { status: 400 })
        }
        const { data, error } = await supabaseAdmin.rpc('std_apply_scene_effect_choice', {
            p_project_id: params.projectId, p_owner: auth.requester.email, p_numbers: numbers, p_choice: choice,
        })
        if (error || (!data?.success && !data?.error)) {
            console.error('[scene effect choice]', error?.message || 'Missing save receipt')
            return NextResponse.json({ success: false, error: '씬 연출을 저장하지 못했습니다.' }, { status: 503 })
        }
        if (data.error) {
            const errors: Record<string, [number, string]> = {
                not_found: [404, '프로젝트를 찾을 수 없습니다.'],
                missing_scene: [404, '선택한 씬이 변경되었습니다. 목록을 새로고침해 주세요.'],
                locked: [409, '현재 프로젝트 상태에서는 씬 연출을 변경할 수 없습니다.'],
                camera_unavailable: [400, '선택한 씬에 이 카메라 이동을 적용할 수 없습니다. 스틸 원화 씬을 선택해 주세요.'],
                limit: [400, '한 씬에 저장할 수 있는 연출 지시 수를 초과했습니다.'],
            }
            const [status, message] = errors[data.error] || [400, '이 프로젝트에 적용할 수 없는 연출입니다.']
            return NextResponse.json({ success: false, error: message }, { status })
        }
        return NextResponse.json({ success: true, scenes: data.scenes })
    }
    if (!['transition_effect', 'image_effect', 'motion_speed'].includes(field) || typeof value !== 'string' || value.length > 100)
        return NextResponse.json({ success: false, error: 'Invalid scene effect' }, { status: 400 })
    const { data, error } = await supabaseAdmin.rpc('std_save_scene_effect', {
        p_project_id: params.projectId, p_owner: auth.requester.email,
        p_numbers: numbers, p_field: field, p_value: value,
    })
    if (error) {
        console.error('[scene effect save]', error.message)
        return NextResponse.json({ success: false, error: '씬 효과를 저장하지 못했습니다.' }, { status: 503 })
    }
    if (data?.error) {
        const status = data.error === 'not_found' ? 404 : data.error === 'locked' ? 409 : 400
        return NextResponse.json({ success: false, error: data.error }, { status })
    }
    if (!data?.success) return NextResponse.json({ success: false, error: '씬 효과 저장 결과를 확인하지 못했습니다.' }, { status: 500 })
    return NextResponse.json({ success: true })
}
