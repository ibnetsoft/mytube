import { freezeGeneratedSfx } from './stdGeneratedSfx'
import { correctedWuxiaPackage, isWuxiaMovingtoon, usesStandardSubtitles } from './stdWuxiaPresentation'
import { hasAmbientLoops } from './stdAmbientLoop'
import { hasWuxiaMouths } from './stdWuxiaMouth'
import { productionEngineError } from './stdProductionEnginePolicy'
import { assetMatchesContentRevision, projectContentIdentity, selectNarrationAsset, assertNarrationIdentity, renderAssetIdentity, assetContentIdentity, persistContentRevision, finalizeRecordedRenderConfig } from './stdContentIdentity'
import { isNonverbalProject, hasReadyNonverbalPlan, nonverbalStructure } from './stdNonverbal'
import { loadStdProjectAssets } from '@/lib/stdProjectAssets'
import { lipSyncEnabled, lipSyncSceneStarts, reviewedLipSyncAssets } from './stdLipSync'
import { reviewedAeMouthAssets } from './stdAeMouth'
import { comicSettingsForProject, isComicProject, isWebtoonVideoProject, selectComicMedia, comicSceneTimings } from './stdComic'
import { motionForProject, motionOutputAspect, finalRenderMethod } from './stdMotionStudio'
import { outputFormatForProject } from './stdOutputFormat'
import { selectedCoverAsset, shortsSelectedVideoScenes } from './stdShortsProduction'
import filmcraftFinalContract from './filmcraftNativeContract.json'
import { assertRecordedSceneDirections } from './stdSceneExecution'
import { subtitleGain } from './stdSpeechGain'
import { preserveAudioAnchors } from './stdAudioAnchors'
import { resolveSfxCues, sfxNeedsReview } from '@/lib/stdSfxCues'
import { audioAssetRole, backgroundWindow } from './stdAudioMix'
import { sceneMotion, sceneMotionSpeed } from './stdSceneMotion'
import { resolveSceneMedia, storageSourceForAsset } from './stdSceneMedia'
export { reviewedScenePostprocessAsset } from './stdSceneMedia'
import { templateOverlayPng } from './stdTemplateOverlayPng'
import { createHash, randomUUID } from 'crypto'
import { createClient } from '@supabase/supabase-js'
import { submissionStorageRequest } from './stdSubmissionStorage'
import { frozenRenderBundle } from './stdSubmissionPipeline'
import { supabaseAdmin } from './supabaseAdmin'
import { isStdRequiredVideoScene, isStdVideoPromptScene } from './stdPolicy'
import { nextStdRenderVersion, normalizeStdRenderHistory } from './stdRenderVersion'
import { resolveGeneratedSceneStorage, type GeneratedSceneStorage } from './stdGeneratedSceneStorage'
import {
    createGcsSignedReadUrl,
    downloadGcsObject,
    createGcsSignedUploadUrl,
    isGcsConfiguredAsync,
    gcsBucketName,
    uploadGcsBuffer,
} from './gcsStorage'

type ZipEntry = {
    path: string
    data: Buffer
}

const CRC_TABLE = (() => {
    const table = new Uint32Array(256)
    for (let n = 0; n < 256; n += 1) {
        let c = n
        for (let k = 0; k < 8; k += 1) {
            c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
        }
        table[n] = c >>> 0
    }
    return table
})()

export function stdWebPseudoProjectId(topicQueueId: any): number {
    const parsed = Number(topicQueueId)
    if (!Number.isFinite(parsed) || parsed <= 0) return 1_900_000_000
    return 1_000_000_000 + Math.floor(parsed)
}

export async function getStdProjectRenderHistory(projectId: string) {
    const { data, error } = await supabaseAdmin
        .from('remote_render_queue')
        .select('id,status,progress,message,error_message,result_file_id,result_file_name,metadata,created_at,updated_at,completed_at,render_mode,asset_file_id,asset_file_name')
        .contains('metadata', { std_web_project_id: projectId })
        .order('created_at', { ascending: false })

    if (error) throw error
    return normalizeStdRenderHistory(data || [])
}

function activeAsset(asset: any) {
    return ['uploaded', 'assigned'].includes(String(asset?.status || ''))
}

function generatedImageStorageSource(scene: any) {
    return resolveGeneratedSceneStorage(scene, 'image', gcsBucketName())
}

function generatedVideoStorageSource(scene: any) {
    return resolveGeneratedSceneStorage(scene, 'video', gcsBucketName())
}


async function storageManifestFields(storage: { bucket: string; path: string; provider?: string; gcsBucket?: string; gcsPath?: string } | null) {
    if (!storage) return {}
    const targetGcsPath = storage.gcsPath || storage.path
    const targetGcsBucket = storage.gcsBucket || storage.bucket
    let gcsSignedUrl: string | undefined
    if (targetGcsPath && (await isGcsConfiguredAsync())) {
        try {
            gcsSignedUrl = await createGcsSignedReadUrl({
                bucket: targetGcsBucket,
                objectPath: targetGcsPath,
                expiresInMinutes: 240,
            })
        } catch {
            // Signed URL generation optional
        }
    }
    return {
        storage_provider: 'gcs',
        storage_bucket: storage.bucket,
        storage_path: storage.path,
        gcs_bucket: targetGcsBucket || undefined,
        gcs_path: targetGcsPath || undefined,
        gcs_signed_url: gcsSignedUrl,
    }
}

async function downloadStorageSource(storage: { bucket: string; path: string; provider?: string; gcsBucket?: string; gcsPath?: string }) {
    const targetGcsPath = storage.gcsPath || storage.path
    const targetGcsBucket = storage.gcsBucket || storage.bucket
    if (targetGcsPath && await isGcsConfiguredAsync()) {
        try {
            return await downloadGcsObject({ bucket: targetGcsBucket, objectPath: targetGcsPath })
        } catch (gcsError: any) {
            console.warn('[stdRenderQueue] GCS download failed:', gcsError?.message)
        }
    }

    throw new Error('스토리지 파일을 GCS에서 불러오지 못했습니다.')
}

async function prepareGeneratedSceneStorage(source: GeneratedSceneStorage, kind: 'image' | 'video', sceneNumber: number, signal: AbortSignal) {
    const label = kind === 'image' ? '생성 이미지' : '생성 영상'
    const fallbackMime = kind === 'image' ? 'image/png' : 'video/mp4'
    if (source.provider === 'gcs') {
        try {
            // Check the object without downloading/re-uploading every generated image.
            const url = await createGcsSignedReadUrl({ bucket: source.bucket, objectPath: source.path })
            const response = await submissionStorageRequest(url, { headers: { Range: 'bytes=0-0' } }, signal)
            const file = { size: Number(response.headers.get('content-range')?.split('/').pop() || response.headers.get('content-length') || 0), contentType: response.headers.get('content-type') }
            if (!file.size) throw new Error('파일이 비어 있습니다.')
            return { bucket: source.bucket, path: source.path, size: file.size, contentType: file.contentType || fallbackMime }
        } catch (error: any) {
            throw new Error(`${label} ${sceneNumber}번을 GCS에서 읽을 수 없습니다: ${error?.message || 'missing file'}`)
        }
    }

    // Only genuine legacy Supabase files need migration into render storage.
    const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.any([signal, AbortSignal.timeout(30000), ...(init?.signal ? [init.signal] : [])]) }) },
    })
    const { data: file, error } = await client.storage.from(source.bucket).download(source.path)
    if (error || !file) {
        throw new Error(`${label} ${sceneNumber}번의 이전 저장 파일을 읽을 수 없습니다: ${error?.message || 'missing file'}`)
    }
    const data = Buffer.from(await file.arrayBuffer())
    const contentType = file.type || fallbackMime
    const stored = await createGcsSignedUploadUrl({ objectPath: source.path, contentType })
    await submissionStorageRequest(stored.signedUrl, { method: 'PUT', headers: { 'Content-Type': contentType, 'Cache-Control': 'private, max-age=86400', 'Content-MD5': createHash('md5').update(data).digest('base64') }, body: data }, signal)
    return { bucket: stored.bucket, path: stored.path, size: data.length, contentType }
}

