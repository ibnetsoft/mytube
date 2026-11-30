import 'server-only'
import { createHash } from 'node:crypto'
import { supabaseAdmin } from './supabaseAdmin'
import { createGcsSignedReadUrl, downloadGcsObject, gcsBucketName, getGcsObjectMetadata, isGcsConfiguredAsync, uploadGcsBuffer } from './gcsStorage'
import { generateSceneSound, sceneSoundDuration, SceneSoundProviderError } from './stdSceneSfxProvider'

type Scene = { projectId: string; owner: string; number: number }
type Sound = { prompt: string; seconds: number; fingerprint: string; retryId?: string }
type Work = { id: string; scene_id: string; token: string }
type Pending = { state: 'processing' | 'failed'; prompt: string; duration_seconds: number; retryable: boolean; can_regenerate: boolean; retry_id: string | null; error: string | null }
type Asset = { id: string; project_id: string; scene_id: string; scene_number: number; asset_type: string; status: string; file_name: string; mime_type: string; file_size: number; created_at: string; metadata: Record<string, any> }
type State = { scene: number; can_generate: boolean; asset: Asset | null; request: Pending | null; operation?: string; work?: Work; recover?: Work & { bucket: string; stale: boolean }; release?: string }

export class SceneSfxError extends Error {
    constructor(readonly status: number, message: string) { super(message) }
}

export function sceneSfxInput(value: unknown): Sound {
    const input = value as Record<string, unknown> | null
    const prompt = typeof input?.prompt === 'string' ? input.prompt.normalize('NFC').trim() : ''
    if (!prompt || prompt.length > 2000 || prompt.includes('\u0000')) throw new SceneSfxError(400, '효과음 설명을 1~2,000자로 입력해 주세요.')
    const seconds = input?.duration_seconds === undefined ? 3 : input.duration_seconds
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 1 / 24000 || seconds > 30) {
        throw new SceneSfxError(400, '효과음 길이는 0초보다 크고 30초 이하여야 합니다.')
    }
    const fingerprint = createHash('sha256').update(JSON.stringify(['std_scene_sfx/v1', 'eleven_text_to_sound_v3', prompt, seconds])).digest('hex')
    const retryId = input?.retry_id
    if (retryId !== undefined && (typeof retryId !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(retryId))) {
        throw new SceneSfxError(400, '효과음 재생성 요청을 확인해 주세요.')
    }
    return { prompt, seconds, fingerprint, retryId: typeof retryId === 'string' ? retryId.toLowerCase() : undefined }
}

async function transition(scene: Scene, action: string, args: Record<string, unknown> = {}): Promise<State> {
    const { data, error } = await supabaseAdmin.rpc('std_scene_sfx_request', {
        p_project: scene.projectId, p_owner: scene.owner, p_scene: scene.number, p_action: action, ...args,
    })
    if (error || !data) throw new SceneSfxError(503, '씬 효과음 저장 상태를 읽지 못했습니다.')
    if (data.error === 'not_found') throw new SceneSfxError(404, '씬을 찾을 수 없습니다.')
    if (data.error === 'locked') throw new SceneSfxError(409, '현재 프로젝트 상태에서는 효과음을 생성할 수 없습니다.')
    if (data.error === 'unavailable') throw new SceneSfxError(409, '이 요청으로 만든 효과음이 프로젝트에서 삭제되거나 교체되었습니다. 새 설명으로 생성해 주세요.')
    if (data.error === 'stale') throw new SceneSfxError(409, '요청 상태가 바뀌었습니다. 씬 효과음을 다시 확인해 주세요.')
    if (data.error) throw new SceneSfxError(400, '효과음 요청을 확인해 주세요.')
    return data as State
}

function fail(scene: Scene, token: string, error: string, retryable: boolean, phase?: 'reserved' | 'processing', noUpload = false, canRegenerate = false) {
    return transition(scene, 'fail', { p_token: token, p_result: { error, retryable, phase, no_upload: noUpload, can_regenerate: canRegenerate } })
}

function objectPath(scene: Scene, work: Work) {
    return `std-projects/${scene.projectId.toLowerCase()}/scene-sfx/${work.scene_id}/${work.id}.wav`
}

function finish(scene: Scene, work: Work, bucket: string, audio: Buffer) {
    const result = { bucket, path: objectPath(scene, work), size: audio.byteLength,
        sha256: createHash('sha256').update(audio).digest('hex'), duration: sceneSoundDuration(audio) }
    return transition(scene, 'finish', { p_token: work.token, p_result: result })
}

