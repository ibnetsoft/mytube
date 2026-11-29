
import { createHash } from 'crypto'
import { NextResponse } from 'next/server'
import { supabaseAdmin as db } from '@/lib/supabaseAdmin'
import { requireStdUser } from '@/lib/stdWeb'
import { isWuxiaMovingtoon } from '@/lib/stdWuxiaPresentation'
import { loadStdProjectAssets } from '@/lib/stdProjectAssets'
import { freezeMotionCuts } from '@/lib/stdMotionAutomation'
import { withReviewedPayloadImages } from '@/lib/stdReviewedPayloadImages'
import { createGcsSignedReadUrl } from '@/lib/gcsStorage'
import { storageSourceForAsset } from '@/lib/stdSceneMedia'
import { wuxiaStateSource } from '@/lib/stdWuxiaNative'
import { motionActivity } from '@/lib/stdMotionJobStatus'

export const dynamic = 'force-dynamic'
const kind = 'wuxia_scene_ae'
const columns = 'id,scene_number,state:metadata->>state,direction:metadata->>direction,fingerprint:metadata->>fingerprint,heartbeat:metadata->>heartbeat_at,current_activity:metadata->current_activity,result:metadata->result,error:metadata->>error'
const noStore = { headers: { 'Cache-Control': 'private, no-store' } }
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
type Edit = { scene: number; direction: string; base: string | null; retry?: boolean }

function response(error: string, status: number) {
    return NextResponse.json({ error }, { ...noStore, status })
}

async function project(req: Request, id: string, full = false) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return { response: auth.response }
    const { data, error } = await db.from('std_projects').select(full ? '*' : 'id,status,employee_email')
        .eq('id', id).eq('employee_email', auth.requester.email).maybeSingle()
    if (error) throw new Error('프로젝트를 읽지 못했습니다.')
    if (!data || ['canceled', 'cancelled'].includes((data as any).status)) return { response: response('프로젝트를 찾을 수 없습니다.', 404) }
    return { data: data as any }
}

function jobs(id: string) {
    return db.from('std_project_assets').select(columns).eq('project_id', id)
        .eq('metadata->>kind', kind).in('status', ['uploaded', 'assigned'])
}

function withStatus(row: any, previous: any) {
    return { id: row.id, direction: row.direction, state: row.state, heartbeat: row.heartbeat,
        activity: motionActivity(row), error: row.state === 'failed' || row.state === 'queued' ? row.error : null,
        clip: previous?.id || null, effects: previous?.result?.effects || [],
        notes: previous?.result?.notes || [] }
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
            if (!result?.gcs_bucket || !result?.gcs_path) return response('클립을 찾을 수 없습니다.', 404)
            return NextResponse.json({ url: await createGcsSignedReadUrl({ bucket: result.gcs_bucket, objectPath: result.gcs_path, expiresInMinutes: 60 }) }, noStore)
        }
        const latest = new Map<number, any>(), ready = new Map<number, any>()
        const limit = 500
        for (let start = 0; ; start += limit) {
            const { data, error } = await jobs(id).order('created_at', { ascending: false }).order('id', { ascending: false }).range(start, start + limit - 1)
            if (error) throw error
            for (const item of (data || []) as any[]) {
                if (!latest.has(item.scene_number)) latest.set(item.scene_number, item)
                if (item.state === 'ready' && item.result?.gcs_path && !ready.has(item.scene_number)) ready.set(item.scene_number, item)
            }
            if ((data || []).length < limit) break
        }
        return NextResponse.json({ scenes: Object.fromEntries([...latest].map(([number, item]) => [number, withStatus(item, ready.get(number))])) }, noStore)
    } catch { return response('씬 AE 작업 상태를 읽지 못했습니다.', 503) }
}