export async function ensureStdGeneratedSceneAssetsArchived(project: any, scenes: any[], assets: any[]) {
    const activeAssets = Array.isArray(assets) ? [...assets] : []
    let checkedGcsConfig = false
    const preparations: Array<(signal: AbortSignal) => Promise<{ existingAsset: any; assetPayload: any }>> = []
    for (const kind of ['video', 'image'] as const) {
        for (const scene of scenes || []) {
            const sceneNumber = Number(scene?.scene_number)
            if (!Number.isFinite(sceneNumber) || sceneNumber <= 0) continue
            if (kind === 'video' && !isComicProject(project) && !isStdVideoPromptScene(sceneNumber, project)) continue
            if (kind === 'image' && isStdRequiredVideoScene(sceneNumber, project)) continue
            const matchingAssets = activeAssets.filter((asset: any) => (
                activeAsset(asset) && assetMatchesContentRevision(project, asset)
                && String(asset?.asset_type || '').toLowerCase() === kind
                && Number(asset?.scene_number) === sceneNumber
            ))
            if (matchingAssets.some(storageSourceForAsset)) continue
            const existingAsset = matchingAssets[0]
            let sourceScene = scene
            let origin = scene.metadata?.[`cowork_${kind}_asset`]?.origin_content_identity
            let source = kind === 'image' ? generatedImageStorageSource(sourceScene) : generatedVideoStorageSource(sourceScene)
            if (!source) {
                const saved = project.project_payload?.structure?.scenes?.find((item: any) => Number(item.scene_number ?? item.scene_order) === sceneNumber)
                const savedOrigin = saved?.metadata?.[`cowork_${kind}_asset`]?.origin_content_identity
                const identity = projectContentIdentity(project)
                // Only recover a snapshot source tied to this exact topic, scene and script.
                if (savedOrigin && Number(savedOrigin.origin_topic_queue_id) === Number(project.topic_queue_id)
                    && Number(savedOrigin.scene_number) === sceneNumber && savedOrigin.script_sha256 === identity.script_sha256) {
                    sourceScene = saved
                    origin = savedOrigin
                    source = kind === 'image' ? generatedImageStorageSource(sourceScene) : generatedVideoStorageSource(sourceScene)
                }
            }
            if (project.project_payload?.strict_content_identity === true &&
                (!origin || origin.script_sha256 !== projectContentIdentity(project).script_sha256)) continue
            if (!source) continue
            if (!checkedGcsConfig) {
                if (!(await isGcsConfiguredAsync())) throw new Error('GCS is not configured for generated scene asset archiving.')
                checkedGcsConfig = true
                // Bucket configuration may have just been loaded from the database.
                source = kind === 'image' ? generatedImageStorageSource(sourceScene) : generatedVideoStorageSource(sourceScene)
            }
            if (!source) continue
            const sourceToArchive = source
            preparations.push(async (signal) => {
                const stored = await prepareGeneratedSceneStorage(sourceToArchive, kind, sceneNumber, signal)
                const metadata = { ...(existingAsset?.metadata || {}) }
                // A recovered reference must not retain stale URLs to another provider.
                delete metadata.storage_public_url
                delete metadata.gcs_public_url
                delete metadata.gcs_signed_url
                delete metadata.secondary_storage_provider
                if (origin) {
                    if (Number(origin.origin_topic_queue_id) !== Number(project.topic_queue_id)) throw new Error('CONTENT_IDENTITY_MISMATCH: 생성 원본의 토픽이 다릅니다.')
                    metadata.content_identity = { ...assetContentIdentity(project, { type: kind, scene }),
                        script_sha256: origin.script_sha256, script_revision: `sha256:${origin.script_sha256}`,
                        visual_sha256: origin.visual_sha256, generation_job_id: origin.generation_job_id, origin_topic_queue_id: origin.origin_topic_queue_id }
                }
                Object.assign(metadata, {
                    storage_provider: 'gcs',
                    storage_bucket: stored.bucket,
                    storage_path: stored.path,
                    gcs_bucket: stored.bucket,
                    gcs_path: stored.path,
                    upload_mode: source.provider === 'gcs' ? 'worker_generated_gcs_reference' : 'worker_generated_gcs_archive',
                })
                const extension = mediaExtension(stored.path, stored.contentType, kind === 'image' ? '.png' : '.mp4')
                const assetPayload = {
                    scene_id: scene?.id || existingAsset?.scene_id || null,
                    scene_number: sceneNumber,
                    asset_type: kind,
                    drive_file_id: null,
                    drive_folder_id: null,
                    file_name: existingAsset?.file_name || `scene_${String(sceneNumber).padStart(3, '0')}${extension}`,
                    mime_type: stored.contentType,
                    file_size: stored.size,
                    status: 'assigned',
                    metadata,
                    updated_at: new Date().toISOString(),
                }
                return { existingAsset, assetPayload }
            })
        }
    }
    const prepared = []
    const preparationSignal = AbortSignal.timeout(90000)
    for (let offset = 0; offset < preparations.length; offset += 6) {
        preparationSignal.throwIfAborted()
        const results = await Promise.allSettled(preparations.slice(offset, offset + 6).map(prepare => prepare(preparationSignal)))
        const failed = results.find((result): result is PromiseRejectedResult => result.status === 'rejected')
        if (failed) throw failed.reason
        prepared.push(...results.map(result => (result as PromiseFulfilledResult<{ existingAsset: any; assetPayload: any }>).value))
    }
    const newAssets = []
    for (const {existingAsset, assetPayload} of prepared) {
        if (!existingAsset?.id) {
            const key = createHash('sha256').update(JSON.stringify([project.id, assetPayload.scene_number,
                assetPayload.asset_type, assetPayload.metadata.gcs_bucket, assetPayload.metadata.gcs_path,
                assetPayload.metadata.content_identity?.script_sha256 || ''])).digest('hex').slice(0, 32)
            const id = [key.slice(0,8),key.slice(8,12),key.slice(12,16),key.slice(16,20),key.slice(20)].join('-')
            newAssets.push({id,project_id:project.id,...assetPayload})
            continue
        }
        const {data,error} = await supabaseAdmin.from('std_project_assets').update(assetPayload)
            .eq('id',existingAsset.id).eq('project_id',project.id).select('*').single()
        if (error) throw new Error(error.message || 'Generated asset update failed')
        if (!data) throw new Error(`Scene ${assetPayload.scene_number} asset could not be registered`)
        activeAssets[activeAssets.indexOf(existingAsset)] = data
    }
    if (newAssets.length) {
        const ids = newAssets.map(asset => asset.id)
        const table = supabaseAdmin.from('std_project_assets')
        const {error} = await table.upsert(newAssets,{onConflict:'id',ignoreDuplicates:true})
        if (error) throw new Error(error.message || 'Generated asset registration failed')
        const {data,error:readError} = await supabaseAdmin.from('std_project_assets').select('*')
            .eq('project_id',project.id).in('id',ids)
        if (readError) throw new Error(readError.message || 'Generated asset readback failed')
        const readback = new Map((data || []).map((asset:any) => [asset.id, asset]))
        for (const expected of newAssets) {
            const saved:any = readback.get(expected.id)
            if (!saved || !activeAsset(saved) || saved.metadata?.gcs_path !== expected.metadata.gcs_path
                || saved.metadata?.gcs_bucket !== expected.metadata.gcs_bucket) {
                throw new Error(`Scene ${expected.scene_number} ${expected.asset_type} asset could not be verified`)
            }
            activeAssets.push(saved)
        }
    }
    return activeAssets
}

function isAudioAsset(asset: any) {
    const type = String(asset?.asset_type || '').toLowerCase()
    const mime = String(asset?.mime_type || '').toLowerCase()
    return type === 'audio' || mime.startsWith('audio/')
}

