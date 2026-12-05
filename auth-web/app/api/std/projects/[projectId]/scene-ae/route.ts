import { NextResponse } from 'next/server'
import { supabaseAdmin as db } from '@/lib/supabaseAdmin'
import { requireStdUser } from '@/lib/stdWeb'
import { createGcsSignedReadUrl } from '@/lib/gcsStorage'
import { motionActivity } from '@/lib/stdMotionJobStatus'
import { SceneAeError, saveSceneAeDrafts, submitSceneAe } from '@/lib/stdSceneAeQueue'
import { matchingPanelReceipt } from '@/lib/stdPanelRenderReceipt'
import { matchingFaceExpressionReceipt } from '@/lib/stdFaceExpression'
import { matchingFaceMotionReceipt } from '@/lib/stdFaceMotionFreeze'
import { sceneAeRevisionHistory } from '@/lib/stdSceneAeRevisions'
import { loadSceneSoundWork } from '@/lib/stdSceneSoundWork'
import { loadSceneDirectionState } from '@/lib/stdSceneDirectionSyncServer'

export const dynamic = 'force-dynamic'
export const maxDuration = 120
const kind = 'wuxia_scene_ae'
const columns = 'id,scene_number,created_at,state:metadata->>state,direction:metadata->>direction,bubble_choices:metadata->bubble_choices,effect_texts:metadata->effect_texts,whip_pan:metadata->whip_pan,whip_zoom_end:metadata->input->editor_whip_pan->zoom_end,expression_input:metadata->input->editor_face_expression,face_motion_input:metadata->input->editor_face_motion,effect_text_outline_version:metadata->effect_text_outline_version,fingerprint:metadata->>fingerprint,heartbeat:metadata->>heartbeat_at,current_activity:metadata->current_activity,result:metadata->result,error:metadata->>error'
const noStore = { headers: { 'Cache-Control': 'private, no-store' } }
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
function response(error: string, status: number) {
    return NextResponse.json({ error }, { ...noStore, status })
}

async function project(req: Request, id: string) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return { response: auth.response }
    const { data, error } = await db.from('std_projects').select('id,status,employee_email')
        .eq('id', id).eq('employee_email', auth.requester.email).maybeSingle()
    if (error) throw new Error('프로젝트를 읽지 못했습니다.')
    if (!data || ['canceled', 'cancelled'].includes((data as any).status)) return { response: response('프로젝트를 찾을 수 없습니다.', 404) }
    return { data: data as any }
}

function jobs(id: string) {
    return db.from('std_project_assets').select(columns + ',scene_options:metadata->scene_options,scene_effect_directions:metadata->scene_effect_directions,panel_composition_revision:metadata->>panel_composition_revision,panel_source_asset_id:metadata->>panel_source_asset_id,panel_composition:metadata->input->scenes->0->scene_panel_composition').eq('project_id', id)
        .eq('metadata->>kind', kind).in('status', ['uploaded', 'assigned'])
}

function verifiedPanelOutput(row:any) {
    return matchingPanelReceipt(row.panel_source_asset_id,row.panel_composition_revision,row.result)
}

function verifiedOutput(row: any) {
    return verifiedPanelOutput(row) && matchingFaceExpressionReceipt(row.expression_input, row.result)
        && matchingFaceMotionReceipt(row.face_motion_input, row.result)
}

function withStatus(row: any, previous: any) {
    if (row.state === 'ready' && !verifiedOutput(row)) row = { ...row, state: 'failed',
        error: !verifiedPanelOutput(row) ? '패널 구성과 일치하는 AE 출력 기록을 확인할 수 없습니다. 이 씬 AE 작업을 다시 요청해 주세요.'
            : !matchingFaceMotionReceipt(row.face_motion_input, row.result) ? '입모양과 눈 깜빡임의 AE 출력 기록을 확인할 수 없습니다. 이 씬 AE 작업을 다시 요청해 주세요.'
            : '얼굴 표정과 일치하는 AE 출력 기록을 확인할 수 없습니다. 이 씬 AE 작업을 다시 요청해 주세요.' }
    return { id: row.id, direction: row.direction, state: row.state, heartbeat: row.heartbeat, created_at: row.created_at, clip_created_at: previous?.created_at || null, scene_effect_directions: row.scene_effect_directions || [],
        bubble_choices: row.bubble_choices || [], effect_texts: row.effect_texts || [], whip_pan: row.whip_pan ?? null,
        whip_zoom_end: row.whip_zoom_end ?? 1, effect_text_outline_version: row.effect_text_outline_version, activity: motionActivity(row), error: row.state === 'failed' || row.state === 'queued' ? row.error : null,
        clip: previous?.id || null, clip_panel_revision: previous?.panel_composition_revision || null, effects: previous?.result?.effects || [],
        notes: previous?.result?.notes || [], submitted_panel_revision: row.panel_composition_revision || null,
        scene_options: row.scene_options ?? null }
}

