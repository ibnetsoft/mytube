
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
import { bubbleGeometry, bubblePreset, WUXIA_BUBBLE_VERSION, type BubbleChoice } from '@/lib/stdEditorBubbles'
import { loadServerBrushOutline } from '@/lib/stdBrushGlyphsServer'
import { freezeEffectTexts, needsBrushOutline, parseEffectTexts, type EffectText } from '@/lib/stdEffectText'
import { freezeSceneWhip, parseSceneWhip, type SceneWhip } from '@/lib/stdSceneWhip'
import { motionActivity } from '@/lib/stdMotionJobStatus'
import { sceneEffectDirectionText } from '@/lib/stdSceneEffectChoice'

export const dynamic = 'force-dynamic'
const kind = 'wuxia_scene_ae'
const columns = 'id,scene_number,state:metadata->>state,direction:metadata->>direction,bubble_choices:metadata->bubble_choices,effect_texts:metadata->effect_texts,whip_pan:metadata->whip_pan,effect_text_outline_version:metadata->effect_text_outline_version,fingerprint:metadata->>fingerprint,heartbeat:metadata->>heartbeat_at,current_activity:metadata->current_activity,result:metadata->result,error:metadata->>error'
const noStore = { headers: { 'Cache-Control': 'private, no-store' } }
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
type Edit = { scene: number; direction?: string | null; base: string | null; retry?: boolean; bubble_choices?: BubbleChoice[]; effect_texts?: EffectText[]; whip_pan?: SceneWhip | null }
const point = (value: unknown): value is [number, number] => Array.isArray(value) && value.length === 2
    && value.every(coordinate => typeof coordinate === 'number' && Number.isFinite(coordinate) && coordinate >= 0 && coordinate <= 1)

function bubbleChoices(raw: unknown): BubbleChoice[] {
    if (!Array.isArray(raw) || raw.length > 50) throw Error('씬의 말풍선 대사를 확인해 주세요.')
    const seen = new Set<number>()
    return raw.map(choice => {
        if (!Number.isSafeInteger(choice?.row) || choice.row < 0 || seen.has(choice.row)
            || typeof choice.text !== 'string' || !choice.text.trim() || choice.text.length > 400
            || !bubblePreset(choice.style) || !point(choice.center) || (choice.tail !== undefined && !point(choice.tail))) {
            throw Error('말풍선 모양이나 원화 위 위치를 확인해 주세요.')
        }
        seen.add(choice.row)
        return { row: choice.row, text: choice.text.trim(), style: choice.style, center: choice.center,
            ...(choice.tail ? { tail: choice.tail } : {}) }
    }).sort((a,b) => a.row-b.row)
}

function bindEditorBubbles(choices: BubbleChoice[], subtitles: any[], scene: any, fps: number) {
    const byRow = new Map(subtitles.map(row => [row.editor_row, row]))
    return choices.map(choice => {
        const row = byRow.get(choice.row)
        if (!row || row.dialogue_kind !== 'dialogue' || String(row.text).trim() !== choice.text)
            throw Error(scene.number + '씬 대사가 변경되었습니다. 현재 대사에서 말풍선을 다시 선택해 주세요.')
        const from = Math.max(0, Number(row.start) - scene.start), to = Math.min(scene.end - scene.start, Number(row.end) - scene.start)
        if (!Number.isFinite(from) || !Number.isFinite(to) || to - from < 1 / fps - 1e-7)
            throw Error(scene.number + '씬 대사의 확정 음성 구간을 확인해 주세요.')
        const preset = bubblePreset(choice.style)!
        return { row: choice.row, text: String(row.text), style: preset.id, label: preset.label,
            speaker: row.dialogue_speaker || row.editor_speaker?.name || '', start_seconds: from, end_seconds: to,
            geometry: bubbleGeometry(preset.id, choice.text, choice.center, choice.tail) }
    })
}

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
    return db.from('std_project_assets').select(columns + ',scene_effect_directions:metadata->scene_effect_directions').eq('project_id', id)
        .eq('metadata->>kind', kind).in('status', ['uploaded', 'assigned'])
}