function mediaExtension(name: string, mimeType?: string | null, fallback = '.bin') {
    const match = String(name || '').match(/\.[a-z0-9]{1,8}$/i)
    if (match) return match[0].toLowerCase()
    const mime = String(mimeType || '').toLowerCase()
    if (mime.includes('png')) return '.png'
    if (mime.includes('jpeg') || mime.includes('jpg')) return '.jpg'
    if (mime.includes('webp')) return '.webp'
    if (mime.includes('mp4')) return '.mp4'
    if (mime.includes('quicktime')) return '.mov'
    if (mime.includes('mpeg') || mime.includes('mp3')) return '.mp3'
    if (mime.includes('wav')) return '.wav'
    return fallback
}

function clampNumber(value: any, fallback: number, min: number, max: number) {
    const parsed = Number(value)
    if (!Number.isFinite(parsed)) return fallback
    return Math.max(min, Math.min(max, parsed))
}

function buildRenderSubtitles(project: any, scenes: any[]) {
    const savedSubtitles = Array.isArray(project?.project_payload?.subtitles)
        ? project.project_payload.subtitles
        : []
    const sourceSubtitles = savedSubtitles.length > 0
        ? savedSubtitles
        : (scenes || []).map((scene: any, index: number) => ({
            start: Number(scene?.metadata?.start ?? index * 5),
            end: Number(scene?.metadata?.end ?? (index + 1) * 5),
            text: String(scene?.scene_text || '').trim(),
        }))

    return sourceSubtitles.map((subtitle: any, index: number) => {
        const start = Number(subtitle?.start ?? subtitle?.start_num ?? subtitle?.start_time ?? index * 5)
        const end = Number(subtitle?.end ?? subtitle?.end_num ?? subtitle?.end_time ?? start + 5)
        const sceneNumber = Number(subtitle?.scene_number ?? subtitle?.scene ?? subtitle?.sceneNumber)
        return {
            start: Number.isFinite(start) ? start : index * 5,
            end: Number.isFinite(end) && end > start ? end : start + 5,
            text: String(subtitle?.text || '').trim(),
            ...(subtitle?.id != null ? { id: String(subtitle.id) } : {}),
            anchor_text: String(subtitle?.text || ''),
            volume: subtitleGain(subtitle) * 100,
            dialogue_kind: subtitle.dialogue_kind === 'dialogue' ? 'dialogue' : 'narration',
            dialogue_speaker: subtitle.dialogue_speaker || null,
            ...(typeof subtitle.dialogue_override === 'boolean' ? { dialogue_override: subtitle.dialogue_override } : {}),
            ...(Number.isFinite(sceneNumber) && sceneNumber > 0 ? { scene_number: sceneNumber } : {}),
            ...(subtitle?.voice_id || subtitle?.voiceId ? { voice_id: String(subtitle.voice_id || subtitle.voiceId) } : {}),
            ...(subtitle?.voice_name || subtitle?.voiceName ? { voice_name: String(subtitle.voice_name || subtitle.voiceName) } : {}),
            ...(subtitle?.direction ? { direction: String(subtitle.direction) } : {}),
        }
    }).filter((subtitle: any) => subtitle.text)
}

function sentenceComplete(text: string) {
    return /[.!?。！？…]["'”’)\]]*$/.test(String(text || '').trim())
}

function buildWorkerTtsPlan(project: any, subtitles: any[]) {
    const settings = {
        ...(project.project_payload?.settings || {}),
        ...(project.project_payload?.render_settings || {}),
    }
    const defaultVoiceId = String(
        project.project_payload?.voice_id
        || project.progress_payload?.voice_id
        || settings.voice_id
        || ''
    ).trim()
    const speed = Number(project.project_payload?.tts_speed ?? project.progress_payload?.tts_speed ?? settings.tts_speed ?? 1.0)
    const stability = Number(settings.tts_stability ?? settings.stability ?? project.project_payload?.stability ?? 0.7)
    const similarity = Number(settings.tts_similarity_boost ?? settings.similarity_boost ?? project.project_payload?.similarity_boost ?? 0.82)
    const style = Number(settings.tts_style ?? settings.style ?? project.project_payload?.style ?? 0.18)
    const language = String(project.language || project.project_payload?.language || project.project_payload?.target_language || 'ko')
    const enabled = settings.worker_tts_enabled !== false
    if (!enabled || !defaultVoiceId || !subtitles.length) return null

    const segments: any[] = []
    for (let index = 0; index < subtitles.length; index++) {
        const subtitle = subtitles[index]
        const voiceId = String(subtitle.voice_id || defaultVoiceId).trim()
        if (!voiceId) continue
        const direction = voiceId.startsWith('gemini:') ? String(subtitle.direction || settings.voice_direction || '').trim() : ''
        const previous = segments[segments.length - 1]
        const canMerge = previous
            && previous.voice_id === voiceId
            && previous.direction === direction
            && (previous.text.length < 350 || !sentenceComplete(previous.text))
        if (canMerge) {
            previous.text += ` ${subtitle.text}`
            previous.subtitle_indices.push(index)
            previous.scene_numbers.push(subtitle.scene_number || null)
        } else {
            segments.push({
                id: `seg_${String(segments.length + 1).padStart(4, '0')}`,
                text: subtitle.text,
                voice_id: voiceId,
                direction,
                subtitle_indices: [index],
                scene_numbers: [subtitle.scene_number || null],
            })
        }
    }
    if (!segments.length) return null
    return {
        enabled: true,
        provider: 'auto',
        language,
        speed: Number.isFinite(speed) ? Math.max(0.7, Math.min(1.3, speed)) : 1.0,
        stability: Number.isFinite(stability) ? Math.max(0, Math.min(1, stability)) : 0.7,
        similarity_boost: Number.isFinite(similarity) ? Math.max(0, Math.min(1, similarity)) : 0.82,
        style: Number.isFinite(style) ? Math.max(0, Math.min(1, style)) : 0.18,
        pause_complete_ms: 260,
        pause_incomplete_ms: 0,
        segments,
    }
}

function positiveNumber(value: any): number | null {
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

function buildSceneTimingStarts(scenes: any[], subtitles: any[]) {
    const result: number[] = []
    let cursor = 0
    for (let index = 0; index < scenes.length; index++) {
        const scene = scenes[index]
        const sceneNumber = Number(scene?.scene_number ?? index + 1)
        const sceneSubtitles = (subtitles || []).filter((subtitle: any) => Number(subtitle?.scene_number) === sceneNumber)
        const subtitleStart = sceneSubtitles.length
            ? Math.min(...sceneSubtitles.map((subtitle: any) => Number(subtitle.start)).filter(Number.isFinite))
            : null
        const sceneStart = Number.isFinite(Number(subtitleStart)) ? Math.max(0, Number(subtitleStart)) : cursor
        result.push(Math.round(sceneStart * 1000) / 1000)

        const subtitleEnd = sceneSubtitles.length
            ? Math.max(...sceneSubtitles.map((subtitle: any) => Number(subtitle.end)).filter(Number.isFinite))
            : null
        const sceneDuration = positiveNumber(scene?.duration_seconds ?? scene?.target_duration ?? scene?.metadata?.duration_seconds)
        cursor = Math.max(
            sceneStart + (sceneDuration || 0),
            Number.isFinite(Number(subtitleEnd)) ? Number(subtitleEnd) : 0,
            cursor
        )
    }
    return result
}

function audioManifestPath(asset: any, prefix: string, index = 0) {
    const ext = mediaExtension(asset?.file_name, asset?.mime_type, '.mp3')
    const safeId = String(asset?.id || asset?.drive_file_id || index || 'audio').replace(/[^a-z0-9_-]/gi, '').slice(0, 48)
    const suffix = index > 0 ? `${String(index).padStart(2, '0')}_` : ''
    return `audio/${prefix}_${suffix}${safeId}${ext}`
}

function crc32(buffer: Buffer) {
    let crc = 0xffffffff
    for (const byte of buffer) {
        crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
    }
    return (crc ^ 0xffffffff) >>> 0
}

function dosDateTime(date = new Date()) {
    const year = Math.max(1980, date.getFullYear())
    const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2)
    const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
    return { dosTime, dosDate }
}

function createStoredZip(entries: ZipEntry[]) {
    const localParts: Buffer[] = []
    const centralParts: Buffer[] = []
    let offset = 0
    const { dosTime, dosDate } = dosDateTime()

    for (const entry of entries) {
        const name = Buffer.from(entry.path.replace(/\\/g, '/'), 'utf8')
        const data = entry.data
        const checksum = crc32(data)

        const local = Buffer.alloc(30)
        local.writeUInt32LE(0x04034b50, 0)
        local.writeUInt16LE(20, 4)
        local.writeUInt16LE(0x0800, 6)
        local.writeUInt16LE(0, 8)
        local.writeUInt16LE(dosTime, 10)
        local.writeUInt16LE(dosDate, 12)
        local.writeUInt32LE(checksum, 14)
        local.writeUInt32LE(data.length, 18)
        local.writeUInt32LE(data.length, 22)
        local.writeUInt16LE(name.length, 26)
        local.writeUInt16LE(0, 28)
        localParts.push(local, name, data)

        const central = Buffer.alloc(46)
        central.writeUInt32LE(0x02014b50, 0)
        central.writeUInt16LE(20, 4)
        central.writeUInt16LE(20, 6)
        central.writeUInt16LE(0x0800, 8)
        central.writeUInt16LE(0, 10)
        central.writeUInt16LE(dosTime, 12)
        central.writeUInt16LE(dosDate, 14)
        central.writeUInt32LE(checksum, 16)
        central.writeUInt32LE(data.length, 20)
        central.writeUInt32LE(data.length, 24)
        central.writeUInt16LE(name.length, 28)
        central.writeUInt16LE(0, 30)
        central.writeUInt16LE(0, 32)
        central.writeUInt16LE(0, 34)
        central.writeUInt16LE(0, 36)
        central.writeUInt32LE(0, 38)
        central.writeUInt32LE(offset, 42)
        centralParts.push(central, name)

        offset += local.length + name.length + data.length
    }

    const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(0, 4)
    end.writeUInt16LE(0, 6)
    end.writeUInt16LE(entries.length, 8)
    end.writeUInt16LE(entries.length, 10)
    end.writeUInt32LE(centralSize, 12)
    end.writeUInt32LE(offset, 16)
    end.writeUInt16LE(0, 20)

    return Buffer.concat([...localParts, ...centralParts, end])
}

async function loadBundle(projectId: string) {
    const { data: project, error: projectError } = await supabaseAdmin
        .from('std_projects')
        .select('*')
        .eq('id', projectId)
        .maybeSingle()
    if (projectError) throw projectError
    if (!project) throw new Error('Project not found')

    const [{ data: scenes, error: scenesError }, { data: assets, error: assetsError }] = await Promise.all([
        supabaseAdmin
            .from('std_project_scenes')
            .select('*')
            .eq('project_id', project.id)
            .order('scene_number', { ascending: true }),
        loadStdProjectAssets(supabaseAdmin, project.id, '*'),
    ])
    if (scenesError) throw scenesError
    if (assetsError) throw assetsError
    return { project, scenes: scenes || [], assets: assets || [] }
}

async function downloadRenderAudio(asset: any): Promise<Buffer> {
    const storage = storageSourceForAsset(asset)
    if (storage) {
        return downloadStorageSource(storage)
    }
    throw new Error('렌더용 오디오 파일의 GCS 저장 정보가 없습니다.')
}

function nonverbalTiming(project: any, scenes: any[]) {
    if (!hasReadyNonverbalPlan(project)) throw new Error('논버벌 장면 기획 검증이 필요합니다.')
    const plan = nonverbalStructure(project).scenes
    if (scenes.length !== plan.length || scenes.some((s: any, i: number) => Number(s.scene_number) !== plan[i].scene_number)) throw new Error('논버벌 장면 순서가 기획과 다릅니다.')
    let duration = 0
    const starts = plan.map((s: any) => { const start = duration; duration += s.duration_seconds; return start })
    if (duration < 60 || duration > 600) throw new Error('논버벌 영상 길이는 1~10분이어야 합니다.')
    return { starts, duration }
}
async function renderAudioAsset(project: any, scenes: any[], assets: any[]) {
    if (!isNonverbalProject(project)) return selectNarrationAsset(project, assets)
    const { duration } = nonverbalTiming(project, scenes)
    // Explicit silence supplies the renderer's audio clock without generating speech.
    const bytes = duration * 16000 * 2
    const wav = Buffer.alloc(44 + bytes)
    wav.write('RIFF', 0); wav.writeUInt32LE(36 + bytes, 4); wav.write('WAVEfmt ', 8)
    wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22)
    wav.writeUInt32LE(16000, 24); wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34)
    wav.write('data', 36); wav.writeUInt32LE(bytes, 40)
    const path = `std-projects/${project.id}/nonverbal/silence-${duration}.wav`
    await uploadGcsBuffer({ objectPath: path, data: wav, contentType: 'audio/wav' })
    return { file_name: 'nonverbal-silence.wav', mime_type: 'audio/wav', file_size: wav.length,
        metadata: { gcs_bucket: gcsBucketName(), gcs_path: path, storage_provider: 'gcs', duration_seconds: duration } }
}

