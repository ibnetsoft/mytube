import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { requireStdUser } from '@/lib/stdWeb'
import { supabaseAdmin as db } from '@/lib/supabaseAdmin'
import { sceneSfxInput, sceneSfxRequest, SceneSfxError } from '@/lib/stdSceneSfxGeneration'
import { submitSceneAe, SceneAeError } from '@/lib/stdSceneAeQueue'

export const dynamic = 'force-dynamic'
export const maxDuration = 120
type Context = { params: { projectId: string } }
const reply = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } })

async function handle(req: Request, { params }: Context) {
    try {
        const auth = await requireStdUser(req)
        if (!auth.ok) return auth.response
        const projectId = params.projectId
        const owner = auth.requester.email
        const number = Number(new URL(req.url).searchParams.get('scene'))
        if (!/^[\da-f-]{36}$/i.test(projectId) || !Number.isSafeInteger(number) || number < 1 || number > 2147483647) return reply({ error: '씬 번호를 확인해 주세요.' }, 400)
        const access = await db.rpc('std_scene_sfx_request', { p_project: projectId, p_scene: number, p_owner: owner, p_action: 'read' })
        if (access.error || !access.data) return reply({ error: '작업 상태를 읽지 못했습니다.' }, 503)
        if (access.data.error) return reply({ error: '프로젝트 또는 씬을 찾을 수 없습니다.' }, 404)
        const row = await db.from('std_project_scenes').select('id,xmin,metadata').eq('project_id',projectId).eq('scene_number',number).single()
        if (row.error) return reply({ error: '씬을 읽지 못했습니다.' }, 503)
        const meta = row.data.metadata || {}
        const draft = meta.scene_sfx_draft ?? null
        if (req.method === 'GET') return reply({ draft })
        const body = await req.json()
        if (req.method === 'PUT') {
            if (!access.data.can_generate) return reply({ error: '이 프로젝트는 효과음 편집이 잠겨 있습니다.' }, 409)
            if (body.base !== (draft?.revision ?? null)) return reply({ error: '효과음 설정이 변경되었습니다. 다시 열어 주세요.' }, 409)
            const sound = body.clear === true ? null : sceneSfxInput(body)
            const next = sound && { prompt: sound.prompt, duration_seconds: sound.seconds, revision: randomUUID(),
                saved_at: new Date().toISOString(), ...(sound.retryId ? { retry_id: sound.retryId } : {}) }
            const saved = await db.from('std_project_scenes').update({ metadata: { ...meta, scene_sfx_draft: next }, updated_at: new Date().toISOString() })
                .eq('project_id',projectId).eq('id',row.data.id).eq('xmin',row.data.xmin).select('id').maybeSingle()
            if (saved.error) return reply({ error: '효과음 설정을 저장하지 못했습니다.' }, 503)
            if (!saved.data) return reply({ error: '씬이 변경되었습니다. 다시 열어 주세요.' }, 409)
            return reply({ draft: next })
        }

        // Only persisted settings enter either execution path. Each downstream queue handles identical retries.
        const messages: string[] = []
        const errors: string[] = []
        let registered: number[] = []
        let aeAccepted = false
        let asset
        const work = body.work
        if (work !== undefined && (typeof work?.ae !== 'boolean' || typeof work?.sound !== 'boolean'))
            return reply({ error: '요청할 씬 작업을 확인해 주세요.' }, 400)
        if (draft && (work === undefined || work.sound)) {
            try {
                const sound = await sceneSfxRequest({ projectId, owner, number }, sceneSfxInput(draft))
                if (sound.status >= 400) throw Error(sound.body.request?.error || '효과음 요청 실패')
                if (sound.status !== 202 && (!sound.body.result || sound.body.result.prompt !== draft.prompt ||
                    sound.body.result.requested_duration_seconds !== draft.duration_seconds)) throw Error('저장된 효과음의 생성 결과를 확인하지 못했습니다.')
                if (sound.status !== 202) asset = sound.body.result?.asset
                messages.push(sound.status === 202 ? '효과음 처리 중' : '효과음 준비 완료')
            } catch (error) { errors.push(error instanceof Error ? error.message : '효과음 요청 실패') }
        }
        if (work?.ae ?? (!draft || meta.scene_ae_draft || meta.scene_effect_directions?.length || body.renderAe === true)) {
            try {
                const result = await submitSceneAe(projectId, owner, [{ scene: number, base: body.base, draft_revision: body.draft_revision, request_render: true }])
                registered = result.registered
                aeAccepted = true
                messages.push(registered.length ? 'AE 작업 접수' : '동일한 AE 작업이 이미 접수됨')
            } catch (error) { errors.push(error instanceof Error ? error.message : 'AE 작업 요청 실패') }
        }
        return reply({ registered, ae_accepted: aeAccepted, asset, message: [...messages, ...errors].join(' · '), ...(errors.length ? { error: errors.join(' · ') } : {}) }, errors.length ? 409 : 200)
    } catch (error) {
        return reply({ error: error instanceof Error ? error.message : '씬 작업 요청 실패' },
            error instanceof SceneSfxError || error instanceof SceneAeError ? error.status : 400)
    }
}
export const GET = handle
export const PUT = handle
export const POST = handle
