import { NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { supabaseAdmin as db } from '@/lib/supabaseAdmin'
import { requireStdUser } from '@/lib/stdWeb'
import { createGcsSignedReadUrl, downloadGcsObject, uploadGcsBuffer } from '@/lib/gcsStorage'
import { EDITABLE_BUBBLES, bubbleClockRows, validateBubbleEdits, type EditableBubbles } from '@/lib/stdEditableBubbles'
import { bubbleSha, renderEditableBubbles } from '@/lib/stdEditableBubbleRender'
import { WUXIA_CLIP, canEditWuxiaClip, withWuxiaStateClips, wuxiaClipStates } from '@/lib/stdWuxiaClips'
import { sceneVideoSourceProject } from '@/lib/stdSceneVideoSource'
import { assetContentIdentity } from '@/lib/stdContentIdentity'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const headers = { 'Cache-Control': 'private, no-store' }
class LayoutError extends Error { constructor(message: string, public status = 409) { super(message) } }
async function query(q: any) { const r = await q.abortSignal(AbortSignal.timeout(18000)); if (r.error) throw Error('말풍선 데이터를 처리하지 못했습니다.'); return r.data }
async function load(req: Request, id: string) {
    const auth = await requireStdUser(req); if (!auth.ok) return { response: auth.response }
    const number = Number(new URL(req.url).searchParams.get('scene'))
    if (!uuid.test(id) || !Number.isInteger(number) || number < 1) throw new LayoutError('씬을 찾을 수 없습니다.', 404)
    const project = await query(db.from('std_projects').select('id,status,submitted_at,employee_email,project_payload').eq('id', id).eq('employee_email', auth.requester.email).maybeSingle())
    if (!project || !canEditWuxiaClip(project.status, !!project.project_payload?.final_render_delivery_20261204)) throw new LayoutError('편집 가능한 프로젝트를 찾을 수 없습니다.', 404)
    if (project.submitted_at) throw new LayoutError('제출된 제작 작업이 진행 중입니다. 완료 후 말풍선을 수정해 주세요.')
    const asset = (await query(db.from('std_project_assets').select('id,metadata,updated_at').eq('project_id', id).eq('scene_number', number)
        .eq('metadata->>kind', 'editable_bubble_composition').in('status', ['uploaded', 'assigned']).order('created_at', { ascending: false }).limit(1)))[0]
    return { project, number, asset }
}
async function validate(project: any, number: number, asset: any) {
    const c: EditableBubbles = asset?.metadata?.composition
    if (c?.contract !== EDITABLE_BUBBLES || c.scene !== number || ![24, 30].includes(c.fps) || c.frames < 1 || c.frames > c.fps * 30
        || c.width * c.height > 4_200_000 || !c.cues?.length || c.cues.length > 24) throw new LayoutError('말풍선 분리 소스가 준비되지 않았습니다.', 422)
    if (bubbleSha(JSON.stringify(bubbleClockRows(project.project_payload?.subtitles || [], number))) !== c.clock_sha256) throw new LayoutError('대사나 타이밍이 바뀌었습니다. 말풍선 소스를 다시 준비해 주세요.')
    const scene = await query(db.from('std_project_scenes').select('*').eq('project_id', project.id).eq('scene_number', number).single())
    const clips = await query(db.from('std_project_assets').select('id,metadata,status,created_at').eq('project_id', project.id).eq('scene_number', number)
        .eq('metadata->>kind', 'wuxia_state_clip').in('status', ['uploaded', 'assigned']).order('created_at', { ascending: false }).limit(40))
    const bound = withWuxiaStateClips(sceneVideoSourceProject(project, scene), clips), state = wuxiaClipStates(bound, number).find(s => s.asset_id === c.state_asset_id)
    const clip = bound.project_payload.wuxia_state_clips?.[c.state_asset_id]
    if (state?.sha256 !== c.source_state_sha256 || !clip || ![c.source_clip_asset_id, asset.metadata.applied_clip_asset_id, asset.metadata.previous_applied_clip_asset_id].includes(clip.asset_id)) throw new LayoutError('현재 씬 영상이 달라졌습니다. 다시 준비한 편집 소스가 필요합니다.')
    if (clip.asset_id === c.source_clip_asset_id && clip.sha256 !== c.source_clip_sha256) throw new LayoutError('영상 원본이 달라졌습니다.')
    return { c, scene, clip, clips }
}
async function data(asset: any) {
    const c: EditableBubbles = asset.metadata.composition
    const ids = [c.clean_asset_id, ...c.cues.map(cue => cue.image_asset_id)]
    const assets = await query(db.from('std_project_assets').select('id,metadata').eq('project_id', asset.project_id).in('id', ids))
    const urls: Record<string, string> = {}
    for (const a of assets) urls[a.id] = await createGcsSignedReadUrl({ bucket: a.metadata.gcs_bucket, objectPath: a.metadata.gcs_path, expiresInMinutes: 60 })
    return { ready: true, composition: c, revision: asset.metadata.revision, applied_revision: asset.metadata.applied_revision || null, urls }
}
export async function GET(req: Request, { params }: { params: { projectId: string } }) {
    try {
        const x = await load(req, params.projectId); if (x.response) return x.response
        if (!x.asset) return NextResponse.json({ ready: false, message: '이 씬의 말풍선 분리 소스를 준비하면 실제 영상 위에서 편집할 수 있습니다.' }, { headers })
        await validate(x.project, x.number, x.asset)
        return NextResponse.json(await data({ ...x.asset, project_id: x.project.id }), { headers })
    } catch (e) { return failure(e) }
}
export async function PUT(req: Request, { params }: { params: { projectId: string } }) {
    try {
        const x = await load(req, params.projectId); if (x.response) return x.response
        const { c } = await validate(x.project, x.number, x.asset), body = await req.json()
        if (body.revision !== x.asset.metadata.revision) throw new LayoutError('다른 창에서 배치가 바뀌었습니다. 다시 열어 주세요.')
        let cues
        try { cues = validateBubbleEdits(c, body.cues) } catch (e) { throw new LayoutError(e instanceof Error ? e.message : '배치를 확인해 주세요.', 422) }
        const revision = randomUUID()
        const metadata = { ...x.asset.metadata, composition: { ...c, cues }, revision }
        const saved = await query(db.from('std_project_assets').update({ metadata, updated_at: new Date().toISOString() }).eq('id', x.asset.id).eq('updated_at', x.asset.updated_at).select('id'))
        if (saved.length !== 1) throw new LayoutError('다른 창에서 저장했습니다. 다시 열어 주세요.')
        return NextResponse.json({ success: true, revision, composition: metadata.composition }, { headers })
    } catch (e) { return failure(e) }
}
export async function POST(req: Request, { params }: { params: { projectId: string } }) {
    try {
        const x = await load(req, params.projectId); if (x.response) return x.response
        const { c, scene, clip, clips } = await validate(x.project, x.number, x.asset), body = await req.json()
        if (body.revision !== x.asset.metadata.revision) throw new LayoutError('저장한 배치가 달라졌습니다. 다시 열어 주세요.')
        if (x.asset.metadata.applied_revision === body.revision && clip.asset_id === x.asset.metadata.applied_clip_asset_id
            && clips.some((a: any) => a.id === clip.asset_id && a.metadata.ready === true)) return NextResponse.json({ success: true, asset: clips.find((a: any) => a.id === clip.asset_id) }, { headers })
        const token = randomUUID(), now = new Date().toISOString()
        if (x.asset.metadata.render_started_at && Date.now() - Date.parse(x.asset.metadata.render_started_at) < 200_000) throw new LayoutError('이 씬 영상을 반영하고 있습니다. 잠시 후 다시 확인해 주세요.')
        const locked = await query(db.from('std_project_assets').update({ metadata: { ...x.asset.metadata, render_token: token, render_started_at: now }, updated_at: now }).eq('id', x.asset.id).eq('updated_at', x.asset.updated_at).select('id'))
        if (locked.length !== 1) throw new LayoutError('배치가 바뀌었습니다. 다시 열어 주세요.')
        try {
            const ids = [c.clean_asset_id, ...c.cues.map(cue => cue.image_asset_id)]
            const assets = await query(db.from('std_project_assets').select('id,metadata').eq('project_id', x.project.id).in('id', ids).in('status', ['uploaded', 'assigned']))
            const buffers = new Map<string, Buffer>()
            for (const a of assets) { const b = await downloadGcsObject({ bucket: a.metadata.gcs_bucket, objectPath: a.metadata.gcs_path }); if (bubbleSha(b) !== a.metadata.sha256) throw Error('소스 파일 검증에 실패했습니다.'); buffers.set(a.id, b) }
            const clean = buffers.get(c.clean_asset_id)
            if (!clean || bubbleSha(clean) !== c.clean_sha256) throw Error('배경 영상 검증에 실패했습니다.')
            const result = await renderEditableBubbles(c, clean, buffers), sha256 = bubbleSha(result)
            const stored = await uploadGcsBuffer({ objectPath: `std-projects/${x.project.id}/bubble-edits/${sha256}.mp4`, data: result, contentType: 'video/mp4' })
            if (bubbleSha(await downloadGcsObject({ bucket: stored.bucket, objectPath: stored.path })) !== sha256) throw Error('저장한 영상을 검증하지 못했습니다.')
            const latest = await load(req, params.projectId); if (latest.response) return latest.response
            await validate(latest.project, x.number, latest.asset)
            if (latest.asset.metadata.revision !== body.revision || latest.asset.metadata.render_token !== token) throw new LayoutError('합성 중 배치가 바뀌었습니다. 최신 저장 배치로 다시 반영해 주세요.')
            const id = randomUUID(), created = new Date().toISOString(), ref = { gcs_bucket: stored.bucket, gcs_path: stored.path, sha256 }
            const metadata = { ...(clips.find((a: any) => a.id === clip.asset_id)?.metadata || {}), ...ref, kind: 'wuxia_state_clip', ready: false, enabled: true,
                clip: { ...clip, ...ref, contract: WUXIA_CLIP, asset_id: id }, previous_clip_asset_id: clip.asset_id,
                content_identity: assetContentIdentity(latest.project, { type: 'video', scene }), baked_dialogue_balloons: true,
                editable_bubble_source_id: x.asset.id, editable_bubble_revision: body.revision, renderer: 'reviewed_clean_video_with_editable_bubble_layers', original_voice_and_scene_clock_preserved: true }
            const row = { id, project_id: x.project.id, scene_id: scene.id, scene_number: x.number, asset_type: 'other', status: 'assigned', mime_type: 'video/mp4', file_name: `scene-${x.number}-bubble-edit.mp4`, file_size: result.length, created_at: created, updated_at: created, metadata }
            await query(db.from('std_project_assets').insert(row).select('id'))
            const marked = await query(db.from('std_project_assets').update({ metadata: { ...latest.asset.metadata, applied_revision: body.revision, applied_clip_asset_id: id, previous_applied_clip_asset_id: clip.asset_id, render_token: null, render_started_at: null }, updated_at: created }).eq('id', x.asset.id).eq('updated_at', latest.asset.updated_at).select('id'))
            if (marked.length !== 1) throw new LayoutError('배치가 바뀌었습니다. 저장 배치는 보존되며 새 영상은 적용하지 않았습니다.')
            metadata.ready = true
            await query(db.from('std_project_assets').update({ metadata }).eq('id', id).select('id'))
            return NextResponse.json({ success: true, asset: row, message: '씬 영상에 반영했습니다. 전체 렌더를 새로 실행하면 최종 영상에도 적용됩니다.' }, { headers })
        } finally {
            const latest = await query(db.from('std_project_assets').select('metadata,updated_at').eq('id', x.asset.id).single())
            if (latest.metadata.render_token === token) await query(db.from('std_project_assets').update({ metadata: { ...latest.metadata, render_token: null, render_started_at: null }, updated_at: new Date().toISOString() }).eq('id', x.asset.id).eq('updated_at', latest.updated_at).select('id'))
        }
    } catch (e) { return failure(e) }
}
function failure(e: unknown) { return NextResponse.json({ error: e instanceof Error ? e.message : '말풍선 편집을 처리하지 못했습니다.' }, { headers, status: e instanceof LayoutError ? e.status : 503 }) }