async function buildLegacyRenderPackage(project: any, scenes: any[], assets: any[], pseudoProjectId: number) {
    const entries: ZipEntry[] = []
    const activeAssets = (assets || []).filter(activeAsset).filter(asset => assetMatchesContentRevision(project, asset)).map(asset => ({ ...asset, asset_type: audioAssetRole(asset) }))
    const sceneAssets = activeAssets.filter((asset: any) => ['image', 'video'].includes(String(asset.asset_type || '').toLowerCase()) && !asset.metadata?.ae_mouth_fingerprint && !asset.metadata?.lipsync_fingerprint)
    const audioAsset = await renderAudioAsset(project, scenes, activeAssets)
    const narrationIdentity = isNonverbalProject(project) ? null : assertNarrationIdentity(project, audioAsset, buildRenderSubtitles(project, scenes))

    if (!storageSourceForAsset(audioAsset)) {
        throw new Error('렌더용 오디오 파일이 없습니다. GCS 저장 정보가 필요합니다.')
    }

    const audioExt = mediaExtension(audioAsset.file_name, audioAsset.mime_type, '.mp3')
    const audioFilename = `audio_${pseudoProjectId}${audioExt}`
    entries.push({
        path: `audio/${audioFilename}`,
        data: await downloadRenderAudio(audioAsset),
    })

    const images: Array<string | null> = []
    for (const scene of scenes) {
        const sceneNumber = Number(scene.scene_number)
        const videoAsset = sceneAssets.find((item: any) =>
            Number(item.scene_number) === sceneNumber
            && String(item.asset_type || '').toLowerCase() === 'video'
        )
        const imageAsset = sceneAssets.find((item: any) =>
            Number(item.scene_number) === sceneNumber
            && String(item.asset_type || '').toLowerCase() === 'image'
        )
        const motion = comicSettingsForProject(project).panels[String(sceneNumber)]?.motion
        if ((motion === 'pan' || motion === 'still') && !imageAsset) throw new Error(`Scene ${sceneNumber} needs an image for the selected comic motion`)
        let asset = project.project_payload?.strict_content_identity === true || motionForProject(project)?.enabled ? resolveSceneMedia(project, scene, activeAssets)
            : selectComicMedia(motion === 'pan' || motion === 'still' ? 'comic' : comicSettingsForProject(project).mode, imageAsset, videoAsset)
        const sourcePath = (videoAsset || imageAsset)?.metadata?.gcs_path || (videoAsset || imageAsset)?.metadata?.storage_path
        if (project.project_payload?.submission_pipeline_version === 2 && asset?.metadata?.source_image?.object_path && asset.metadata.source_image.object_path !== sourcePath) asset = videoAsset || imageAsset
        if (asset?.metadata?.source_image?.object_path && asset.metadata.source_image.object_path !== sourcePath)
            throw Object.assign(new Error(`${sceneNumber}번 후처리 영상의 원본 자산이 현재 씬과 다릅니다.`), { code: 'CONTENT_IDENTITY_MISMATCH' })
        const assetStorage = storageSourceForAsset(asset)
        if (!assetStorage) {
            throw new Error(`Scene ${sceneNumber} media is missing from render storage`)
        }
        const ext = mediaExtension(asset.file_name, asset.mime_type, '.png')
        const filename = `scene_${String(sceneNumber).padStart(3, '0')}${ext}`
        entries.push({
            path: `images/${filename}`,
            data: await downloadStorageSource(assetStorage),
        })
        images.push(filename)
    }

    const subtitles = isNonverbalProject(project) ? [] : buildRenderSubtitles(project, scenes)
    const imageTimingStarts = isNonverbalProject(project) ? nonverbalTiming(project, scenes).starts : isComicProject(project)
        ? comicSceneTimings(scenes, subtitles).map(scene => scene.start)
        : buildSceneTimingStarts(scenes, subtitles)
    const workerTts = isNonverbalProject(project) || narrationIdentity ? null : buildWorkerTtsPlan(project, subtitles)

    const thumbnailAsset = selectedCoverAsset(project, activeAssets)
    let thumbnailFilename: string | null = null
    const thumbnailStorage = thumbnailAsset ? storageSourceForAsset(thumbnailAsset) : null
    if (thumbnailStorage) {
        const ext = mediaExtension(thumbnailAsset.file_name, thumbnailAsset.mime_type, '.png')
        thumbnailFilename = `thumbnail${ext}`
        entries.push({
            path: thumbnailFilename,
            data: await downloadStorageSource(thumbnailStorage),
        })
    }

    const renderSettings = {
        ...(project.project_payload?.structure?.render_settings?.output_format?.mode === 'shorts' ? project.project_payload.structure.render_settings : {}),
        ...(project.project_payload?.settings || {}),
        ...(project.project_payload?.render_settings || {}),
        ...(project.project_payload?.render_settings?.output_format && project.project_payload.render_settings.motion ? { motion: motionForProject(project) } : {}),
        ...(isComicProject(project) ? {comic:comicSettingsForProject(project)} : {}),
        app_mode: outputFormatForProject(project).mode,
        subtitle_bg_enabled: project.project_payload?.render_settings?.subtitle_bg_enabled
            ?? project.project_payload?.settings?.subtitle_bg_enabled
            ?? project.project_payload?.render_settings?.bg_enabled
            ?? project.project_payload?.settings?.bg_enabled
            ?? 1,
        bg_enabled: project.project_payload?.render_settings?.bg_enabled
            ?? project.project_payload?.settings?.bg_enabled
            ?? project.project_payload?.render_settings?.subtitle_bg_enabled
            ?? project.project_payload?.settings?.subtitle_bg_enabled
            ?? 1,
        subtitle_bg_color: project.project_payload?.render_settings?.subtitle_bg_color
            ?? project.project_payload?.settings?.subtitle_bg_color
            ?? project.project_payload?.render_settings?.bg_color
            ?? project.project_payload?.settings?.bg_color
            ?? '#000000',
        bg_color: project.project_payload?.render_settings?.bg_color
            ?? project.project_payload?.settings?.bg_color
            ?? project.project_payload?.render_settings?.subtitle_bg_color
            ?? project.project_payload?.settings?.subtitle_bg_color
            ?? '#000000',
        subtitle_bg_opacity: project.project_payload?.render_settings?.subtitle_bg_opacity
            ?? project.project_payload?.settings?.subtitle_bg_opacity
            ?? project.project_payload?.render_settings?.bg_opacity
            ?? project.project_payload?.settings?.bg_opacity
            ?? 0.5,
        bg_opacity: project.project_payload?.render_settings?.bg_opacity
            ?? project.project_payload?.settings?.bg_opacity
            ?? project.project_payload?.render_settings?.subtitle_bg_opacity
            ?? project.project_payload?.settings?.subtitle_bg_opacity
            ?? 0.5,
        title: project.title,
        language: project.language || 'ko',
    }

    const useSubtitles = !isNonverbalProject(project) && usesStandardSubtitles(project)
    const config = {
        project_id: pseudoProjectId,
        project_name: project.title || `Project ${pseudoProjectId}`,
        email: project.employee_email || 'unknown',
        use_subtitles: useSubtitles,
        ...(isWuxiaMovingtoon(project) ? {wuxia_ae_package: correctedWuxiaPackage(project.project_payload?.structure?.wuxia_ae_package), screen_text_mode: 'authored_wuxia_graphics'} : {}),
        resolution: '1080p',
        aspect_ratio: motionOutputAspect(project, isWebtoonVideoProject(project) ? '9:16' : '16:9'),
        speech_gain_version: 1,
        audio_filename: audioFilename,
        audio_duration: isNonverbalProject(project) ? nonverbalTiming(project, scenes).duration : narrationIdentity?.duration_seconds || project.progress_payload?.audio_duration || null,
        images,
        subtitles,
        worker_tts: workerTts,
        subtitle_sync_mode: 'preserve_subtitle_timings',
        render_settings: { ...renderSettings, ...(shortsSelectedVideoScenes(project)!==null ? {subtitle_portrait_wrap:true} : {}), subtitles_enabled: useSubtitles, scene_motion_speeds: scenes.map((scene: any) => sceneMotionSpeed(scene,shortsSelectedVideoScenes(project)!==null?'none':'zoom_in')), ...(isNonverbalProject(project) ? {timing_locked_indices: scenes.map((_: any, i: number) => i)} : {}) },
        image_timing_starts: imageTimingStarts,
        scene_numbers: scenes.map((scene: any) => Number(scene.scene_number)),
        image_effects: scenes.map((scene: any) => sceneMotion(scene,shortsSelectedVideoScenes(project)!==null?'none':'zoom_in')),
        transition_effects: scenes.map((scene: any) => isNonverbalProject(project) ? 'none' : String(scene?.metadata?.transition_effect || scene?.transition_effect || (shortsSelectedVideoScenes(project)!==null?'none':''))),
        focal_point_ys: images.map(() => 0.5),
        bg_video_url: null,
        intro_filename: null,
        template_overlay_filename: null,
        content_aspect_ratio: motionForProject(project)?.enabled || motionOutputAspect(project) === '9:16' ? motionOutputAspect(project) : null,
        ...(isComicProject(project) ? {comic:comicSettingsForProject(project)} : {}),
        app_mode: outputFormatForProject(project).mode,
        thumbnail_filename: thumbnailFilename,
        project_upload_metadata: {
            title: project.project_payload?.publish_metadata?.title || project.title,
            description: project.project_payload?.publish_metadata?.description || '',
            tags: project.project_payload?.publish_metadata?.tags || [],
            hashtags: project.project_payload?.publish_metadata?.hashtags || '',
            status: 'ready_for_upload',
        },
    }

    entries.unshift({
        path: 'config.json',
        data: Buffer.from(JSON.stringify(config, null, 4), 'utf8'),
    })

    return createStoredZip(entries)
}