export async function POST(req: Request, { params }: { params: { projectId: string } }) {
    const id = params.projectId
    try {
        if (!uuid.test(id)) return response('프로젝트를 찾을 수 없습니다.', 404)
        const access = await project(req, id, true)
        if (access.response) return access.response
        if (!isWuxiaMovingtoon(access.data)) return response('무협웹툰 프로젝트의 씬 AE 편집 기능입니다.', 400)

        const { edits } = await req.json()
        if (!Array.isArray(edits) || !edits.length || edits.length > 300) return response('저장할 씬을 확인해 주세요.', 400)
        const revisions = new Map<number, Edit>()
        for (const edit of edits) {
            if (!Number.isSafeInteger(edit?.scene) || edit.scene < 1 || revisions.has(edit.scene)
                || typeof edit.direction !== 'string' || edit.direction.length > 3000 || (edit.base !== null && (typeof edit.base !== 'string' || !uuid.test(edit.base)))) {
                return response('씬 번호 또는 AE 지침을 확인해 주세요.', 400)
            }
            revisions.set(edit.scene, { scene: edit.scene, direction: edit.direction.trim(), base: edit.base, retry: edit.retry === true })
        }
        const [sceneRows, stored] = await Promise.all([
            db.from('std_project_scenes').select('*').eq('project_id', id).order('scene_number'),
            loadStdProjectAssets(db, id, '*', { excludeContentRevisions: true }),
        ])
        if (sceneRows.error || stored.error) return response('씬 원본과 확정 음성을 읽지 못했습니다.', 503)
        const scenes = sceneRows.data || []
        if ([...revisions.keys()].some(n => !scenes.some(s => Number(s.scene_number) === n))) return response('편집할 씬을 찾을 수 없습니다.', 404)
        const assets = withReviewedPayloadImages(access.data, stored.data || [])
        const latest = new Map<number, any>()
        for (const row of assets) {
            if (row.metadata?.kind === kind && !latest.has(Number(row.scene_number))) latest.set(Number(row.scene_number), row)
        }
        for (const edit of revisions.values()) {
            const previous = latest.get(edit.scene)
            if ((previous?.id || null) !== edit.base && previous?.metadata.direction !== edit.direction) {
                return response('새로운 AE 지침이 저장되었습니다. 갱신된 지침을 확인하고 다시 저장해 주세요.', 409)
            }
        }
        const frozen = await freezeMotionCuts(access.data, scenes, assets.filter(a => a.metadata?.kind !== kind), new Set(revisions.keys()))
        const rows = []
        for (const scene of frozen.ordered) {
            const edit = revisions.get(scene.number)!
            const previous = latest.get(scene.number)
            const source = storageSourceForAsset(frozen.audio)
            if (!source) return response('확정 음성 원본을 찾을 수 없습니다.', 400)
            const index = scenes.findIndex(s => Number(s.scene_number) === scene.number)
            const nextNumber = Number(scenes[index + 1]?.scene_number)
            const nextAsset = /전환|넘어가|디졸브|페이드|transition|dissolve/i.test(edit.direction)
                && (assets.find(a => Number(a.scene_number) === nextNumber
                    && a.asset_type === 'image' && storageSourceForAsset(a)) || wuxiaStateSource(access.data, nextNumber))
            const input = { version: 1, ae_playbook: 'wuxia_ae_playbook/v1', project: { id },
                scenes: [scene], audio: { id: frozen.audio.id, file_name: frozen.audio.file_name, metadata: {
                    sha256: frozen.audio.metadata.sha256, gcs_bucket: source.gcsBucket, gcs_path: source.gcsPath,
                } }, motion: frozen.motion, subtitles: frozen.subtitles.filter((r: any) => Number(r.scene_number) === scene.number),
                editor_direction: edit.direction,
                ...(nextAsset ? { boundary: { scene: nextNumber, asset: nextAsset } } : {}),
            }
            const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex')
            if (previous?.metadata.fingerprint === fingerprint && !(edit.retry && previous.metadata.state === 'failed')) continue
            const key = createHash('sha256').update([id, scene.number, previous?.id, fingerprint].join('/')).digest('hex')
            rows.push({
                id: [key.slice(0, 8), key.slice(8, 12), '5' + key.slice(13, 16), 'a' + key.slice(17, 20), key.slice(20, 32)].join('-'),
                project_id: id, scene_number: scene.number, asset_type: 'other', status: 'uploaded',
                file_name: 'scene-' + scene.number + '-ae.json', mime_type: 'application/json',
                metadata: { kind, state: 'queued', direction: edit.direction, fingerprint, input },
            })
        }
        if (rows.length) {
            const write = await db.from('std_project_assets').upsert(rows, { onConflict: 'id', ignoreDuplicates: true })
            if (write.error) return response('AE 지침과 작업을 저장하지 못했습니다. 다시 시도해 주세요.', 503)
        }
        return NextResponse.json({ registered: rows.map(row => row.scene_number) }, noStore)
    } catch (error) {
        return response(error instanceof Error ? error.message : '씬 AE 작업을 등록하지 못했습니다.', 400)
    }
}
