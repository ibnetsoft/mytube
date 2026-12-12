import { createHash } from 'crypto'
import { loadDeliveredSceneAudio } from './stdSceneAeDeliveryAudio'
import { supabaseAdmin as db } from '@/lib/supabaseAdmin'
import { isWuxiaMovingtoon } from '@/lib/stdWuxiaPresentation'
import { sceneAeEditingEnabled } from '@/lib/stdSceneAeEditing'
import { loadStdProjectAssets } from '@/lib/stdProjectAssets'
import { freezeMotionCuts } from '@/lib/stdMotionAutomation'
import { withReviewedPayloadImages } from '@/lib/stdReviewedPayloadImages'
import { storageSourceForAsset } from '@/lib/stdSceneMedia'
import { timedBoundarySource, wuxiaStateSource } from '@/lib/stdWuxiaNative'
import { bubbleGeometry, bubblePreset, WUXIA_BUBBLE_VERSION, type BubbleChoice } from '@/lib/stdEditorBubbles'
import { loadServerBrushOutline, loadServerInkOutline, loadServerPointCaptionOutline } from '@/lib/stdBrushGlyphsServer'
import { freezeEffectTexts, needsBrushOutline, needsInkOutline, parseEffectTexts, readSavedEffectTexts, type EffectText } from '@/lib/stdEffectText'
import { freezeSceneWhip, parseSceneWhip, sceneWhipZoom, type SceneWhip } from '@/lib/stdSceneWhip'
import { ordinaryTransitions, sceneEffectDirectionText, type StdSceneEffectDirection } from '@/lib/stdSceneEffectChoice'
import { isOutgoingEffectDirection } from '@/lib/stdEffectDuration'
import { matchingPanelReceipt } from '@/lib/stdPanelRenderReceipt'
import { FACE_EXPRESSION_DIRECTION, freezeFaceExpressionWindows, matchingFaceExpressionReceipt, parseFaceExpressionList } from './stdFaceExpression'
import { scenePanelSource } from './stdScenePanelSource'
import { freezeFaceMotion, matchingFaceMotionReceipt } from './stdFaceMotionFreeze'
import { sceneWorkOptions } from './stdSceneWorkState'
import { needsSceneRecording, prepareSceneRecording } from './stdSceneRecording'
import { sceneToolSourceProject,assertSceneToolArtwork,sceneToolMotionOutput } from './stdSceneToolSource'

export class SceneAeError extends Error {
    constructor(message: string, readonly status: number) { super(message) }
}
const kind = 'wuxia_scene_ae'
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
type Edit = { scene: number; direction?: string | null; base: string | null; retry?: boolean; draft_revision?: string | null; bubble_choices?: BubbleChoice[]; effect_texts?: EffectText[]; whip_pan?: SceneWhip | null }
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

function assertBoundarySource(asset: any) {
    const check = asset?.metadata?.wuxia_anatomy_check
    if (!check) return
    const sha = asset.metadata.sha256 || asset.metadata.reviewed_source_sha256
    if (!sha || check.source_sha256 !== sha || check.excluded || ['failed','fail','uncertain','repair_required'].includes(check.decision)
        || !(check.approval?.decision === 'passed' && check.approval.passed && check.approval.source_sha256 === sha
            || check.previous_owner_use?.job_id && check.previous_owner_use.source_sha256 === sha))
        throw new SceneAeError('화면 전환에 사용할 이웃 씬의 원화 확인이 필요합니다.', 400)
}

function panelBoundary(scene: any) {
    return scene?.scene_panel_composition ? {scene_panel_composition:scene.scene_panel_composition,
        panel_source_asset_id:scene.panel_source_asset_id,panel_composition_revision:scene.panel_composition_revision,duration:scene.end-scene.start} : {}
}
const boundaryWords=/전환|넘어가|디졸브|페이드|transition|dissolve/i

async function loadSceneAeProject(id: string, owner: string, numbers: number[]) {
    const { data: project, error } = await db.rpc('std_scene_ae_project', { p_project_id: id, p_owner: owner, p_numbers: numbers })
    if (error) throw new SceneAeError('씬 렌더용 프로젝트를 읽지 못했습니다.', 503)
    if (!project || ['canceled','cancelled'].includes(project.status)) throw new SceneAeError('프로젝트를 찾을 수 없습니다.', 404)
    return project
}