async function buildGcsRenderConfig(project: any, scenes: any[], assets: any[], pseudoProjectId: number) {
    const lipAssets = isNonverbalProject(project) ? new Map<number, any>() : new Map([...(project.project_payload?.submission_pipeline_version === 2 ? [] : reviewedLipSyncAssets(project, scenes, assets)), ...reviewedAeMouthAssets(project, scenes, assets)])
    let recordedTiming = !isNonverbalProject(project) && (lipSyncEnabled(project) || Boolean(project.project_payload?.ae_mouth?.enabled))
    const activeAssets = (assets || []).filter(activeAsset).filter(asset => assetMatchesContentRevision(project, asset)).map(asset => ({ ...asset, asset_type: audioAssetRole(asset) }))
    const sceneAssets = activeAssets.filter((asset: any) => ['image', 'video'].includes(String(asset.asset_type || '').toLowerCase()) && !asset.metadata?.ae_mouth_fingerprint && !asset.metadata?.lipsync_fingerprint)
    const audioAsset = await renderAudioAsset(project, scenes, activeAssets)
    const narrationIdentity = isNonverbalProject(project) ? null : assertNarrationIdentity(project, audioAsset, buildRenderSubtitles(project, scenes))

    if (!storageSourceForAsset(audioAsset)) {
        throw new Error('렌더용 오디오 파일이 없습니다. GCS 저장 정보가 필요합니다.')
    }

    recordedTiming = recordedTiming || Boolean(narrationIdentity)
    const contentIdentity = projectContentIdentity(project)
    const manifestFiles: any[] = []
    const templateSettings = { ...project.project_payload?.settings, ...project.project_payload?.render_settings }
    const overlayPng = isNonverbalProject(project) ? null : await templateOverlayPng(templateSettings)
    let templateOverlayFilename: string | null = null
    if (overlayPng) {
        templateOverlayFilename = 'std_template_overlay.png'
        const overlayPath = `std-projects/${project.id}/template-overlays/${randomUUID()}.png`
        await uploadGcsBuffer({ objectPath: overlayPath, data: overlayPng, contentType: 'image/png' })
        manifestFiles.push({ asset_type: 'template_overlay', path: `overlays/${templateOverlayFilename}`,
            file_name: templateOverlayFilename, mime_type: 'image/png', size: overlayPng.length, sha256: createHash('sha256').update(overlayPng).digest('hex'),
            ...(await storageManifestFields({ provider: 'gcs', bucket: gcsBucketName(), path: overlayPath })) })
    }
    const audioExt = mediaExtension(audioAsset.file_name, audioAsset.mime_type, '.mp3')
    const audioFilename = `audio_${pseudoProjectId}${audioExt}`
    const audioStorage = storageSourceForAsset(audioAsset)
    manifestFiles.push({
        asset_type: 'audio',
        content_identity: { ...contentIdentity, ...narrationIdentity, asset_id: audioAsset.id, source_sha256: audioAsset.metadata?.sha256 || null },
        path: `audio/${audioFilename}`,
        file_name: audioAsset.file_name,
        mime_type: audioAsset.mime_type,
        size: audioAsset.file_size || null,
        ...(await storageManifestFields(audioStorage)),
    })

    const images: Array<string | null> = []
    for (const scene of scenes) {
        const sceneNumber = Number(scene.scene_number)
        const asset = resolveSceneMedia(project, scene, sceneAssets, lipAssets.get(sceneNumber))
        const assetStorage = storageSourceForAsset(asset)
        if (!assetStorage) {
            throw new Error(`Scene ${sceneNumber} media is missing from render storage`)
        }
        const ext = mediaExtension(asset.file_name, asset.mime_type, '.png')
        const filename = `scene_${String(sceneNumber).padStart(3, '0')}${ext}`
        images.push(filename)
        manifestFiles.push({
            asset_type: String(asset.asset_type || '').toLowerCase(),
            scene_number: sceneNumber,
            content_identity: renderAssetIdentity(project, scene, asset, audioAsset.id),
            path: `images/${filename}`,
            file_name: asset.file_name,
            mime_type: asset.mime_type,
            size: asset.file_size || null,
            ...(await storageManifestFields(assetStorage)),
        })
    }

    const subtitles = isNonverbalProject(project) ? [] : buildRenderSubtitles(project, scenes)
    const imageTimingStarts = isNonverbalProject(project) ? nonverbalTiming(project, scenes).starts : recordedTiming ? lipSyncSceneStarts(project, scenes, audioAsset) : isComicProject(project)
        ? comicSceneTimings(scenes, subtitles).map(scene => scene.start)
        : buildSceneTimingStarts(scenes, subtitles)
    const workerTts = isNonverbalProject(project) || recordedTiming ? null : buildWorkerTtsPlan(project, subtitles)

    const thumbnailAsset = selectedCoverAsset(project, activeAssets)
    let thumbnailFilename: string | null = null
    const thumbnailStorage = thumbnailAsset ? storageSourceForAsset(thumbnailAsset) : null
    if (thumbnailStorage) {
        const ext = mediaExtension(thumbnailAsset.file_name, thumbnailAsset.mime_type, '.png')
        thumbnailFilename = `thumbnail${ext}`
        manifestFiles.push({
            asset_type: 'thumbnail',
            path: thumbnailFilename,
            file_name: thumbnailAsset.file_name,
            mime_type: thumbnailAsset.mime_type,
            size: thumbnailAsset.file_size || null,
            ...(await storageManifestFields(thumbnailStorage)),
        })
    }

    let projectRenderSettings = {
        ...(project.project_payload?.settings || {}),
        ...(project.project_payload?.render_settings || {}),
    }
    const audioEffectAssets = activeAssets.filter((asset: any) => {
        const type = String(asset.asset_type || '').toLowerCase()
        return ['bgm', 'sfx'].includes(type) && storageSourceForAsset(asset)
    })
    const assetById = new Map(audioEffectAssets.map((asset: any) => [String(asset.id), asset]))
    const bgmAssetId = String(projectRenderSettings.bgm_asset_id || project.project_payload?.bgm_asset_id || '').trim()
    const bgmAsset = bgmAssetId ? assetById.get(bgmAssetId) : null
    let bgmPath = ''
    if (Number(projectRenderSettings.bgm_volume ?? 0.08) > 0 && bgmAsset) {
        bgmPath = audioManifestPath(bgmAsset, 'bgm')
        const bgmStorage = storageSourceForAsset(bgmAsset)
        manifestFiles.push({
            asset_type: 'bgm',
            path: bgmPath,
            file_name: bgmAsset.file_name || projectRenderSettings.bgm_file_name || 'library-bgm.mp3',
            mime_type: bgmAsset.mime_type || 'audio/mpeg',
            size: bgmAsset.file_size || null,
            ...(await storageManifestFields(bgmStorage)),
        })
    }

    if (!isNonverbalProject(project) && (project.project_payload?.subtitles || []).some((subtitle: any) => subtitle.restored_audio_pending)) {
        throw new Error('복구된 씬의 음성이 아직 없습니다. 음성 복구와 타이밍 확인 후 렌더링해 주세요.')
    }
    projectRenderSettings = preserveAudioAnchors(project.project_payload, { ...project.project_payload, render_settings: projectRenderSettings }).render_settings
    const savedSfxCues = Array.isArray(projectRenderSettings.sfx_cues)
        ? projectRenderSettings.sfx_cues
        : (Array.isArray(project.project_payload?.sfx_cues) ? project.project_payload.sfx_cues : [])
    const sfxCues: any[] = []
    if (savedSfxCues.some((cue: any) => sfxNeedsReview(cue, subtitles))) throw new Error('효과음의 기준 문장이 변경되거나 삭제됐습니다. 위치를 다시 확인해 주세요.')
    const resolvedCues = resolveSfxCues(savedSfxCues, subtitles)
    for (let index = 0; index < resolvedCues.length; index++) {
        const cue = resolvedCues[index]
        if (!cue || cue.enabled === false) continue
        const assetId = String(cue.asset_id || '').trim()
        const asset = assetId ? assetById.get(assetId) : null
        const libraryKey = String(cue.library_key || cue.key || '').trim()
        if (!storageSourceForAsset(asset)) {
            if (!libraryKey) continue
            sfxCues.push({
                ...cue,
                library_key: libraryKey,
                key: libraryKey,
                start: clampNumber(cue.start ?? cue.time, 0, 0, 24 * 60 * 60),
                volume_db: clampNumber(cue.volume_db, -18, -60, 12),
            })
            continue
        }
        const path = audioManifestPath(asset, 'sfx', index + 1)
        const sfxStorage = storageSourceForAsset(asset)
        manifestFiles.push({
            asset_type: 'sfx',
            scene_number: Number(cue.scene_number) || null,
            subtitle_index: Number.isFinite(Number(cue.subtitle_index)) ? Number(cue.subtitle_index) : null,
            path,
            file_name: asset.file_name,
            mime_type: asset.mime_type,
            size: asset.file_size || null,
            ...(await storageManifestFields(sfxStorage)),
        })
        sfxCues.push({
            ...cue,
            path,
            filename: path,
            key: undefined,
            start: clampNumber(cue.start ?? cue.time, 0, 0, 24 * 60 * 60),
            volume_db: clampNumber(cue.volume_db, -18, -60, 12),
        })
    }

    const renderSettings = {
        ...(project.project_payload?.structure?.render_settings?.output_format?.mode === 'shorts' ? project.project_payload.structure.render_settings : {}),
        ...projectRenderSettings,
        ...(project.project_payload?.render_settings?.output_format && project.project_payload.render_settings.motion ? { motion: motionForProject(project) } : {}),
        ...(isComicProject(project) ? {comic:comicSettingsForProject(project)} : {}),
        app_mode: outputFormatForProject(project).mode,
        subtitle_bg_enabled: project.project_payload?.render_settings?.subtitle_bg_enabled
            ?? project.project_payload?.settings?.subtitle_bg_enabled
            ?? project.project_payload?.render_settings?.bg_enabled
            ?? project.project_payload?.settings?.bg_enabled
            ?? 1,
        bg_enabled: project.project_payload?.render_settings?.bg_enabled
            ?? project.project_payload?.settings?.bg_enabled
            ?? project.project_payload?.render_settings?.subtitle_bg_enabled
            ?? project.project_payload?.settings?.subtitle_bg_enabled
            ?? 1,
        subtitle_bg_color: project.project_payload?.render_settings?.subtitle_bg_color
            ?? project.project_payload?.settings?.subtitle_bg_color
            ?? project.project_payload?.render_settings?.bg_color
            ?? project.project_payload?.settings?.bg_color
            ?? '#000000',
        bg_color: project.project_payload?.render_settings?.bg_color
            ?? project.project_payload?.settings?.bg_color
            ?? project.project_payload?.render_settings?.subtitle_bg_color
            ?? project.project_payload?.settings?.subtitle_bg_color
            ?? '#000000',
        subtitle_bg_opacity: project.project_payload?.render_settings?.subtitle_bg_opacity
            ?? project.project_payload?.settings?.subtitle_bg_opacity
            ?? project.project_payload?.render_settings?.bg_opacity
            ?? project.project_payload?.settings?.bg_opacity
            ?? 0.5,
        bg_opacity: project.project_payload?.render_settings?.bg_opacity
            ?? project.project_payload?.settings?.bg_opacity
            ?? project.project_payload?.render_settings?.subtitle_bg_opacity
            ?? project.project_payload?.settings?.subtitle_bg_opacity
            ?? 0.5,
        title: project.title,
        language: project.language || 'ko',
        ...(bgmPath ? {
            bgm_path: bgmPath,
            bgm_volume: clampNumber(projectRenderSettings.bgm_volume, 0.08, 0, 1),
            bgm_loop: projectRenderSettings.bgm_loop !== false,
            ...(() => {
                // Preserve editor numbering, including blank rows omitted from rendered captions.
                const bgmSubtitles = project.project_payload?.subtitles?.length ? project.project_payload.subtitles : subtitles
                const window = backgroundWindow(projectRenderSettings, bgmSubtitles, Number(audioAsset.metadata?.duration_seconds || Math.max(0, ...subtitles.map((row: any) => Number(row.end) || 0))))
                if (!window.valid) throw new Error('BGM scene range is invalid or missing recorded timing')
                return { bgm_start: window.start, bgm_end: window.end, bgm_fade_in: window.fadeIn, bgm_fade_out: window.fadeOut }
            })(),
        } : {}),
    }

    const useSubtitles = !isNonverbalProject(project) && usesStandardSubtitles(project)
    const finalConfig = {
        final_renderer:finalRenderMethod(project),
        ...(finalRenderMethod(project)==='filmcraft'?{final_renderer_contract:filmcraftFinalContract}:{}),
        project_id: pseudoProjectId,
        project_name: project.title || `Project ${pseudoProjectId}`,
        email: project.employee_email || 'unknown',
        use_subtitles: useSubtitles,
        ...(isWuxiaMovingtoon(project) ? {wuxia_ae_package: correctedWuxiaPackage(project.project_payload?.structure?.wuxia_ae_package), screen_text_mode: 'authored_wuxia_graphics'} : {}),
        resolution: '1080p',
        aspect_ratio: motionOutputAspect(project, isWebtoonVideoProject(project) ? '9:16' : '16:9'),
        speech_gain_version: 1,
        audio_filename: audioFilename,
        audio_duration: isNonverbalProject(project) ? nonverbalTiming(project, scenes).duration : recordedTiming
            ? narrationIdentity?.duration_seconds || Number(audioAsset.metadata.subtitle_timeline[audioAsset.metadata.subtitle_timeline.length - 1].end)
            : project.progress_payload?.audio_duration || null,
        images,
        subtitles,
        worker_tts: workerTts,
        subtitle_sync_mode: 'preserve_subtitle_timings',
        render_settings: { ...renderSettings, ...(shortsSelectedVideoScenes(project)!==null ? {subtitle_portrait_wrap:true} : {}), subtitles_enabled: useSubtitles, scene_motion_speeds: scenes.map((scene: any) => sceneMotionSpeed(scene,shortsSelectedVideoScenes(project)!==null?'none':'zoom_in')), timing_locked_indices: scenes.flatMap((s: any, i: number) => isNonverbalProject(project) || lipAssets.has(Number(s.scene_number)) ? [i] : []) },
        image_timing_starts: imageTimingStarts,
        scene_numbers: scenes.map((scene: any) => Number(scene.scene_number)),
        image_effects: scenes.map((scene: any) => sceneMotion(scene,shortsSelectedVideoScenes(project)!==null?'none':'zoom_in')),
        transition_effects: scenes.map((scene: any, i: number) => isNonverbalProject(project) || lipAssets.has(Number(scene.scene_number)) || (i > 0 && lipAssets.has(Number(scenes[i - 1].scene_number))) ? 'none' : String(scene?.metadata?.transition_effect || scene?.transition_effect || (shortsSelectedVideoScenes(project)!==null?'none':''))),
        focal_point_ys: images.map(() => 0.5),
        bg_video_url: null,
        intro_filename: null,
        template_overlay_filename: templateOverlayFilename,
        content_aspect_ratio: motionForProject(project)?.enabled || motionOutputAspect(project) === '9:16' ? motionOutputAspect(project) : null,
        ...(isComicProject(project) ? {comic:comicSettingsForProject(project)} : {}),
        app_mode: outputFormatForProject(project).mode,
        thumbnail_filename: thumbnailFilename,
        sfx_generation_plan: freezeGeneratedSfx(project, scenes, scenes.map((s:any,i:number)=>({number:Number(s.scene_number),start:imageTimingStarts?.[i],end:imageTimingStarts?.[i+1]??Number(narrationIdentity?.duration_seconds||audioAsset.metadata?.duration_seconds||Math.max(0,...subtitles.map((r:any)=>Number(r.end_num??r.end)||0)))})), sfxCues, activeAssets),
        sfx_cues: sfxCues,
        subtitle_content_identity: { ...contentIdentity, ...narrationIdentity, row_count: subtitles.length },
        asset_manifest: {
            version: 1,
            transport: 'gcs_manifest',
            files: manifestFiles,
        },
        project_upload_metadata: {
            title: project.project_payload?.publish_metadata?.title || project.title,
            description: project.project_payload?.publish_metadata?.description || '',
            tags: project.project_payload?.publish_metadata?.tags || [],
            hashtags: project.project_payload?.publish_metadata?.hashtags || '',
            status: 'ready_for_upload',
        },
    }
    const resolved = narrationIdentity ? finalizeRecordedRenderConfig(finalConfig) : finalConfig
    if (project.project_payload?.submission_pipeline_version === 2) {
        const stable = (v: any): any => Array.isArray(v) ? v.map(stable) : v && typeof v === 'object'
            ? Object.fromEntries(Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => [k, stable(v[k])])) : v
        const hash = (v: any) => createHash('sha256').update(JSON.stringify(stable(v))).digest('hex')
        const visualSettings = Object.fromEntries(Object.entries(resolved.render_settings).filter(([key]) => !key.startsWith('bgm_') && !key.startsWith('sfx_')))
        resolved.visual_recipe_sha256 = hash({ images: resolved.images, starts: resolved.image_timing_starts,
            wuxia_ae_package: resolved.wuxia_ae_package,
            final_renderer:resolved.final_renderer,final_renderer_contract:resolved.final_renderer_contract,
            subtitles: resolved.subtitles.map(({ volume, voice_id, voice_name, ...row }: any) => row),
            effects: resolved.image_effects, transitions: resolved.transition_effects, settings: visualSettings,
            duration: resolved.audio_duration, resolution: resolved.resolution, aspect: resolved.aspect_ratio,
            files: resolved.asset_manifest.files.filter((f: any) => ['image','video','template_overlay'].includes(f.asset_type))
                .map((f: any) => ({ path: f.path, source: f.content_identity?.source_sha256 || f.sha256 || f.gcs_path })) })
        resolved.audio_recipe_sha256 = hash({ audio: audioAsset.id, sha: audioAsset.metadata?.sha256,
            settings: projectRenderSettings, cues: resolved.sfx_cues })
        resolved.pipeline_version = 2
    }
    return resolved
}