async function reconcile(scene: Scene, previous: State) {
    if (previous.release) return fail(scene, previous.release, '요청 대기 시간이 지났습니다. 다시 생성할 수 있습니다.', true, 'reserved')
    const work = previous.recover
    if (!work?.bucket) return previous
    const object = { bucket: work.bucket, objectPath: objectPath(scene, work) }
    const badObject = () => work.stale
        ? fail(scene, work.token, '저장된 파일을 재생할 수 없습니다. 다시 생성하려면 재생성 버튼을 눌러 주세요.', false, 'processing', true, true)
        : previous
    try {
        const { size, contentType } = await getGcsObjectMetadata(object)
        if (size < 46 || size > 4 * 1024 * 1024 || contentType !== 'audio/wav') return badObject()
        const audio = await downloadGcsObject(object)
        if (audio.byteLength !== size) return badObject()
        return await finish(scene, work, work.bucket, audio)
    } catch (error) {
        if (error instanceof SceneSfxError) throw error
        if (error instanceof SceneSoundProviderError) return badObject()
        if (Number((error as { code?: number })?.code) === 404) {
            if (!work.stale) return previous
            return fail(scene, work.token, '생성 결과를 확인하지 못했습니다. 같은 요청은 중복 결제 방지를 위해 보관됩니다.', false, 'processing')
        }
        // Recoverable storage outages must never release a possibly charged provider operation.
        return previous
    }
}

async function generate(scene: Scene, sound: Sound, work: Work) {
    let storageReady = false
    try { storageReady = await isGcsConfiguredAsync() } catch { /* A provider request has not been made. */ }
    if (!storageReady) return { state: await fail(scene, work.token, '효과음 저장소 설정을 확인해 주세요.', true, 'reserved'), status: 503 }
    const bucket = gcsBucketName()
    let dispatched: State
    try {
        dispatched = await transition(scene, 'dispatch', { p_token: work.token, p_result: { bucket } })
    } catch (error) {
        // This holder has not contacted ElevenLabs. A lost RPC response is safe to settle as an uncharged failure.
        await fail(scene, work.token, '요청을 시작하지 못했습니다. 다시 생성할 수 있습니다.', true).catch(() => {})
        throw error
    }
    if (dispatched.operation !== 'dispatched') throw new SceneSfxError(409, '효과음 요청 상태를 다시 확인해 주세요.')
    let audio: Buffer
    try {
        audio = (await generateSceneSound(sound.prompt, sound.seconds)).audio
    } catch (error) {
        const known = error instanceof SceneSoundProviderError
        const retryable = known && error.retryable
        const message = known ? error.message : '효과음 생성 결과를 확인하지 못했습니다.'
        return { state: await fail(scene, work.token, message, retryable, 'processing', true, known && error.canRegenerate), status: known ? error.status : 502 }
    }
    const upload = () => uploadGcsBuffer({ bucket, objectPath: objectPath(scene, work), data: audio, contentType: 'audio/wav' })
    try {
        await upload().catch(() => upload())
        const state = await finish(scene, work, bucket, audio).catch((error) => {
            if (error instanceof SceneSfxError && error.status < 500) throw error
            return finish(scene, work, bucket, audio)
        })
        return { state, status: 200 }
    } catch (error) {
        const message = '생성된 음원의 저장을 확인하지 못했습니다. 씬을 다시 열면 저장된 파일을 확인합니다.'
        const state = await fail(scene, work.token, message, false, 'processing')
        return { state, status: error instanceof SceneSfxError ? error.status : 503 }
    }
}

async function present(state: State, status: number) {
    const a = state.asset
    const meta = a?.metadata
    let result = null
    if (a && meta) {
        const url = await createGcsSignedReadUrl({ bucket: meta.gcs_bucket, objectPath: meta.gcs_path, expiresInMinutes: 60 })
        const asset = { id: a.id, project_id: a.project_id, scene_id: a.scene_id, scene_number: a.scene_number, asset_type: a.asset_type,
            status: a.status, file_name: a.file_name, mime_type: a.mime_type, file_size: a.file_size, created_at: a.created_at, metadata: meta }
        result = { asset, asset_id: a.id, file_name: a.file_name, created_at: a.created_at, url, prompt: meta.prompt,
            duration_seconds: meta.duration_seconds, requested_duration_seconds: meta.requested_duration_seconds }
    }
    return { status, body: { scene: state.scene, can_generate: state.can_generate, result, request: state.request,
        ...(status >= 400 && state.request?.error ? { error: state.request.error } : {}) } }
}

export async function sceneSfxRequest(scene: Scene, sound?: Sound) {
    const args = sound && { p_fingerprint: sound.fingerprint, p_prompt: sound.prompt, p_seconds: sound.seconds, p_result: { retry_id: sound.retryId } }
    const initial = await transition(scene, sound ? 'claim' : 'read', args)
    let state = await reconcile(scene, initial)
    if (sound && initial.request?.state === 'processing' && state !== initial && state.request?.state !== 'processing'
        && (initial.request.prompt !== sound.prompt || initial.request.duration_seconds !== sound.seconds)) {
        state = await transition(scene, 'claim', args)
    }
    if (sound && state.work) {
        const done = await generate(scene, sound, state.work)
        return present(done.state, done.status)
    }
    const status = state.request?.state === 'processing' ? 202 : sound && state.request?.state === 'failed' ? 409 : 200
    return present(state, status)
}
