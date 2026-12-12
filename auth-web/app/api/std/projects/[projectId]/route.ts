import { withWuxiaStateClips } from '@/lib/stdWuxiaClips'
import { canRestoreTopicThumbnail, restoreTopicThumbnail } from '@/lib/stdTopicThumbnail'
import { preserveWuxiaMouthPreparation } from '@/lib/stdWuxiaMouthRefresh'
import { preserveAudioAnchors } from '@/lib/stdAudioAnchors'
import { assetMatchesContentRevision, bindProjectContent, persistContentRevision, projectContentIdentity, contentHash, speechText } from '@/lib/stdContentIdentity'
import { projectReadCacheKey, readProjectResponse, cacheProjectResponse } from '@/lib/stdProjectReadCache'
import { loadStdProjectAssets } from '@/lib/stdProjectAssets'
import { subtitleSpeechChanged } from '@/lib/stdSubtitleSpeakerProgress'
import { persistTemplateOverlay } from '@/lib/stdTemplateOverlayPng'
import { dialogueSceneIndex } from '@/lib/stdDialogueSceneIndex'
import { normalizeSubtitleFragments } from '@/lib/stdSubtitleFragments'
import { readSubtitleSaveContext, saveSubtitlePatchWithVerification } from '@/lib/stdSubtitleSaveContext'
import { preserveSubtitleScenes } from '@/lib/stdSubtitleSceneIntegrity'
import { mergeSubtitleVoices, mergeSubtitleTimings } from '@/lib/stdSubtitleVoiceMerge'
import { subtitleDeletionError } from '@/lib/stdSubtitleDeletion'
import { normalizeComicSettings, isComicProject } from '@/lib/stdComic'
import { normalizeMotionDraft } from '@/lib/stdMotionStudio'
import { canEditStdProject } from '@/lib/stdProjectEditPolicy'
import { editableThumbnailError } from '@/lib/stdThumbnailRender'
import { NextResponse } from 'next/server'
import { preserveVideoToonSettings } from '@/lib/stdVideoToon'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireStdUser } from '@/lib/stdWeb'
import { isStdVideoPromptScene } from '@/lib/stdPolicy'
import { getStdProjectRenderHistory } from '@/lib/stdRenderQueue'
import { attachStdRenderPlaybackAssets } from '@/lib/stdRenderVersion'
import { readStdFinalSceneDelivery } from '@/lib/stdFinalSceneDelivery'
import { protectCharacterReferenceUrls } from '@/lib/stdCharacterProtection'
import { sceneImageUrl } from '@/lib/stdSceneMediaUrl'
import { stripPostworkDirection } from '@/lib/stdUserWebPayload'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const CONTENT_ASSETS_BUCKET = 'content-assets'

function cleanUrl(value: any): string {
    const str = String(value || '').trim()
    if (!str || str.startsWith('blob:')) return ''
    return str
}

function jsonObject(value: any): Record<string, any> {
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
    if (typeof value !== 'string' || !value.trim()) return {}
    try {
        const parsed = JSON.parse(value)
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
    } catch {
        return {}
    }
}

function projectTopicQueueId(project: any): number | null {
    const projectPayload = jsonObject(project?.project_payload)
    const sourcePayload = jsonObject(project?.source_payload)
    const candidates = [
        project?.topic_queue_id,
        projectPayload?.topic_queue_id,
        projectPayload?.topic_id,
        sourcePayload?.id,
        sourcePayload?.topic_queue_id,
        sourcePayload?.topic_id,
    ]
    for (const candidate of candidates) {
        const topicId = Number(candidate)
        if (Number.isFinite(topicId) && topicId > 0) return Math.floor(topicId)
    }
    return null
}

function structureScenes(value: any): any[] {
    const structure = jsonObject(value)
    return Array.isArray(structure?.scenes) ? structure.scenes : []
}

function storagePublicUrl(bucket: any, objectPath: any): string {
    const path = String(objectPath || '').trim().replace(/^\/+/, '')
    if (!path) return ''
    const safeBucket = String(bucket || CONTENT_ASSETS_BUCKET).trim() || CONTENT_ASSETS_BUCKET
    const { data } = supabaseAdmin.storage.from(safeBucket).getPublicUrl(path)
    return cleanUrl(data?.publicUrl)
}

function sceneNumberOf(scene: any, fallback = 0): number {
    const value = Number(scene?.scene_number || scene?.scene_order || fallback)
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback
}

function isSupabaseStorageUrl(value: any): boolean {
    const url = cleanUrl(value)
    return url.includes('/storage/v1/object/') || url.includes('/storage/v1/render/')
}

function gcsProxyUrl(bucket: any, objectPath: any): string {
    const safeBucket = String(bucket || '').trim()
    const safePath = String(objectPath || '').trim().replace(/^\/+/, '')
    if (!safeBucket || !safePath || safePath.includes('..')) return ''
    const query = new URLSearchParams({ bucket: safeBucket, path: safePath })
    return `/api/std/assets/gcs-file?${query.toString()}`
}

function sceneSupabaseImageUrl(scene: any): string {
    const metadata = scene?.metadata || {}
    const nestedMetadata = metadata?.metadata || {}
    const coworkAsset = metadata?.cowork_image_asset || nestedMetadata?.cowork_image_asset || {}
    const canonicalUrl = sceneImageUrl(scene)
    const directUrl = cleanUrl(scene?.image_url || scene?.image)
        || cleanUrl(metadata?.image_url || metadata?.image || nestedMetadata?.image_url || nestedMetadata?.image)
    // An already-canonical GCS proxy must not become a Supabase URL for the same bucket/path.
    return (canonicalUrl.startsWith('/api/std/assets/gcs-file?') || canonicalUrl !== directUrl ? canonicalUrl : '')
        || (isSupabaseStorageUrl(directUrl) ? directUrl : '')
        || storagePublicUrl(coworkAsset?.bucket || metadata?.bucket || nestedMetadata?.bucket, coworkAsset?.object_path || metadata?.object_path || nestedMetadata?.object_path)
        || storagePublicUrl(
            metadata?.storage_bucket || nestedMetadata?.storage_bucket,
            metadata?.storage_path || metadata?.storage_object_path || nestedMetadata?.storage_path || nestedMetadata?.storage_object_path
        )
}

function sceneStorageImageUrl(scene: any): string {
    const metadata = scene?.metadata || {}
    const nestedMetadata = metadata?.metadata || {}
    return sceneSupabaseImageUrl(scene)
        || cleanUrl(scene?.image_url || scene?.image)
        || cleanUrl(metadata?.image_url || metadata?.image || nestedMetadata?.image_url || nestedMetadata?.image)
}