export function validatedEdits(edits: any[], render: boolean) {
    if (!Array.isArray(edits) || !edits.length || edits.length > 500) throw new SceneAeError('저장할 씬을 확인해 주세요.', 400)
    const revisions = new Map<number, Edit>()
    for (const edit of edits) {
        if (!Number.isSafeInteger(edit?.scene) || edit.scene < 1 || revisions.has(edit.scene)
            || (edit.direction !== undefined && (typeof edit.direction !== 'string' || edit.direction.length > 3000))
            || (edit.direction === undefined && edit.bubble_choices === undefined && edit.effect_texts === undefined && edit.whip_pan === undefined && !(render && (edit.retry === true || edit.request_render === true)))
            || (edit.draft_revision != null && (typeof edit.draft_revision !== 'string' || !uuid.test(edit.draft_revision))) || (edit.base !== null && (typeof edit.base !== 'string' || !uuid.test(edit.base)))) {
            throw new SceneAeError('씬 번호 또는 AE 지침을 확인해 주세요.', 400)
        }
        revisions.set(edit.scene, { scene: edit.scene, direction: edit.direction?.trim(), base: edit.base, draft_revision: edit.draft_revision, retry: edit.retry === true || edit.request_render === true,
            bubble_choices: edit.bubble_choices === undefined ? undefined : bubbleChoices(edit.bubble_choices),
            effect_texts: edit.effect_texts === undefined ? undefined : parseEffectTexts(edit.effect_texts),
            whip_pan: edit.whip_pan === undefined ? undefined : parseSceneWhip(edit.whip_pan) })
    }
    return revisions
}

export async function saveSceneAeDrafts(id: string, owner: string, edits: any[]) {
    const revisions = validatedEdits(edits, false)
    const batch = Array.from(revisions.values(), ({scene,base,draft_revision,retry,...fields}) =>
        ({scene,base,draft_revision:draft_revision || null,fields}))
    return commit(id, owner, null, 'draft', batch)
}