function withStatus(row: any, previous: any) {
    return { id: row.id, direction: row.direction, state: row.state, heartbeat: row.heartbeat, scene_effect_directions: row.scene_effect_directions || [],
        bubble_choices: row.bubble_choices || [], effect_texts: row.effect_texts || [], whip_pan: row.whip_pan ?? null, effect_text_outline_version: row.effect_text_outline_version, activity: motionActivity(row), error: row.state === 'failed' || row.state === 'queued' ? row.error : null,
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
                || (edit.direction !== undefined && (typeof edit.direction !== 'string' || edit.direction.length > 3000))
                || (edit.direction === undefined && edit.bubble_choices === undefined && edit.effect_texts === undefined && edit.whip_pan === undefined && edit.retry !== true) || (edit.base !== null && (typeof edit.base !== 'string' || !uuid.test(edit.base)))) {
                return response('씬 번호 또는 AE 지침을 확인해 주세요.', 400)
            }
            revisions.set(edit.scene, { scene: edit.scene, direction: edit.direction?.trim(), base: edit.base, retry: edit.retry === true,
                bubble_choices: edit.bubble_choices === undefined ? undefined : bubbleChoices(edit.bubble_choices),
                effect_texts: edit.effect_texts === undefined ? undefined : parseEffectTexts(edit.effect_texts),
                whip_pan: edit.whip_pan === undefined ? undefined : parseSceneWhip(edit.whip_pan) })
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
            if ((previous?.id || null) !== edit.base && (!previous ||
                (edit.direction !== undefined && previous.metadata.direction !== edit.direction) ||
                (edit.bubble_choices !== undefined && JSON.stringify(previous.metadata.bubble_choices || []) !== JSON.stringify(edit.bubble_choices)) ||
                (edit.effect_texts !== undefined && JSON.stringify(previous.metadata.effect_texts || []) !== JSON.stringify(edit.effect_texts)) ||
                (edit.whip_pan !== undefined && JSON.stringify(previous.metadata.whip_pan ?? null) !== JSON.stringify(edit.whip_pan)))) {
                return response('새로운 AE 지침이 저장되었습니다. 갱신된 지침을 확인하고 다시 저장해 주세요.', 409)
            }
        }
        const frozen = await freezeMotionCuts(access.data, scenes, assets.filter(a => a.metadata?.kind !== kind), new Set(revisions.keys()))
        const rows = []
        for (const scene of frozen.ordered) {
            const edit = revisions.get(scene.number)!
            const previous = latest.get(scene.number)
            const direction = edit.direction ?? previous?.metadata.direction ?? null
            const selected = scene.editor_effect_directions || []
            const renderDirection = [direction, sceneEffectDirectionText(selected)].filter(Boolean).join('\n')
            const choices = edit.bubble_choices ?? previous?.metadata.bubble_choices ?? []
            const subtitles = frozen.subtitles.filter((r: any) => Number(r.scene_number) === scene.number)
            const bubbles = bindEditorBubbles(choices, subtitles, scene, frozen.motion.fps)
            const texts = edit.effect_texts ?? previous?.metadata.effect_texts ?? []
            const outline = texts.some(needsBrushOutline) ? await loadServerBrushOutline().catch(() => {
                throw Error('붓글씨 모양을 준비하지 못했습니다. 잠시 후 다시 저장해 주세요.')
            }) : undefined
            const typography = freezeEffectTexts(texts, scene.number, scene.end - scene.start, frozen.motion.fps, outline)
            const whip = edit.whip_pan !== undefined ? edit.whip_pan : previous?.metadata.whip_pan ?? null
            const states = scene.wuxia_timeline?.states
            if (whip && (scene.source_kind !== 'image' || (states && (states.length !== 1 || states[0].clip))))
                return response(scene.number + '씬 빠른 화면 이동은 한 장의 스틸 원화에 적용할 수 있습니다.', 400)
            const camera = whip ? freezeSceneWhip(whip,scene.number,scene.end-scene.start,frozen.motion.fps) : null
            const source = storageSourceForAsset(frozen.audio)
            if (!source) return response('확정 음성 원본을 찾을 수 없습니다.', 400)
            const index = scenes.findIndex(s => Number(s.scene_number) === scene.number)
            const nextNumber = Number(scenes[index + 1]?.scene_number)
            const nextAsset = /전환|넘어가|디졸브|페이드|transition|dissolve/i.test(renderDirection)
                && (assets.find(a => Number(a.scene_number) === nextNumber
                    && a.asset_type === 'image' && storageSourceForAsset(a)) || wuxiaStateSource(access.data, nextNumber))
            const input = { version: 1, ae_playbook: 'wuxia_ae_playbook/v1', project: { id },
                scenes: [scene], audio: { id: frozen.audio.id, file_name: frozen.audio.file_name, metadata: {
                    sha256: frozen.audio.metadata.sha256, gcs_bucket: source.gcsBucket, gcs_path: source.gcsPath,
                } }, motion: frozen.motion, subtitles,
                editor_direction: renderDirection,
                ...(camera ? { editor_whip_pan: camera } : {}),
                ...(typography.length ? { editor_typography: { version: 1, items: typography } } : {}),
                ...(bubbles.length ? { editor_bubbles: { version: WUXIA_BUBBLE_VERSION, bubbles } } : {}),
                ...(nextAsset ? { boundary: { scene: nextNumber, asset: nextAsset } } : {}),
            }
            const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex')
            if (previous?.metadata.fingerprint === fingerprint && !(edit.retry && previous.metadata.state === 'failed')) continue
            const key = createHash('sha256').update([id, scene.number, previous?.id, fingerprint].join('/')).digest('hex')
            rows.push({
                id: [key.slice(0, 8), key.slice(8, 12), '5' + key.slice(13, 16), 'a' + key.slice(17, 20), key.slice(20, 32)].join('-'),
                project_id: id, scene_number: scene.number, asset_type: 'other', status: 'uploaded',
                file_name: 'scene-' + scene.number + '-ae.json', mime_type: 'application/json',
                metadata: { kind, state: 'queued', direction, ...(selected.length ? {scene_effect_directions:selected} : {}), ...(choices.length ? { bubble_choices: choices } : {}),
                    ...(texts.length ? { effect_texts: texts, effect_text_outline_version: 1 } : {}),
                    ...(whip ? { whip_pan: whip } : {}), fingerprint, input },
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