function sceneSupabaseVideoUrl(scene: any): string {
    const metadata = scene?.metadata || {}
    const nestedMetadata = metadata?.metadata || {}
    const coworkAsset = metadata?.cowork_video_asset || nestedMetadata?.cowork_video_asset || {}
    const directUrl = cleanUrl(scene?.video_url || scene?.video)
        || cleanUrl(metadata?.video_url || metadata?.video || nestedMetadata?.video_url || nestedMetadata?.video)
    const supabaseUrl = isSupabaseStorageUrl(directUrl) ? directUrl : ''
    return supabaseUrl
        || storagePublicUrl(
            coworkAsset?.bucket || metadata?.video_storage_bucket || nestedMetadata?.video_storage_bucket,
            coworkAsset?.object_path || metadata?.video_storage_path || metadata?.video_storage_object_path || nestedMetadata?.video_storage_path || nestedMetadata?.video_storage_object_path
        )
}

function sceneStorageVideoUrl(scene: any): string {
    const metadata = scene?.metadata || {}
    const nestedMetadata = metadata?.metadata || {}
    return sceneSupabaseVideoUrl(scene)
        || cleanUrl(scene?.video_url || scene?.video)
        || cleanUrl(metadata?.video_url || metadata?.video || nestedMetadata?.video_url || nestedMetadata?.video)
}

function sceneMediaAsset(scene: any, assetType: 'image' | 'video', assets: any[] = []) {
    const sceneId = String(scene?.id || '').trim()
    const sceneNumber = Number(scene?.scene_number || scene?.scene_order || 0)
    const candidates = (assets || []).filter((asset: any) => {
        if (String(asset?.asset_type || '').toLowerCase() !== assetType) return false
        const assetSceneId = String(asset?.scene_id || '').trim()
        if (sceneId && assetSceneId) return assetSceneId === sceneId
        return Number.isFinite(sceneNumber) && sceneNumber > 0 && Number(asset?.scene_number) === sceneNumber
    })
    // Uploading an audition/intermediate must not replace the selected final.
    // Revision filtering happens before hydration; keep the scene scope here too.
    const selectedId = String(scene?.metadata?.[`${assetType}_asset_id`] || scene?.[`${assetType}_asset_id`] || '').trim()
    return candidates.find((asset: any) => asset.id === selectedId) || candidates[0] || null
}

function assetFastMediaUrl(asset: any): string {
    const metadata = asset?.metadata || {}
    const nestedMetadata = metadata?.metadata || {}

    // 1차: GCS 서명 URL 또는 직접 공용 CDN URL
    const gcsUrl = cleanUrl(
        metadata?.gcs_signed_url
        || nestedMetadata?.gcs_signed_url
        || metadata?.gcs_public_url
        || nestedMetadata?.gcs_public_url
    )
    if (gcsUrl) return gcsUrl

    // 2차: Supabase Storage 직접 공용 CDN URL (기존 프로젝트 100% 폴백)
    const storagePublic = cleanUrl(
        metadata?.storage_public_url
        || nestedMetadata?.storage_public_url
    )

    const provider = String(metadata?.storage_provider || nestedMetadata?.storage_provider || '').trim().toLowerCase()
    const gcsPath = String(metadata?.gcs_path || nestedMetadata?.gcs_path || (provider === 'gcs' ? metadata?.storage_path || nestedMetadata?.storage_path : '') || '').trim()
    const gcsBucket = String(metadata?.gcs_bucket || nestedMetadata?.gcs_bucket || (provider === 'gcs' ? metadata?.storage_bucket || nestedMetadata?.storage_bucket : '') || '').trim()
    const gcsProxy = gcsProxyUrl(gcsBucket, gcsPath)
    if (gcsProxy) return gcsProxy

    if (storagePublic) {
        const canonicalStorageUrl = sceneImageUrl({ image_url: storagePublic, metadata })
        if (canonicalStorageUrl) return canonicalStorageUrl
    }

    // 3차: Supabase bucket/path 기반 공용 URL 동적 생성
    return storagePublicUrl(
        metadata?.storage_bucket || nestedMetadata?.storage_bucket,
        metadata?.storage_path || metadata?.storage_object_path || nestedMetadata?.storage_path || nestedMetadata?.storage_object_path
    )
}

function hydrateSceneMedia(scene: any, assets: any[] = [], sourceScene?: any) {
    const imageAsset = sceneMediaAsset(scene, 'image', assets)
    const videoAsset = sceneMediaAsset(scene, 'video', assets)
    const imageUrl = assetFastMediaUrl(imageAsset)
        || sceneSupabaseImageUrl(scene)
        || sceneSupabaseImageUrl(sourceScene)
        || sceneStorageImageUrl(scene)
        || sceneStorageImageUrl(sourceScene)
    const videoUrl = assetFastMediaUrl(videoAsset)
        || sceneSupabaseVideoUrl(scene)
        || sceneSupabaseVideoUrl(sourceScene)
        || sceneStorageVideoUrl(scene)
        || sceneStorageVideoUrl(sourceScene)
    return {
        ...scene,
        metadata: {
            ...(scene?.metadata || {}),
            ...(imageAsset?.id ? { image_asset_id: imageAsset.id } : {}),
            ...(videoAsset?.id ? { video_asset_id: videoAsset.id } : {}),
        },
        ...(imageUrl ? { image_url: imageUrl } : {}),
        ...(videoUrl ? { video_url: videoUrl } : {}),
    }
}

function payloadScenes(project: any): any[] {
    const payload = project?.project_payload || {}
    const structureScenes = Array.isArray(payload?.structure?.scenes) ? payload.structure.scenes : []
    const scenes = Array.isArray(payload?.scenes) ? payload.scenes : []
    return [...structureScenes, ...scenes]
}

function findSceneByNumber(scenes: any[], sceneNumber: number) {
    return (scenes || []).find((scene: any, index: number) => {
        const candidate = Number(scene?.scene_number || scene?.scene_order || index + 1)
        return candidate === sceneNumber
    })
}

function withoutSceneMedia(scene: any): any {
    if (!scene || typeof scene !== 'object' || Array.isArray(scene)) return {}
    const result = { ...scene }
    for (const key of ['image_url', 'image', 'video_url', 'video', 'image_asset_id', 'video_asset_id',
        'cowork_image_asset', 'cowork_video_asset', 'storage_bucket', 'storage_path', 'storage_object_path',
        'video_storage_bucket', 'video_storage_path', 'video_storage_object_path', 'gcs_bucket', 'gcs_path',
        'bucket', 'object_path', 'gcs_public_url', 'gcs_signed_url', 'storage_public_url']) delete result[key]
    if (result.metadata && typeof result.metadata === 'object') result.metadata = withoutSceneMedia(result.metadata)
    return result
}

function firstScript(...values: any[]): string {
    return values.map(value => String(value || '').trim()).find(Boolean) || ''
}