type SceneToolBinding={id:string;attempt:number;attempt_id:string;operation_id?:string;source_draft_revision?:string;render_direction?:string;source_choice?:'scene_image'|'air_motion_result'}
async function commitSceneAe(sourceProject: any, owner: string, revisions: Map<number, Edit>, sceneToolRequest?:SceneToolBinding) {
    const id = sourceProject.id
    const [sceneRows, stored, history] = await Promise.all([
        db.from('std_project_scenes').select('*').eq('project_id', id).order('scene_number'),
        loadStdProjectAssets(db, id, '*', { excludeContentRevisions: true, sceneAeSources: true }),
        db.rpc('std_scene_ae_history', { p_project_id: id, p_numbers: [...revisions.keys()] }),
    ])
    if (sceneRows.error || stored.error || history.error) throw new SceneAeError('씬 원본과 확정 음성을 읽지 못했습니다.', 503)
    const scenes = sceneRows.data || []
    if ([...revisions.keys()].some(n => !scenes.some(s => Number(s.scene_number) === n))) throw new SceneAeError('편집할 씬을 찾을 수 없습니다.', 404)
    const drafts = new Map<number, any>(scenes.map(s => [Number(s.scene_number), s.metadata?.scene_ae_draft]))
    const assets = withReviewedPayloadImages(sourceProject, [...(stored.data || []), ...(history.data?.motion || [])])
    const latest = new Map<number, any>((history.data?.latest || []).map((row: any) => [Number(row.scene_number), row]))
    const clearedDraftReplays = new Set<number>()
    for (const edit of revisions.values()) {
        const previous = latest.get(edit.scene)
        const draft = drafts.get(edit.scene)
        if (edit.draft_revision !== undefined && edit.draft_revision !== (draft?.revision ?? null)) {
            if (edit.draft_revision && !draft && previous) clearedDraftReplays.add(edit.scene)
            else throw new SceneAeError('저장된 씬 지시가 바뀌었습니다. 새로고침 후 다시 요청해 주세요.', 409)
        }
        if ((previous?.id || null) !== edit.base && (!previous ||
            (edit.direction !== undefined && previous.metadata.direction !== edit.direction) ||
            (edit.bubble_choices !== undefined && JSON.stringify(previous.metadata.bubble_choices || []) !== JSON.stringify(edit.bubble_choices)) ||
            (edit.effect_texts !== undefined && JSON.stringify(parseEffectTexts(previous.metadata.effect_texts || [])) !== JSON.stringify(edit.effect_texts)) ||
            (edit.whip_pan !== undefined && JSON.stringify(previous.metadata.whip_pan ?? null) !== JSON.stringify(edit.whip_pan)))) {
            throw new SceneAeError('새로운 AE 지침이 저장되었습니다. 갱신된 지침을 확인하고 다시 저장해 주세요.', 409)
        }
    }
    const wuxia = isWuxiaMovingtoon(sourceProject)
    const scope = new Set(revisions.keys())
    for (const [index,s] of scenes.entries()) {
        const number=Number(s.scene_number), edit=revisions.get(number), next=scenes[index+1]
        if(!edit || !next?.metadata?.scene_panel_composition)continue
        const picked:StdSceneEffectDirection[]=s.metadata?.scene_effect_directions||[]
        const words=edit.direction??drafts.get(number)?.direction??latest.get(number)?.metadata.direction??''
        if(picked.some(item=>item.duration_seconds!==undefined&&isOutgoingEffectDirection(item.id)) || boundaryWords.test(words+' '+sceneEffectDirectionText(picked))) scope.add(Number(next.scene_number))
    }
    const incoming = new Map<number,{ effect:string; previous:number }>()
    if (!wuxia) scenes.forEach((scene,index) => {
        const number = Number(scene.scene_number), effect = scene.metadata?.transition_effect ?? scene.transition_effect
        if (index > 0 && revisions.has(number) && effect !== 'none' && ordinaryTransitions.includes(effect)) {
            const previous = Number(scenes[index - 1].scene_number)
            incoming.set(number, {effect,previous})
            scope.add(previous)
        }
    })
    const recording = needsSceneRecording(sourceProject, assets) ? await prepareSceneRecording(db, sourceProject, scenes, assets, scope) : undefined
    let frozen = await freezeMotionCuts(sceneToolSourceProject(sourceProject,[...revisions.keys()],sceneToolRequest?.source_choice), scenes, assets, scope, recording)
    if(sceneToolRequest?.source_choice==='air_motion_result')frozen=sceneToolMotionOutput(frozen,scenes,assets,[...revisions.keys()],sceneToolRequest)
    assertSceneToolArtwork(frozen.ordered,scenes,[...revisions.keys()],sceneToolRequest?.source_choice)
    const deliveredAudio = await loadDeliveredSceneAudio(db,id,assets,frozen)
    const rows = new Map<number, any>()
    for (const scene of frozen.ordered) {
        const edit = revisions.get(scene.number)
        if (!edit) continue
        const index = scenes.findIndex(s => Number(s.scene_number) === scene.number)
        const previous = latest.get(scene.number)
        const draft = drafts.get(edit.scene)
        const direction = edit.direction ?? draft?.direction ?? previous?.metadata.direction ?? null
        const selected: StdSceneEffectDirection[] = scene.editor_effect_directions || []
        // Keep the original chat instruction, but compile only the selected
        // visual operations instead of old workflow instructions in its history.
        const renderInstruction = sceneToolRequest?.render_direction ?? direction
        const renderDirection = [renderInstruction, sceneEffectDirectionText(selected)].filter(Boolean).join('\n')
        const choices = edit.bubble_choices ?? draft?.bubble_choices ?? previous?.metadata.bubble_choices ?? []
        const subtitles = frozen.subtitles.filter((r: any) => Number(r.scene_number) === scene.number)
        const bubbles = bindEditorBubbles(choices, subtitles, scene, frozen.motion.fps)
        const texts = edit.effect_texts ?? readSavedEffectTexts(draft?.effect_texts ?? previous?.metadata.effect_texts ?? [])
        const outline = texts.some(needsBrushOutline) ? await loadServerBrushOutline().catch(() => {
            throw Error('붓글씨 모양을 준비하지 못했습니다. 잠시 후 다시 저장해 주세요.')
        }) : undefined
        const ink = texts.some(needsInkOutline) ? await loadServerInkOutline().catch(() => {
            throw Error('먹 글자 글꼴을 불러오지 못했습니다. 잠시 후 다시 저장해 주세요.')
        }) : undefined
        const captionOutline = texts.some(item => item.kind === 'point_caption') ? await loadServerPointCaptionOutline(texts).catch(() => {
            throw Error('포인트 자막 글꼴을 불러오지 못했습니다. 잠시 후 다시 저장해 주세요.')
        }) : undefined
        const typography = freezeEffectTexts(texts, scene.number, scene.end - scene.start, frozen.motion.fps, outline, ink, captionOutline, frozen.motion.aspect)
        const whip = edit.whip_pan !== undefined ? edit.whip_pan : draft?.whip_pan !== undefined ? draft.whip_pan : previous?.metadata.whip_pan ?? null
        const states = scene.wuxia_timeline?.states
        if (whip && (scene.source_kind !== 'image' || (states && (states.length !== 1 || states[0].clip))))
            throw new SceneAeError(scene.number + '씬 빠른 화면 이동은 한 장의 스틸 원화에 적용할 수 있습니다.', 400)
        const camera = whip ? freezeSceneWhip(whip,scene.number,scene.end-scene.start,frozen.motion.fps,
            sceneWhipZoom(scenes[index], wuxia)) : null
        const faceDirection = selected.find(item => item.id === FACE_EXPRESSION_DIRECTION)
        const faces = parseFaceExpressionList(faceDirection)
        let expression
        if (faces.length) {
            const art = scenePanelSource(sourceProject, scenes[index], assets)
            if (!art || art.fingerprint !== faces[0].source_fingerprint) throw Error(`${scene.number}번 씬 원화가 변경되었습니다. 얼굴 위치를 다시 지정해 주세요.`)
            const clocks = freezeFaceExpressionWindows(faces, scene.end - scene.start, frozen.motion.fps, scene.wuxia_timeline?.samples.length)
            const still = storageSourceForAsset(art.image)
            const active = storageSourceForAsset(scene.source)
            const sha = art.image.metadata.sha256 || art.image.metadata.reviewed_source_sha256 || null
            const state = states?.find((s: any) => sha && s.sha256 === sha)
            const matchingState = state && !state.anatomy_hold
                && clocks.every(clock => scene.wuxia_timeline.samples.slice(clock.start_frame, clock.end_frame)
                    .every((s: any) => s.state === state.asset_id && !s.video))
            if (scene.source_kind !== 'image' || (states ? !matchingState : !still || !active ||
                still.gcsBucket !== active.gcsBucket || still.gcsPath !== active.gcsPath)) {
                throw Error(`${scene.number}번 씬의 얼굴 표정은 지정한 스틸 원화가 유지되는 구간에 적용할 수 있습니다.`)
            }
            const cues = clocks.map(({ id, character, center, start_frame, end_frame }) => ({
                version: 1, id, character, center, start_frame, end_frame, state_id: state?.asset_id || null, source_sha256: sha,
            }))
            expression = cues.length === 1 ? cues[0] : { version: 2, cues }
        }
        const motion = freezeFaceMotion(selected, subtitles, { number: scene.number, start: scene.start, end: scene.end,
            fps: frozen.motion.fps, frames: scene.wuxia_timeline?.samples.length })
        let faceMotion
        if (motion) {
            const art = scenePanelSource(sourceProject, scenes[index], assets)
            if (!art || art.fingerprint !== motion.fingerprint)
                throw Error(`${scene.number}번 씬의 원화가 변경되었습니다. 입이나 눈을 다시 지정해 주세요.`)
            const still = storageSourceForAsset(art.image)
            const active = storageSourceForAsset(scene.source)
            const sha = art.image.metadata.sha256 || art.image.metadata.reviewed_source_sha256 || null
            const state = states?.find((candidate: any) => sha && candidate.sha256 === sha)
            const matching = state && !state.anatomy_hold && motion.cues.every(cue => cue.ranges.every(range => {
                const samples = scene.wuxia_timeline.samples.slice(range.start_frame, range.end_frame)
                return samples.length === range.end_frame - range.start_frame
                    && samples.every((sample: any) => sample.state === state.asset_id && !sample.video)
            }))
            if (scene.source_kind !== 'image'
                || (states ? !matching : !still || !active || still.gcsBucket !== active.gcsBucket || still.gcsPath !== active.gcsPath)) {
                if (scene.source_kind === 'video' || states?.some((state:any) => state.clip)) throw new SceneAeError(`${scene.number}씬에는 기존 영상이 연결되어 있어 원화에 지정한 입·눈 위치를 적용할 수 없습니다. 기존 영상을 유지할지 원화로 전환할지 선택해 주세요.`, 409)
                throw Error(`${scene.number}번 씬의 입모양과 눈 깜빡임은 지정한 스틸 원화가 유지되는 구간에 적용할 수 있습니다.`)
            }
            faceMotion = { version: 1, fps: motion.fps, cues: motion.cues, state_id: state?.asset_id || null, source_sha256: sha }
        }
        const source = storageSourceForAsset(frozen.audio)
        if (!source) throw new SceneAeError('확정 음성 원본을 찾을 수 없습니다.', 400)
        const nextNumber = Number(scenes[index + 1]?.scene_number)
        const timedTransition = selected.some(item => item.duration_seconds !== undefined && isOutgoingEffectDirection(item.id))
        const needsBoundary = timedTransition || boundaryWords.test(renderDirection)
        const nextPanel=needsBoundary && frozen.ordered.find((other:any)=>other.number===nextNumber && other.scene_panel_composition)
        const nextImage = needsBoundary && assets.find(a => Number(a.scene_number) === nextNumber
            && a.asset_type === 'image' && (wuxia && !timedTransition || ['assigned','uploaded'].includes(a.status)) && storageSourceForAsset(a))
        const nextAsset = nextPanel?.source || (needsBoundary && (timedTransition && wuxia ? timedBoundarySource(sourceProject,nextNumber,nextImage)
            : nextImage || (wuxia ? wuxiaStateSource(sourceProject,nextNumber) : null)))
        if (timedTransition && !nextAsset) throw new SceneAeError(`${scene.number}번 씬의 전환에 사용할 다음 씬 원화가 필요합니다.`, 400)
        const entry = incoming.get(scene.number)
        const priorScene = entry && frozen.ordered.find((other:any) => other.number === entry.previous)
        if (!wuxia) {
            assertBoundarySource(nextAsset)
            assertBoundarySource(priorScene?.source)
        }
        const input = { version: 1, ae_playbook: wuxia ? 'wuxia_ae_playbook/v1' : 'scene_editor_ae/v1', project: { id },
            scenes: [scene], audio: { id: frozen.audio.id, file_name: frozen.audio.file_name, metadata: {
                sha256: frozen.audio.metadata.sha256, gcs_bucket: source.gcsBucket, gcs_path: source.gcsPath,
                ...(recording ? { contract:'scene_editor_recording/v1', parent_asset_ids:recording.audio.metadata.parent_asset_ids,
                    row_timeline:recording.timeline, scene_clocks:recording.clocks } : {}),
            } }, motion: frozen.motion, subtitles,
            editor_direction: renderDirection,
            ...(sceneToolRequest ? { scene_tool_request: sceneToolRequest } : {}),
            ...(deliveredAudio.has(scene.number) ? { delivery_audio: deliveredAudio.get(scene.number) } : {}),
            ...(selected.length ? { editor_freeform_direction: renderInstruction || '' } : {}),
            ...(camera ? { editor_whip_pan: camera } : {}),
            ...(expression ? { editor_face_expression: expression } : {}),
            ...(faceMotion ? { editor_face_motion: faceMotion } : {}),
            ...(typography.length ? { editor_typography: { version: 1, items: typography } } : {}),
            ...(bubbles.length ? { editor_bubbles: { version: WUXIA_BUBBLE_VERSION, bubbles } } : {}),
            ...(nextAsset ? { boundary: { scene: nextNumber, asset: nextAsset,...panelBoundary(nextPanel) } } : {}),
            ...(entry && priorScene ? { incoming_transition:{effect:entry.effect, previous:entry.previous, asset:priorScene.source,
                kind:priorScene.source_kind, duration:priorScene.end - priorScene.start, fit:priorScene.prepared_direction.fit,...panelBoundary(priorScene)} } : {}),
        }
        const sceneOptions = sceneWorkOptions(scenes[index]?.metadata)
        const fingerprint = createHash('sha256').update(JSON.stringify({ ...input, scene_options: sceneOptions })).digest('hex')
        if (previous?.metadata.fingerprint === fingerprint) {
            let retry=edit.retry && previous.metadata.state==='failed'
            if(edit.retry && previous.metadata.state==='ready' && (scene.panel_source_asset_id || expression || faceMotion)){
                const {data,error}=await db.from('std_project_assets').select('result:metadata->result').eq('project_id',id).eq('id',previous.id).maybeSingle()
                if(error)throw new SceneAeError('이전 패널 출력 기록을 읽지 못했습니다.',503)
                retry=!matchingPanelReceipt(scene.panel_source_asset_id,scene.panel_composition_revision,data?.result)
                    || !matchingFaceExpressionReceipt(expression,data?.result)
                    || !matchingFaceMotionReceipt(faceMotion,data?.result)
            }
            if(!retry)continue
        }
        if (clearedDraftReplays.has(scene.number)) throw new SceneAeError('저장된 씬 지시가 바뀌었습니다. 새로고침 후 다시 요청해 주세요.', 409)
        const key = createHash('sha256').update([id, scene.number, previous?.id, fingerprint].join('/')).digest('hex')
        rows.set(scene.number, {
            id: [key.slice(0, 8), key.slice(8, 12), '5' + key.slice(13, 16), 'a' + key.slice(17, 20), key.slice(20, 32)].join('-'),
            project_id: id, scene_number: scene.number, asset_type: 'other', status: 'uploaded',
            file_name: 'scene-' + scene.number + '-ae.json', mime_type: 'application/json',
            metadata: { kind, state: 'queued', direction, scene_options: sceneOptions,
                ...(scene.panel_composition_revision ? {panel_composition_revision:scene.panel_composition_revision} : {}), ...(scene.panel_source_asset_id ? {panel_source_asset_id:scene.panel_source_asset_id} : {}), ...(selected.length ? {scene_effect_directions:selected} : {}), ...(choices.length ? { bubble_choices: choices } : {}),
                ...(texts.length ? { effect_texts: texts, effect_text_outline_version: 1 } : {}),
                ...(whip ? { whip_pan: whip } : {}), fingerprint, input },
        })
    }

    const batch = Array.from(revisions.keys(), scene => ({
        scene, base: latest.get(scene)?.id || null,
        draft_revision: drafts.get(scene)?.revision || null,
        ...(rows.has(scene) ? { job: rows.get(scene) } : {}),
    }))
    return commit(id, owner, sourceProject.updated_at, 'render', batch)
}