export async function enqueueStdProjectRender(projectId: string, automatic?: { jobId: string; taskId: string }) {
    const { project, scenes, assets } = (automatic && await frozenRenderBundle(projectId, automatic.jobId)) || await loadBundle(projectId)
    if(hasAmbientLoops(project)||hasWuxiaMouths(project))throw new Error('보조 움직임·입모양은 통합워커의 AE 제출 경로에서 제작해 주세요. 일반 슬라이드 렌더로 생략하지 않습니다.')
    const engineError=productionEngineError(project)
    if(engineError)throw new Error(engineError)
    if (!project.topic_queue_id) throw new Error('Project has no topic_queue_id')
    if(!motionForProject(project)?.enabled)assertRecordedSceneDirections(project)

    if (automatic) {
        const receipt = await supabaseAdmin.from('remote_render_queue').select('*').eq('id', automatic.taskId).maybeSingle()
        if (receipt.error) throw receipt.error
        if (receipt.data) {
            if (receipt.data.metadata?.ae_mouth_job_id !== automatic.jobId || receipt.data.metadata?.std_web_project_id !== projectId)
                throw new Error('Automatic render receipt does not match this job')
            return receipt.data
        }
    }
    const { data: activeRows, error: activeRowsError } = await supabaseAdmin
        .from('remote_render_queue')
        .select('*')
        .contains('metadata', { std_web_project_id: project.id })
        .in('status', ['pending', 'rendering'])
        .order('created_at', { ascending: false })
    if (activeRowsError) throw activeRowsError
    const existingRow = (activeRows || [])[0]
    if (existingRow) {
        if (automatic && existingRow.metadata?.ae_mouth_job_id !== automatic.jobId)
            throw new Error('Another render is active for this project')
        return existingRow
    }

    await persistContentRevision(supabaseAdmin, project)
    const renderHistory = await getStdProjectRenderHistory(project.id)
    const renderVersion = nextStdRenderVersion(renderHistory)
    const previousRender = renderHistory[0] || null

    if (project.project_payload?.submission_pipeline_version !== 2) reviewedLipSyncAssets(project, scenes, assets)
    reviewedAeMouthAssets(project, scenes, assets)
    const pseudoProjectId = stdWebPseudoProjectId(project.topic_queue_id)
    const taskId = automatic?.taskId || randomUUID()

    const archivedAssets = await ensureStdGeneratedSceneAssetsArchived(project, scenes, assets)
    const renderConfig = {
        ...(await buildGcsRenderConfig(project, scenes, archivedAssets, pseudoProjectId)),
        render_version: renderVersion,
        content_identity: projectContentIdentity(project),
        std_web_project_id: project.id,
    }

    const configStoragePath = `std-projects/${project.id}/render-packages/${taskId}/config.json`
    const configJsonBuffer = Buffer.from(JSON.stringify(renderConfig, null, 2), 'utf8')

    let gcsConfigSignedUrl: string | undefined
    if (await isGcsConfiguredAsync()) {
        try {
            await uploadGcsBuffer({
                objectPath: configStoragePath,
                data: configJsonBuffer,
                contentType: 'application/json',
            })
            gcsConfigSignedUrl = await createGcsSignedReadUrl({
                objectPath: configStoragePath,
                expiresInMinutes: 240,
            })
        } catch (gcsErr: any) {
            console.warn('[STD RenderQueue] GCS config upload failed:', gcsErr?.message || gcsErr)
        }
    }
    if (!gcsConfigSignedUrl) {
        throw new Error('GCS config upload failed. Remote render requires a GCS signed config URL.')
    }

    const metadata = {
        final_renderer:renderConfig.final_renderer,
        final_renderer_profile:renderConfig.final_renderer_contract?.profile,
        ...(automatic ? { ae_mouth_job_id: automatic.jobId } : {}),
        ...(project.project_payload?.submission_pipeline_version === 2 ? { pipeline_version: 2, pipeline_run_id: project.progress_payload?.pipeline_run_id } : {}),
        queue_scope: 'remote_render',
        worker_platform: 'korea_render_pc',
        upload_owner: 'web_admin',
        publish_owner: 'web_admin',
        visibility_control: 'web_admin_pending',
        package_transport: 'gcs_config',
        job_stage: 'pending',
        asset_file_id: taskId,
        asset_file_name: 'config.json',
        asset_file_size: configJsonBuffer.length,
        asset_web_link: gcsConfigSignedUrl,
        config_file_id: taskId,
        config_file_name: 'config.json',
        config_file_size: configJsonBuffer.length,
        config_web_link: gcsConfigSignedUrl,
        gcs_config: {
            bucket: gcsBucketName(),
            path: configStoragePath,
            signed_url: gcsConfigSignedUrl,
        },
        storage_provider: 'gcs',
        manifest_file_count: renderConfig.asset_manifest.files.length,
        source: 'picadiri_local_app',
        std_web_project_id: project.id,
        render_version: renderVersion,
        previous_render_queue_id: previousRender?.id || null,
        topic_queue_id: project.topic_queue_id,
        content_identity: renderConfig.content_identity,
        audio_asset_id: renderConfig.asset_manifest.files.find((f: any) => f.asset_type === 'audio')?.content_identity?.asset_id,
        admin_publish_ready: false,
        admin_publish_status: 'render_pending',
    }

    const now = new Date().toISOString()
    const payload = {
        id: taskId,
        project_id: pseudoProjectId,
        project_name: project.title || `Project ${pseudoProjectId}`,
        email: project.employee_email || 'unknown',
        status: 'pending',
        progress: 0,
        message: 'GCS config manifest ready. Waiting for remote render.',
        render_mode: 'gcs_api',
        asset_file_id: taskId,
        asset_file_name: 'config.json',
        metadata,
        updated_at: now,
    }

    const { data: row, error } = await supabaseAdmin
        .from('remote_render_queue')
        .insert(payload)
        .select()
        .single()
    if (error) {
        if (automatic && error.code === '23505') {
            const receipt = await supabaseAdmin.from('remote_render_queue').select('*').eq('id', taskId).single()
            if (!receipt.error && receipt.data?.metadata?.ae_mouth_job_id === automatic.jobId && receipt.data?.metadata?.std_web_project_id === projectId) return receipt.data
        }
        throw error
    }

    await Promise.all([
        supabaseAdmin
            .from('topics_queue')
            .update({
                local_project_id: pseudoProjectId,
                progress_updated_at: now,
            })
            .eq('id', project.topic_queue_id),
        supabaseAdmin
            .from('std_projects')
            .update({
                progress_payload: {
                    ...(project.progress_payload || {}),
                    remote_task_id: taskId,
                    remote_render_queue_id: taskId,
                    remote_render_mode: 'gcs_api',
                    remote_asset_file_id: taskId,
                    remote_asset_file_name: 'config.json',
                    remote_asset_web_link: gcsConfigSignedUrl,
                    remote_render_queue_payload: payload,
                    latest_render_version: renderVersion,
                    editing_render_version: null,
                    rerender_draft: false,
                    admin_publish_status: 'render_pending',
                    submitted_to_render_queue_at: now,
                },
                updated_at: now,
            })
            .eq('id', project.id),
    ])

    return row
}