async function resolveOriginalWorkerScript(project: any): Promise<string> {
    const sourceScript = firstScript(
        project?.source_payload?.pregenerated_script,
        project?.source_payload?.script,
        project?.source_payload?.full_script,
    )
    if (sourceScript) return sourceScript

    const topicQueueId = Number(project?.topic_queue_id)
    if (Number.isFinite(topicQueueId) && topicQueueId > 0) {
        const { data: topic } = await supabaseAdmin
            .from('topics_queue')
            .select('pregenerated_script')
            .eq('id', topicQueueId)
            .maybeSingle()
        const topicScript = firstScript(topic?.pregenerated_script)
        if (topicScript) return topicScript
    }

    return firstScript(
        project?.project_payload?.original_worker_script,
        project?.project_payload?.pregenerated_script,
    )
}

export async function GET(req: Request, { params }: { params: { projectId: string } }) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response

    const url = new URL(req.url)
    const impersonateTarget = (req.headers.get('x-impersonate-email') || url.searchParams.get('impersonate') || url.searchParams.get('email') || '').trim().toLowerCase()
    const fingerprint = async () => {
        const { data, error } = await supabaseAdmin.rpc('std_project_read_fingerprint', { p_project_id: params.projectId })
        if (error) throw new Error(error.message)
        return data
    }
    let initialVersion: any
    try { initialVersion = await fingerprint() }
    catch { return NextResponse.json({ error: 'Project version unavailable' }, { status: 503 }) }
    const requesterEmail = String(auth.requester.email || '').toLowerCase()
    if (!initialVersion || (!requesterEmail.startsWith('admin') && !requesterEmail.startsWith('worker') && requesterEmail !== String(initialVersion.employee_email || '').toLowerCase())) {
        return new NextResponse(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
    }
    const etag = `"std-read-v7-${initialVersion.version}"`
    const readHeaders = { 'Cache-Control': 'private, no-cache', ETag: etag, Vary: 'Authorization, x-impersonate-email' }
    const forceRefresh = req.headers.get('x-std-refresh') === '1'
    if (!forceRefresh && req.headers.get('if-none-match') === etag) return new NextResponse(null, { status: 304, headers: readHeaders })
    const cacheKey = projectReadCacheKey(requesterEmail, params.projectId, initialVersion.version)
    if (!forceRefresh) {
        const cached = await readProjectResponse(cacheKey)
        if (cached) return NextResponse.json(stripPostworkDirection(cached), { headers: readHeaders })
    }
    let { data: project, error } = await supabaseAdmin.rpc('std_user_web_project', { p_id: params.projectId })

    if (error) return NextResponse.json({ success: false, error: error.message }, { status: 500 })
    if (!project) {
        return new NextResponse(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
    }

    // Older claims copied only the background. Recover the editable package without
    // writing a stale full payload over concurrent audio/subtitle/thumbnail edits.
    project = restoreTopicThumbnail(project)
    if (canRestoreTopicThumbnail(project) && projectTopicQueueId(project)) {
        const { data: thumbnailTopic, error: thumbnailError } = await supabaseAdmin.from('topics_queue')
            .select('id,progress_payload:progress_payload->thumbnail_design,thumbnail_url:progress_payload->>thumbnail_url,thumbnail_bg_url:progress_payload->>thumbnail_bg_url,thumbnail_completed:progress_payload->thumbnail_completed,structure_design:pregenerated_structure->thumbnail_design')
            .eq('id', projectTopicQueueId(project)).maybeSingle()
        if (thumbnailError) return NextResponse.json({ error: '썸네일 복원 정보를 불러오지 못했습니다. 다시 열어 주세요.' }, { status: 503 })
        if (thumbnailTopic) project = restoreTopicThumbnail(project, {
            id: thumbnailTopic.id,
            progress_payload: { thumbnail_design: thumbnailTopic.progress_payload, thumbnail_url: thumbnailTopic.thumbnail_url,
                thumbnail_bg_url: thumbnailTopic.thumbnail_bg_url, thumbnail_completed: thumbnailTopic.thumbnail_completed },
            pregenerated_structure: { thumbnail_design: thumbnailTopic.structure_design },
        })
    }

    const originalWorkerScript = await resolveOriginalWorkerScript(project)
    if (originalWorkerScript) {
        project = {
            ...project,
            project_payload: {
                ...(project.project_payload || {}),
                original_worker_script: originalWorkerScript,
            },
        }
    }

    const [{ data: scenes, error: scenesError }, { data: assets, error: assetsError }] = await Promise.all([
        supabaseAdmin
            .from('std_project_scenes')
            .select('id,project_id,scene_number,scene_title,scene_text,image_prompt,video_prompt,asset_status,metadata,created_at,updated_at')
            .eq('project_id', project.id)
            .order('scene_number', { ascending: true }),
        loadStdProjectAssets(supabaseAdmin, project.id, 'id,project_id,scene_id,scene_number,asset_type,drive_file_id,drive_folder_id,file_name,mime_type,file_size,status,metadata,created_at,updated_at', { excludeContentRevisions: true }),
    ])

    if (scenesError) return NextResponse.json({ success: false, error: scenesError.message }, { status: 500 })
    if (assetsError) return NextResponse.json({ success: false, error: assetsError.message }, { status: 500 })

    const sourceSceneByNumber = new Map<number, any>()
    const sourcePayload = jsonObject(project?.source_payload)
    for (const [index, scene] of structureScenes(sourcePayload?.pregenerated_structure).entries()) {
        sourceSceneByNumber.set(sceneNumberOf(scene, index + 1), scene)
    }

    const topicQueueId = projectTopicQueueId(project)
    if (topicQueueId && project.project_payload?.strict_content_identity !== true) {
        const { data: topicStructure } = await supabaseAdmin.rpc('std_user_web_topic_structure', { p_id: topicQueueId })
        for (const [index, scene] of structureScenes(topicStructure).entries()) {
            sourceSceneByNumber.set(sceneNumberOf(scene, index + 1), scene)
        }
    }

    let renderHistory: any[] = []
    try {
        renderHistory = await getStdProjectRenderHistory(project.id)
    } catch (renderHistoryError: any) {
        console.warn('[STD Project] render history unavailable:', renderHistoryError?.message)
    }

    // Resolve private media on demand through the authorized asset reader. Signing every
    // historical TTS/image/video object here delays the entire project response.
    const enrichedAssets = (assets || []).filter((asset: any) => !['content_revision', 'content_revision_backup', 'final_scene_delivery', 'wuxia_scene_ae'].includes(asset?.metadata?.kind)
        && assetMatchesContentRevision(project, asset)).map((asset: any) => {
        const metadata = asset?.metadata || {}
        const storageBucket = metadata?.storage_bucket || CONTENT_ASSETS_BUCKET
        const storagePath = metadata?.storage_path
        const publicUrl = metadata?.storage_public_url || storagePublicUrl(storageBucket, storagePath)

        return {
            ...asset,
            metadata: {
                ...metadata,
                ...(publicUrl ? { storage_public_url: publicUrl } : {}),
            },
        }
    })

    project = withWuxiaStateClips(project, enrichedAssets)

    const subtitlePayload = project.project_payload || {}
    if (Array.isArray(subtitlePayload.subtitles) && (subtitlePayload.subtitles.length > 0
        || (Array.isArray(subtitlePayload.subtitle_editor_snapshot) && subtitlePayload.subtitle_editor_snapshot.length > 0))) {
        const normalizedRows = normalizeSubtitleFragments(subtitlePayload.subtitles, 20, { punctuationOnly: true })
        const editorSnapshot = Array.isArray(subtitlePayload.subtitle_editor_snapshot)
            ? subtitlePayload.subtitle_editor_snapshot : normalizedRows
        const repaired = preserveSubtitleScenes(normalizedRows, editorSnapshot,
            [...(subtitlePayload.structure?.scenes || subtitlePayload.scenes || []), ...(scenes || [])],
            subtitlePayload.deleted_subtitle_scene_numbers || [])
        if (JSON.stringify(repaired.subtitles) !== JSON.stringify(subtitlePayload.subtitles)) {
            const repairedPayload = { ...subtitlePayload, subtitles: repaired.subtitles,
                subtitle_editor_snapshot: repaired.subtitles }
            const { data: repairedProject, error: repairError } = await supabaseAdmin.rpc('std_save_subtitle_patch', {
                p_project_id: project.id, p_updated_at: project.updated_at, p_status: project.status,
                p_payload: { subtitles: repaired.subtitles, subtitle_editor_snapshot: repaired.subtitles },
                p_progress: {}, p_revisions: [],
            })
            if (repairError) return NextResponse.json({ success: false, error: repairError.message }, { status: 503 })
            if (!repairedProject) return NextResponse.json({ success: false, error: '프로젝트가 변경됐습니다. 다시 열어 주세요.' }, { status: 409 })
            project = { ...project, updated_at: repairedProject.updated_at, project_payload: repairedPayload }
        }
    }

    const protectedProject = {
        ...project,
        project_payload: protectCharacterReferenceUrls(project.project_payload, project.id),
        source_payload: protectCharacterReferenceUrls(project.source_payload, project.id),
        progress_payload: protectCharacterReferenceUrls(project.progress_payload, project.id),
    }

    const renderHistoryWithAssets = attachStdRenderPlaybackAssets(renderHistory, assets || [])
    const responsePayload = stripPostworkDirection({
        success: true,
        project: protectedProject,
        scenes: (scenes || []).map((scene, index) => hydrateSceneMedia(
            scene,
            enrichedAssets,
            project.project_payload?.strict_content_identity === true ? undefined : sourceSceneByNumber.get(sceneNumberOf(scene, index + 1))
        )),
        assets: enrichedAssets,
        render_history: renderHistoryWithAssets,
        final_scene_delivery: readStdFinalSceneDelivery(assets || [], renderHistoryWithAssets),
    })
    // Do not label a response with a version that changed while assembling it.
    const finalVersion = await fingerprint().catch(() => null)
    if (finalVersion?.version === initialVersion.version) {
        await cacheProjectResponse(cacheKey, responsePayload)
        return NextResponse.json(responsePayload, { headers: readHeaders })
    }
    return NextResponse.json(responsePayload, { headers: { "Cache-Control": "no-store" } })
}

export async function PATCH(req: Request, { params }: { params: { projectId: string } }) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response
    const url = new URL(req.url)
    const impersonateTarget = (req.headers.get('x-impersonate-email') || url.searchParams.get('impersonate') || url.searchParams.get('email') || '').trim().toLowerCase()

    let body: any
    try {
        body = await req.json()
    } catch {
        return NextResponse.json({ success: false, error: 'Invalid JSON' }, { status: 400 })
    }

    // Thumbnail confirmation has a small, complete patch. Do not fetch and
    // send the multi-megabyte project payload back to PostgREST unchanged.
    const thumbPayload = body?.project_payload
    const thumbProgress = body?.progress_payload
    const compactThumbnailSave = !impersonateTarget && thumbPayload && typeof thumbPayload === 'object' && !Array.isArray(thumbPayload)
        && thumbProgress && typeof thumbProgress === 'object' && !Array.isArray(thumbProgress)
        && thumbPayload.thumbnail_design && thumbProgress.thumbnail_completed === true
        && Object.keys(body).every(key => ['project_payload', 'progress_payload'].includes(key))
        && Object.keys(thumbPayload).every(key => ['thumbnail_bg_url', 'thumbnail_url', 'thumbnail_design'].includes(key))
        && Object.keys(thumbProgress).every(key => ['thumbnail_completed', 'thumbnail_render_status', 'thumbnail_url', 'thumbnail_confirmed_at'].includes(key))
    if (compactThumbnailSave) {
        const { data: context, error: contextError } = await supabaseAdmin.from('std_projects')
            .select('id,employee_email,status,updated_at').eq('id', params.projectId)
            .eq('employee_email', auth.requester.email).maybeSingle()
        if (contextError) return NextResponse.json({ success: false, error: 'Project data temporarily unavailable. Please retry.' }, { status: 503 })
        if (!context) return NextResponse.json({ success: false, error: 'Project not found' }, { status: 404 })
        if (!canEditStdProject(context.status, body)) return NextResponse.json({ success: false, error: 'Project is not editable' }, { status: 409 })
        const validationError = editableThumbnailError(thumbPayload.thumbnail_design, thumbPayload.thumbnail_url || thumbProgress.thumbnail_url, true)
        if (validationError) return NextResponse.json({ success: false, error: validationError }, { status: 400 })
        const { data: updated, error: saveError } = await supabaseAdmin.rpc('std_save_thumbnail_patch', {
            p_project_id: context.id, p_updated_at: context.updated_at, p_status: context.status,
            p_payload: thumbPayload, p_progress: thumbProgress,
        })
        if (saveError) {
            console.error('[STD thumbnail save] write failed', { projectId: context.id, code: saveError.code })
            return NextResponse.json({ success: false, error: '썸네일 저장을 확인하지 못했습니다. 편집 화면을 유지하고 다시 시도해 주세요.' }, { status: 503 })
        }
        if (!updated) return NextResponse.json({ success: false, error: 'Project changed while saving; please retry.' }, { status: 409 })
        return NextResponse.json({ success: true, project: updated, project_partial: true, scenes: null })
    }

    const compactSubtitleSave = body?.render_settings_scope === 'subtitle'
        && Array.isArray(body?.project_payload?.subtitles)
        && Object.keys(body.project_payload).every(key => ['subtitles', 'subtitles_saved', 'render_settings'].includes(key))
        && Object.keys(body.progress_payload || {}).every(key => ['subtitles_saved', 'subtitles_completed', 'subtitle_tts_completed', 'subtitle_tts_completed_at'].includes(key))
        && Object.keys(body).every(key => ['render_settings_scope', 'project_payload', 'progress_payload', 'deleted_subtitle_scene_numbers', 'deleted_subtitle_row_keys', 'subtitle_voice_base'].includes(key))
    let { data: project, error: projectError } = compactSubtitleSave
        ? await readSubtitleSaveContext(() => supabaseAdmin.rpc('std_subtitle_save_context', { p_project_id: params.projectId }))
        : await supabaseAdmin
        .from('std_projects')
        .select('*')
        .eq('id', params.projectId)
        .eq('employee_email', auth.requester.email)
        .maybeSingle()
    if (compactSubtitleSave && project && String(project.employee_email || '').toLowerCase() !== String(auth.requester.email || '').toLowerCase()) project = null
    if (!compactSubtitleSave && !project && !projectError && impersonateTarget) {
        const fallback = await supabaseAdmin
            .from('std_projects')
            .select('*')
            .eq('id', params.projectId)
            .maybeSingle()
        project = fallback.data
        projectError = fallback.error
    }

    if (projectError) {
        console.error('[STD subtitle save] project context unavailable', { code: projectError.code, projectId: params.projectId })
        return NextResponse.json({ success: false, error: 'Project data temporarily unavailable. Please retry.' }, { status: 503 })
    }
    if (!project) return NextResponse.json({ success: false, error: 'Project not found' }, { status: 404 })
    if (!canEditStdProject(project.status, body)) {
        return NextResponse.json({ success: false, error: 'Project is not editable' }, { status: 409 })
    }

    const incomingProgress = body?.progress_payload || {}
    const incomingProjectPayload = body?.project_payload || {}
    const currentSubtitlePayload = project.project_payload || {}
    const deletedSubtitleScenes = [...new Set([
        ...(currentSubtitlePayload.deleted_subtitle_scene_numbers || []),
        ...(Array.isArray(body.deleted_subtitle_scene_numbers) ? body.deleted_subtitle_scene_numbers : []),
    ].map(Number).filter((number: number) => Number.isInteger(number) && number > 0))]
    let sceneManifest = currentSubtitlePayload.structure?.scenes || currentSubtitlePayload.scenes || []
    if (Array.isArray(incomingProjectPayload.subtitles)) {
        const deletionError = subtitleDeletionError(currentSubtitlePayload.subtitles || [], incomingProjectPayload.subtitles,
            Array.isArray(body.deleted_subtitle_scene_numbers) ? body.deleted_subtitle_scene_numbers : [], body.deleted_subtitle_row_keys)
        if (deletionError) return NextResponse.json({ success: false, error: deletionError }, { status: 409 })
        const { data: canonicalScenes, error: canonicalScenesError } = await supabaseAdmin.from('std_project_scenes')
            .select('scene_number,scene_text').eq('project_id', project.id)
        if (canonicalScenesError) return NextResponse.json({ success: false, error: canonicalScenesError.message }, { status: 503 })
        sceneManifest = [...sceneManifest, ...(canonicalScenes || [])]
        const currentEditorRows = preserveSubtitleScenes(currentSubtitlePayload.subtitles || [],
            currentSubtitlePayload.subtitle_editor_snapshot || currentSubtitlePayload.subtitles || [],
            sceneManifest, deletedSubtitleScenes).subtitles
        const repaired = preserveSubtitleScenes(
            normalizeSubtitleFragments(incomingProjectPayload.subtitles, 20, { punctuationOnly: true }),
            normalizeSubtitleFragments(currentEditorRows, 20, { punctuationOnly: true }), sceneManifest, deletedSubtitleScenes)
        if (body.subtitle_voice_base !== undefined && !Array.isArray(body.subtitle_voice_base)) {
            return NextResponse.json({ success: false, error: 'Invalid subtitle voice baseline' }, { status: 400 })
        }
        try {
            incomingProjectPayload.subtitles = mergeSubtitleTimings(
                mergeSubtitleVoices(repaired.subtitles, currentEditorRows, body.subtitle_voice_base),
                currentEditorRows, body.subtitle_voice_base)
        } catch (error: any) {
            return NextResponse.json({ success: false, error: error.message }, { status: 409 })
        }
        incomingProjectPayload.deleted_subtitle_scene_numbers = deletedSubtitleScenes
        incomingProjectPayload.deleted_subtitle_scene_archive = {
            ...(currentSubtitlePayload.deleted_subtitle_scene_archive || {}),
            ...Object.fromEntries(deletedSubtitleScenes.map(number => [number,
                (currentSubtitlePayload.subtitles || []).filter((row: any) => Number(row.scene_number) === number)
                    .concat(currentSubtitlePayload.deleted_subtitle_scene_archive?.[number] || [])])),
        }
    }

    if (incomingProjectPayload.thumbnail_design || incomingProgress.thumbnail_completed === true) {
        const thumbnailError = editableThumbnailError(
            incomingProjectPayload.thumbnail_design || project.project_payload?.thumbnail_design || project.progress_payload?.thumbnail_design,
            incomingProjectPayload.thumbnail_url || incomingProgress.thumbnail_url || project.project_payload?.thumbnail_url,
            incomingProgress.thumbnail_completed,
        )
        if (thumbnailError) return NextResponse.json({ success: false, error: thumbnailError }, { status: 400 })
    }
    const allowSceneUpdate = body?.allow_scene_update === true
    const allowSceneInsert = body?.allow_scene_insert === true
    const incomingScenes = allowSceneUpdate && Array.isArray(incomingProjectPayload?.scenes) ? incomingProjectPayload.scenes : []
    const allowedProgressKeys = new Set([
        'thumbnail_render_status',
        'thumbnail_completed',
        'thumbnail_url',
        'thumbnail_confirmed_at',
        'subtitles_saved',
        'subtitles_completed',
        'subtitle_tts_completed',
        'subtitle_tts_completed_at',
        'bgm_sfx_saved',
    ])
    const allowedProjectPayloadKeys = new Set([
        'script',
        'tts_speed',
        'original_worker_script',
        'subtitles',
        'subtitles_saved',
        'deleted_subtitle_scene_numbers',
        'deleted_subtitle_scene_archive',
        'title',
        'video_title',
        'scenes',
        'structure',
        'render_settings',
        'settings',
        'thumbnail_design',
        'thumbnail_bg_url',
        'thumbnail_url',
        'bgm_sfx_saved',
    ])
    if (incomingProjectPayload.tts_speed !== undefined && (typeof incomingProjectPayload.tts_speed !== 'number' || !Number.isFinite(incomingProjectPayload.tts_speed) || incomingProjectPayload.tts_speed < 0.7 || incomingProjectPayload.tts_speed > 1.2)) return NextResponse.json({ success: false, error: '음성 속도는 0.7~1.2 사이여야 합니다.' }, { status: 400 })
    const speedChanged = incomingProjectPayload.tts_speed !== undefined && Number(incomingProjectPayload.tts_speed) !== Number(currentSubtitlePayload.tts_speed ?? project.progress_payload?.tts_speed ?? 1)
    const progressPatch = Object.fromEntries(
        Object.entries(incomingProgress).filter(([key]) => allowedProgressKeys.has(key))
    )
    const projectPayloadPatch: Record<string, any> = Object.fromEntries(
        Object.entries(incomingProjectPayload).filter(([key]) => allowedProjectPayloadKeys.has(key))
    )
    // Only the version-checked output-format endpoint can change orientation.
    // Old subtitle/audio editors must not clear or restore a stale format.
    if (projectPayloadPatch.render_settings) {
        const stored = project.project_payload?.render_settings || {}
        projectPayloadPatch.render_settings = { ...projectPayloadPatch.render_settings }
        for (const key of ['output_format', 'output_format_history', 'shorts_production']) {
            if (stored[key] !== undefined) projectPayloadPatch.render_settings[key] = stored[key]
            else delete projectPayloadPatch.render_settings[key]
        }
        const incoming = projectPayloadPatch.render_settings
        if (body.render_settings_scope !== 'audio' && stored.output_format && incoming.std_image_template_enabled && (incoming.std_template_overlay_png_data_url || incoming.std_template_overlay_gcs)
            && incoming.std_template_overlay_aspect !== stored.output_format.aspect_ratio) {
            return NextResponse.json({ error: '출력 비율이 변경되었습니다. 현재 비율로 템플릿을 다시 저장해 주세요.' }, { status: 409 })
        }
    }
    if (projectPayloadPatch.render_settings && ['audio', 'subtitle'].includes(body.render_settings_scope)) {
        const audioKeys = ['bgm_asset_id', 'bgm_file_name', 'bgm_volume', 'bgm_loop', 'bgm_start_scene', 'bgm_start_subtitle', 'bgm_start_anchor', 'bgm_end_scene', 'bgm_fade_in', 'bgm_fade_out', 'sfx_cues', 'sfx_plan']
        const incoming = projectPayloadPatch.render_settings
        const current = project.project_payload?.render_settings || {}
        if (body.render_settings_scope === 'subtitle') {
            projectPayloadPatch.render_settings = { ...current,
                ...Object.fromEntries(Object.entries(incoming).filter(([key]) => !audioKeys.includes(key) && !['motion', 'comic'].includes(key))) }
        } else {
            const settings = { ...current }
            for (const key of audioKeys) {
                if (Object.prototype.hasOwnProperty.call(incoming, key)) settings[key] = incoming[key]
            }
            // The audio form sends its complete audio snapshot; missing BGM identifiers mean clear.
            for (const key of ['bgm_asset_id', 'bgm_file_name']) {
                if (!Object.prototype.hasOwnProperty.call(incoming, key)) delete settings[key]
            }
            projectPayloadPatch.render_settings = settings
        }
    }
    // Scoped subtitle/audio saves carry full, possibly stale editor snapshots.
    // Their motion comes from the stored row and must remain byte-for-byte unchanged.
    if (!['audio', 'subtitle'].includes(body.render_settings_scope) && projectPayloadPatch.render_settings?.motion !== undefined) {
        try {
            const storedFormat = project.project_payload?.render_settings?.output_format
            const motion=normalizeMotionDraft({ ...projectPayloadPatch.render_settings.motion,
                ...(storedFormat ? { aspect: storedFormat.aspect_ratio } : {}) })
            if (project.submitted_at && JSON.stringify(motion)!==JSON.stringify(project.project_payload?.render_settings?.motion)) {
                return NextResponse.json({error:'제출된 Motion 타임라인은 변경할 수 없습니다. 프로젝트를 다시 열어 주세요.'},{status:409})
            }
            const allowedScenes=new Set(sceneManifest.map((scene:any)=>String(scene.scene_number || scene.scene_order)))
            if (Object.keys(motion.scenes).some(number=>!allowedScenes.has(number))) {
                return NextResponse.json({error:'Motion 타임라인에 프로젝트에 없는 씬이 있습니다.'},{status:400})
            }
            projectPayloadPatch.render_settings.motion = motion
        } catch (error:any) {
            return NextResponse.json({error:error.message},{status:400})
        }
    }
    if (projectPayloadPatch.render_settings && projectPayloadPatch.render_settings.motion === undefined
        && project.project_payload?.render_settings?.motion !== undefined) {
        projectPayloadPatch.render_settings.motion = project.project_payload.render_settings.motion
    }
    if (projectPayloadPatch.render_settings?.comic !== undefined) {
        projectPayloadPatch.render_settings = {
            ...(project.project_payload?.render_settings || {}),
            ...projectPayloadPatch.render_settings,
            comic: normalizeComicSettings(projectPayloadPatch.render_settings.comic),
        }
    }
    // Older subtitle/BGM forms may submit a settings snapshot without this new field.
    if (projectPayloadPatch.render_settings && projectPayloadPatch.render_settings.comic === undefined
        && project.project_payload?.render_settings?.comic !== undefined) {
        projectPayloadPatch.render_settings = {
            ...projectPayloadPatch.render_settings,
            comic: project.project_payload.render_settings.comic,
        }
    }
    const scriptChanged = Object.prototype.hasOwnProperty.call(projectPayloadPatch, 'script')
        && String(projectPayloadPatch.script || '').trim() !== String(project.project_payload?.script || '').trim()
    if (Array.isArray(projectPayloadPatch.subtitles) && incomingProgress.subtitle_tts_completed !== true
        && subtitleSpeechChanged(project.project_payload?.subtitles || [], projectPayloadPatch.subtitles)) {
        Object.assign(progressPatch, { subtitle_tts_completed: false, subtitle_tts_completed_at: null, subtitles_completed: false })
    }
    if (!allowSceneUpdate) {
        delete (projectPayloadPatch as any).scenes
        if (
            projectPayloadPatch.structure
            && typeof projectPayloadPatch.structure === 'object'
            && !Array.isArray(projectPayloadPatch.structure)
        ) {
            const { scenes: _ignoredScenes, ...structureWithoutScenes } = projectPayloadPatch.structure as any
            projectPayloadPatch.structure = structureWithoutScenes
        }
    }
    const canonicalOriginalWorkerScript = compactSubtitleSave ? '' : await resolveOriginalWorkerScript(project)
    if (canonicalOriginalWorkerScript) {
        projectPayloadPatch.original_worker_script = canonicalOriginalWorkerScript
    }
    // Empty editor drafts and legacy placeholders must never overwrite a saved title.
    const usableTitle = (value: unknown) => typeof value === 'string'
        && value.trim() !== '' && value.trim().toLowerCase() !== 'untitled project'
    for (const key of ['title', 'video_title']) {
        if (Object.prototype.hasOwnProperty.call(projectPayloadPatch, key) && !usableTitle(projectPayloadPatch[key])) {
            delete projectPayloadPatch[key]
        }
    }
    const titlePatch = usableTitle(body?.title) ? body.title.trim() : ''

    if (Object.keys(progressPatch).length === 0 && Object.keys(projectPayloadPatch).length === 0 && !titlePatch && incomingScenes.length === 0) {
        return NextResponse.json({ success: false, error: 'No supported fields to update' }, { status: 400 })
    }

    const currentPayloadScenes = payloadScenes(project)
    const strictIdentity = project.project_payload?.strict_content_identity === true
    let verifiedSceneAssets: any[] = []
    if (strictIdentity && incomingScenes.length > 0) {
        const loaded = await loadStdProjectAssets(supabaseAdmin, project.id,
            'id,project_id,scene_id,scene_number,asset_type,status,metadata,created_at', { excludeContentRevisions: true })
        if (loaded.error) return NextResponse.json({ success: false, error: loaded.error.message }, { status: 500 })
        verifiedSceneAssets = (loaded.data || []).filter(asset => assetMatchesContentRevision(project, asset))
    }
    const normalizedScenes = incomingScenes.length > 0
        ? incomingScenes
            .map((scene: any, index: number) => {
                const sceneNumber = Number(scene?.scene_number || index + 1)
                if (!Number.isFinite(sceneNumber) || sceneNumber <= 0) return null
                const normalizedSceneNumber = Math.floor(sceneNumber)
                const requiresVideoPrompt = isStdVideoPromptScene(normalizedSceneNumber, project)
                const savedScene = findSceneByNumber(currentPayloadScenes, normalizedSceneNumber) || {}
                const currentScene = strictIdentity ? withoutSceneMedia(savedScene) : savedScene
                const sceneRef = { ...currentScene, scene_number: normalizedSceneNumber }
                const imageUrl = strictIdentity ? assetFastMediaUrl(sceneMediaAsset(sceneRef, 'image', verifiedSceneAssets)) : sceneSupabaseImageUrl(scene)
                    || sceneSupabaseImageUrl(currentScene)
                    || sceneStorageImageUrl(scene)
                    || sceneStorageImageUrl(currentScene)
                const videoUrl = strictIdentity ? assetFastMediaUrl(sceneMediaAsset(sceneRef, 'video', verifiedSceneAssets)) : sceneSupabaseVideoUrl(scene)
                    || sceneSupabaseVideoUrl(currentScene)
                    || sceneStorageVideoUrl(scene)
                    || sceneStorageVideoUrl(currentScene)
                return {
                    // Browser snapshots omit postwork directions. Keep the
                    // canonical scene fields when an editor updates its text.
                    ...currentScene,
                    scene_number: normalizedSceneNumber,
                    scene_order: normalizedSceneNumber,
                    scene_title: String(scene?.scene_title || scene?.title || `Scene ${normalizedSceneNumber}`).slice(0, 500),
                    scene_text: String(scene?.text || scene?.script_excerpt || scene?.scene_text || '').slice(0, 10000),
                    image_prompt: String(scene?.image_prompt || scene?.prompt || '').slice(0, 20000),
                    video_prompt: (requiresVideoPrompt || isComicProject(project)) ? String(scene?.video_prompt || '').slice(0, 20000) : '',
                    ...(imageUrl ? { image_url: imageUrl } : {}),
                    ...(videoUrl ? { video_url: videoUrl } : {}),
                    ...(scene?.ae_effect_plan && typeof scene.ae_effect_plan === 'object'
                        ? { ae_effect_plan: scene.ae_effect_plan } : {}),
                    ...(scene?.ae_speech_bubbles && typeof scene.ae_speech_bubbles === 'object'
                        ? { ae_speech_bubbles: scene.ae_speech_bubbles } : {}),
                    metadata: {
                        ...(currentScene?.metadata || {}),
                        ...(strictIdentity ? withoutSceneMedia(scene?.metadata) : (scene?.metadata || {})),
                        script_excerpt: scene?.script_excerpt || scene?.text || scene?.scene_text || '',
                        visual_type: requiresVideoPrompt ? (scene?.visual_type || 'video') : 'image',
                        video_prompt_required: requiresVideoPrompt,
                        ...(imageUrl ? { image_url: imageUrl } : {}),
                        ...(videoUrl ? { video_url: videoUrl } : {}),
                    },
                }
            })
            .filter(Boolean) as any[]
        : []

    let existingBySceneNumber = new Map<number, any>()
    if (normalizedScenes.length > 0) {
        const { data: existingScenes, error: existingScenesError } = await supabaseAdmin
            .from('std_project_scenes')
            .select('id,scene_number')
            .eq('project_id', project.id)
        if (existingScenesError) return NextResponse.json({ success: false, error: existingScenesError.message }, { status: 500 })
        existingBySceneNumber = new Map((existingScenes || []).map((scene: any) => [Number(scene.scene_number), scene]))
    }
    const persistableScenes = allowSceneInsert
        ? normalizedScenes
        : normalizedScenes.filter(scene => existingBySceneNumber.has(Number(scene.scene_number)))

    const updatePayload: Record<string, any> = {
        updated_at: new Date().toISOString(),
    }
    if (Object.keys(progressPatch).length > 0 || scriptChanged || speedChanged) {
        updatePayload.progress_payload = {
            ...(project.progress_payload || {}),
            ...progressPatch,
            ...(speedChanged ? { has_tts_audio: false, tts_completed: false, subtitle_tts_completed: false, subtitles_completed: false, subtitle_tts_completed_at: null, tts_invalidated_at: new Date().toISOString(), tts_invalidated_reason: 'speed_changed' } : {}),
            ...(scriptChanged ? {
                has_tts_audio: false,
                tts_completed: false,
                script_changed_requires_audio_regeneration: true,
                tts_invalidated_at: new Date().toISOString(),
                tts_invalidated_reason: 'script_changed',
                subtitle_tts_completed: false,
                subtitle_tts_completed_at: null,
                ...(!Array.isArray(projectPayloadPatch.subtitles) ? {
                    subtitles_saved: false,
                    subtitles_completed: false,
                } : {}),
            } : {}),
        }
    }
    if (Object.keys(projectPayloadPatch).length > 0 || normalizedScenes.length > 0) {
        const currentStructure = project.project_payload?.structure || {}
        let nextStructure = projectPayloadPatch.structure
            ? {
                ...currentStructure,
                ...projectPayloadPatch.structure,
            }
            : currentStructure
        nextStructure = preserveWuxiaMouthPreparation(currentStructure,nextStructure)
        // Character references are worker-owned high-resolution assets. Never
        // persist the protected browser thumbnail URL over the canonical URL.
        if (currentStructure.character_anchors) {
            nextStructure.character_anchors = currentStructure.character_anchors
        }
        if (persistableScenes.length > 0) {
            nextStructure.scenes = persistableScenes
        }
        updatePayload.project_payload = {
            ...(project.project_payload || {}),
            ...projectPayloadPatch,
            ...(persistableScenes.length > 0 ? { scenes: persistableScenes } : {}),
            ...(Object.keys(nextStructure).length > 0 ? { structure: nextStructure } : {}),
        }
    }
    if (updatePayload.project_payload) {
        updatePayload.project_payload = preserveAudioAnchors(project.project_payload, updatePayload.project_payload)
        // Keep the complete editor state separate from recording-only subtitles.
        // Audio recovery may replace that array; subsequent reads can restore the
        // saved splits and speakers rather than synthesizing source-only rows.
        if (Array.isArray(projectPayloadPatch.subtitles)) {
            updatePayload.project_payload.subtitle_editor_snapshot = projectPayloadPatch.subtitles
        } else if (scriptChanged) {
            updatePayload.project_payload.subtitle_editor_snapshot = []
        } else if (!Array.isArray(updatePayload.project_payload.subtitle_editor_snapshot)) {
            updatePayload.project_payload.subtitle_editor_snapshot = project.project_payload?.subtitles || []
        }
        updatePayload.project_payload = bindProjectContent(project, updatePayload.project_payload)
        if (!compactSubtitleSave) {
            await persistContentRevision(supabaseAdmin, project)
            await persistContentRevision(supabaseAdmin, { ...project, project_payload: updatePayload.project_payload })
        }
        updatePayload.project_payload.dialogue_scene_index = dialogueSceneIndex(updatePayload.project_payload.subtitles || [])
        if (updatePayload.project_payload.render_settings) {
            updatePayload.project_payload.render_settings=preserveVideoToonSettings(project.project_payload?.render_settings,updatePayload.project_payload.render_settings)
            try {
                updatePayload.project_payload.render_settings = await persistTemplateOverlay(project.id, updatePayload.project_payload.render_settings)
            } catch (error: any) {
                return NextResponse.json({ success: false, error: error.message }, { status: 503 })
            }
        }
    }
    if (titlePatch) updatePayload.title = titlePatch

    if (compactSubtitleSave) {
        const payloadKeys = ['subtitles', 'subtitles_saved', 'deleted_subtitle_scene_numbers', 'deleted_subtitle_scene_archive',
            'render_settings', 'subtitle_editor_snapshot', 'content_identity', 'content_revision_history', 'dialogue_scene_index']
        const payload = Object.fromEntries(payloadKeys.filter(key => Object.prototype.hasOwnProperty.call(updatePayload.project_payload || {}, key))
            .map(key => [key, updatePayload.project_payload[key]]))
        const revisions = [project, { ...project, project_payload: updatePayload.project_payload }].flatMap((item, index) => {
            if (!speechText(item.project_payload?.script) && !item.project_payload?.subtitles?.length) return []
            const identity = projectContentIdentity(item)
            const hex = contentHash(`${project.id}:${identity.script_sha256}`)
            const id = `${hex.slice(0,8)}-${hex.slice(8,12)}-5${hex.slice(13,16)}-a${hex.slice(17,20)}-${hex.slice(20,32)}`
            return [{ id, identity, version: index ? 'new' : 'old' }]
        })
        const saveParams = {
            p_project_id: project.id, p_updated_at: project.updated_at, p_status: project.status,
            p_payload: payload, p_progress: progressPatch, p_revisions: revisions,
        }
        const { data: updated, error: updateError } = await saveSubtitlePatchWithVerification(
            () => supabaseAdmin.rpc('std_save_subtitle_patch', saveParams),
            () => supabaseAdmin.rpc('std_subtitle_save_context', { p_project_id: project.id }),
            payload, progressPatch,
        )
        if (updateError) {
            console.error('[STD subtitle save] write failed', { code: updateError.code, projectId: params.projectId })
            return NextResponse.json({ success: false, error: 'Subtitle save could not be confirmed. Please retry.' }, { status: 503 })
        }
        if (!updated) return NextResponse.json({ success: false, error: 'Project changed while saving; reload and retry' }, { status: 409 })
        return NextResponse.json(stripPostworkDirection({ success: true, project: updated, project_partial: true, scenes: null }))
    }

    let updateQuery = supabaseAdmin
        .from('std_projects')
        .update(updatePayload)
        .eq('id', project.id)
        .eq('status', project.status)
    updateQuery = project.updated_at
        ? updateQuery.eq('updated_at', project.updated_at)
        : updateQuery.is('updated_at', null)
    const { data: updated, error: updateError } = await updateQuery.select('*').maybeSingle()

    if (updateError) return NextResponse.json({ success: false, error: updateError.message }, { status: 500 })
    if (!updated) return NextResponse.json({ success: false, error: 'Project changed while saving; reload and retry' }, { status: 409 })

    let updatedScenes: any[] | null = null
    if (normalizedScenes.length > 0) {
        const updates = persistableScenes
            .filter(scene => existingBySceneNumber.has(Number(scene.scene_number)))
            .map(scene => supabaseAdmin
                .from('std_project_scenes')
                .update({
                    scene_title: scene.scene_title,
                    scene_text: scene.scene_text,
                    image_prompt: scene.image_prompt,
                    video_prompt: scene.video_prompt,
                    metadata: scene.metadata,
                    updated_at: new Date().toISOString(),
                })
                .eq('id', existingBySceneNumber.get(Number(scene.scene_number))?.id)
            )
        const inserts = persistableScenes
            .filter(scene => !existingBySceneNumber.has(Number(scene.scene_number)))
            .map(scene => ({
                ...scene,
                project_id: project.id,
                asset_status: 'missing',
            }))

        const updateResults = await Promise.all(updates)
        const failedUpdate = updateResults.find((result: any) => result.error)
        if (failedUpdate?.error) return NextResponse.json({ success: false, error: failedUpdate.error.message }, { status: 500 })

        if (allowSceneInsert && inserts.length > 0) {
            const { error: insertScenesError } = await supabaseAdmin.from('std_project_scenes').insert(inserts)
            if (insertScenesError) return NextResponse.json({ success: false, error: insertScenesError.message }, { status: 500 })
        }

        const { data: scenesAfterSave, error: scenesAfterSaveError } = await supabaseAdmin
            .from('std_project_scenes')
            .select('id,project_id,scene_number,scene_title,scene_text,image_prompt,video_prompt,asset_status,metadata,created_at,updated_at')
            .eq('project_id', project.id)
            .order('scene_number', { ascending: true })
        if (scenesAfterSaveError) return NextResponse.json({ success: false, error: scenesAfterSaveError.message }, { status: 500 })
        const { data: assetsAfterSave, error: assetsAfterSaveError } = await loadStdProjectAssets(supabaseAdmin, project.id, 'id,project_id,scene_id,scene_number,asset_type,status,metadata,created_at')
        if (assetsAfterSaveError) return NextResponse.json({ success: false, error: assetsAfterSaveError.message }, { status: 500 })
        const currentAssets = (assetsAfterSave || []).filter(asset => assetMatchesContentRevision(updated || project, asset))
        updatedScenes = (scenesAfterSave || []).map(scene => hydrateSceneMedia(scene, currentAssets))
    }

    return NextResponse.json(stripPostworkDirection({ success: true, project: updated, scenes: updatedScenes }))
}