async function commit(id: string, owner: string, updatedAt: string | null, mode: string, batch: any[]) {
    const { data, error } = await db.rpc('std_commit_scene_ae_requests', {
        p_project_id: id, p_owner: owner, p_updated_at: updatedAt, p_mode: mode, p_batch: batch,
    })
    if (error || !data) throw new SceneAeError('씬 AE 요청을 저장하지 못했습니다. 다시 시도해 주세요.', 503)
    if (!data.success) {
        if (data.error === 'stale') throw new SceneAeError('작업 중 씬이 변경되었습니다. 새 설정으로 다시 시도해 주세요.', 409)
        if (data.error === 'locked') throw new SceneAeError('현재 프로젝트 상태에서는 씬 연출을 변경할 수 없습니다.', 409)
        if (data.error === 'not_found' || data.error === 'missing_scene') throw new SceneAeError('편집할 프로젝트 또는 씬을 찾을 수 없습니다.', 404)
        throw new SceneAeError('씬 및 적용할 효과 설정을 확인해 주세요.', 400)
    }
    return data
}

export async function submitSceneAe(id: string, owner: string, edits: any[], sceneToolRequest?:SceneToolBinding) {
    const revisions = validatedEdits(edits, true)
    for (let attempt = 0; ; attempt++) {
        const project = await loadSceneAeProject(id, owner, [...revisions.keys()])
        if (!sceneAeEditingEnabled(project)) {
            throw new SceneAeError('프로젝트에서 씬별 AE 편집을 켠 뒤 요청해 주세요.', 400)
        }
        try { return await commitSceneAe(project, owner, revisions, sceneToolRequest) }
        catch (e) {
            if (!(e instanceof SceneAeError && e.status === 409 && e.message.startsWith('작업 중') && attempt < 1)) throw e
        }
    }
}