export async function GET(req: Request, { params }: { params: { projectId: string } }) {
    try {
        const id = params.projectId
        if (!uuid.test(id)) return response('프로젝트를 찾을 수 없습니다.', 404)
        const access = await project(req, id)
        if (access.response) return access.response
        const clip = new URL(req.url).searchParams.get('clip')
        if (clip !== null) {
            if (!uuid.test(clip)) return response('클립을 찾을 수 없습니다.', 404)
            const { data: item, error } = await jobs(id).eq('id', clip).eq('metadata->>state', 'ready').maybeSingle()
            if (error) throw error
            const result = (item as any)?.result
            if (!result?.gcs_bucket || !result?.gcs_path || !verifiedOutput(item)) return response('클립을 찾을 수 없습니다.', 404)
            return NextResponse.json({ url: await createGcsSignedReadUrl({ bucket: result.gcs_bucket, objectPath: result.gcs_path, expiresInMinutes: 60 }) }, noStore)
        }
        const latest = new Map<number, any>(), ready = new Map<number, any>()
        const history = sceneAeRevisionHistory()
        const limit = 500
        for (let start = 0; ; start += limit) {
            const { data, error } = await jobs(id).order('created_at', { ascending: false }).order('id', { ascending: false }).range(start, start + limit - 1)
            if (error) throw error
            for (const item of (data || []) as any[]) {
                if (!latest.has(item.scene_number)) latest.set(item.scene_number, item)
                if (item.state === 'ready' && item.result?.gcs_path && item.result?.gcs_bucket && verifiedOutput(item)) {
                    if (!ready.has(item.scene_number)) ready.set(item.scene_number, item)
                    history.add(item.scene_number, item)
                }
            }
            if ((data || []).length < limit) break
        }
        const [drafts, soundWork, directionState] = await Promise.all([
            db.from('std_project_scenes').select('scene_number,draft:metadata->scene_ae_draft')
                .eq('project_id', id).not('metadata->scene_ae_draft', 'is', null),
            loadSceneSoundWork(id),
            new URL(req.url).searchParams.get('sync') === '1' ? loadSceneDirectionState(db, id, new URL(req.url).searchParams.get('scene_revision')) : null,
        ])
        if (drafts.error) throw drafts.error
        const counts = history.finish()
        return NextResponse.json({
            scenes: Object.fromEntries([...latest].map(([number, item]) => [number, {
                ...withStatus(item, ready.get(number)), revision_counts: counts.get(number),
            }])),
            drafts: Object.fromEntries((drafts.data || []).map((item: any) => [item.scene_number, item.draft])),
            sound_work: soundWork,
            ...(directionState ? { direction_state: directionState } : {}),
        }, noStore)
    } catch { return response('씬 AE 작업 상태를 읽지 못했습니다.', 503) }
}

export async function POST(req: Request, { params }: { params: { projectId: string } }) {
    try {
        if (!uuid.test(params.projectId)) return response('프로젝트를 찾을 수 없습니다.', 404)
        const auth = await requireStdUser(req)
        if (!auth.ok) return auth.response
        const { edits } = await req.json()
        const result = await submitSceneAe(params.projectId, auth.requester.email, edits)
        return NextResponse.json({ registered: result.registered }, noStore)
    } catch (error) {
        return response(error instanceof Error ? error.message : '씬 AE 작업을 등록하지 못했습니다.', error instanceof SceneAeError ? error.status : 400)
    }
}

export async function PUT(req: Request, { params }: { params: { projectId: string } }) {
    try {
        if (!uuid.test(params.projectId)) return response('프로젝트를 찾을 수 없습니다.', 404)
        const auth = await requireStdUser(req)
        if (!auth.ok) return auth.response
        const { edits } = await req.json()
        const result = await saveSceneAeDrafts(params.projectId, auth.requester.email, edits)
        return NextResponse.json({ drafts: result.drafts }, noStore)
    } catch (error) {
        return response(error instanceof Error ? error.message : '씬 지시를 저장할 수 없습니다.', error instanceof SceneAeError ? error.status : 400)
    }
}
