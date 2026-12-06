import { assetMatchesContentRevision, projectContentIdentity, renderAssetIdentity } from '@/lib/stdContentIdentity'
import { shortsSelectedVideoScenes } from '@/lib/stdShortsProduction'
import { isComicProject } from '@/lib/stdComic'
import { canEditStdAsset, optInSceneVisualUpload } from '@/lib/stdAssetEditPolicy'
import { registerSceneEditorUpload } from '@/lib/stdSceneEditorUpload'
import { queueSubmittedVideoReplacement } from '@/lib/stdSubmittedVideoReplacement'
import { cleanupReplacedSceneVideos } from '@/lib/stdReplacedVideoCleanup'
import { audioAssetStorageFields } from '@/lib/stdAudioMix'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { requireStdUser } from '@/lib/stdWeb'
import { isStdImageFirstProject, isStdRequiredClipScene, isStdVideoPromptScene, stdRequiredVideoSceneCount, strictRevisionSceneUploadAllowed } from '@/lib/stdPolicy'
import { syncStdProjectToLegacy } from '@/lib/stdLegacySync'
import { getGcsObjectMetadata, isGcsConfiguredAsync } from '@/lib/gcsStorage'

export const dynamic = 'force-dynamic'

const ASSET_TYPES = new Set(['image', 'video', 'audio', 'bgm', 'sfx', 'thumbnail', 'original'])
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function sceneNumberOf(scene: any, index: number) {
    const value = Number(scene?.scene_number || scene?.scene_order || index + 1)
    return Number.isFinite(value) ? value : index + 1
}

function uploadedById(value: any): string | null {
    const id = String(value || '').trim()
    return UUID_RE.test(id) ? id : null
}

function upsertVisualAssetIntoScenes(scenes: any[], sceneNumber: number, assetType: string, asset: any, assetUrl: string) {
    const sourceScenes = Array.isArray(scenes) ? scenes : []
    const minimumLength = Math.max(sourceScenes.length, sceneNumber)
    const paddedScenes = Array.from({ length: minimumLength }, (_, index) => sourceScenes[index] || {
        scene_number: index + 1,
        scene_order: index + 1,
        scene_title: `Scene ${index + 1}`,
    })

    return paddedScenes.map((scene: any, index: number) => {
        const currentSceneNumber = sceneNumberOf(scene, index)
        if (currentSceneNumber !== sceneNumber) return scene
        const metadata = {
            ...(scene?.metadata || {}),
            [`${assetType}_asset_id`]: asset.id,
            [`${assetType}_gcs_path`]: asset?.metadata?.gcs_path || asset?.metadata?.storage_path || null,
            [`${assetType}_file_name`]: asset.file_name,
        }
        return {
            ...scene,
            scene_number: currentSceneNumber,
            scene_order: scene?.scene_order || currentSceneNumber,
            image_url: assetType === 'image' ? assetUrl : (scene?.image_url || scene?.image || null),
            video_url: assetType === 'video' ? assetUrl : (scene?.video_url || scene?.video || null),
            asset_status: 'ready',
            metadata,
        }
    })
}

function buildProjectPayloadWithVisualAsset(project: any, sceneNumber: number | null, assetType: string, asset: any) {
    if (sceneNumber == null || !['image', 'video'].includes(assetType)) return project.project_payload || {}
    const assetUrl = asset?.metadata?.storage_public_url
        || `/api/std/projects/${encodeURIComponent(project.id)}/assets/file?assetId=${encodeURIComponent(asset.id)}`
    const projectPayload = project.project_payload || {}
    const structure = projectPayload.structure || {}
    const payloadScenes = Array.isArray(projectPayload.scenes) ? projectPayload.scenes : []
    const structureScenes = Array.isArray(structure.scenes) ? structure.scenes : payloadScenes
    const nextStructureScenes = upsertVisualAssetIntoScenes(structureScenes, sceneNumber, assetType, asset, assetUrl)
    const nextPayloadScenes = upsertVisualAssetIntoScenes(
        payloadScenes.length > 0 ? payloadScenes : nextStructureScenes,
        sceneNumber,
        assetType,
        asset,
        assetUrl
    )

    return {
        ...projectPayload,
        scenes: nextPayloadScenes,
        structure: {
            ...structure,
            scenes: nextStructureScenes,
        },
    }
}

async function updateSceneAssetStatus(projectId: string, sceneNumber: number, project: any) {
    const { data: activeAssets } = await supabaseAdmin
        .from('std_project_assets')
        .select('id,asset_type,metadata')
        .eq('project_id', projectId)
        .eq('scene_number', sceneNumber)
        .in('asset_type', ['image', 'video'])
        .in('status', ['uploaded', 'assigned'])

    const eligibleAssets = (activeAssets || []).filter((asset: any) => assetMatchesContentRevision(project, asset))
    const videoRequired = project.project_payload?.strict_content_identity === true
        ? isStdVideoPromptScene(sceneNumber, project) : isStdRequiredClipScene(sceneNumber, project)
    const isReady = videoRequired
        ? eligibleAssets.some((asset: any) => asset.asset_type === 'video')
        : eligibleAssets.length > 0

    await supabaseAdmin
        .from('std_project_scenes')
        .update({
            asset_status: isReady ? 'ready' : 'missing',
            updated_at: new Date().toISOString(),
        })
        .eq('project_id', projectId)
        .eq('scene_number', sceneNumber)
}

export async function POST(req: Request, { params }: { params: { projectId: string } }) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response

    let body: any
    try {
        body = await req.json()
    } catch {
        return NextResponse.json({ success: false, error: 'Invalid JSON' }, { status: 400 })
    }

    const storageProvider = String(body?.storage_provider || 'gcs').trim().toLowerCase()
    const storageBucket = String(body?.storage_bucket || '').trim()
    const storagePath = String(body?.storage_path || '').trim().replace(/^\/+/, '')
    const storagePublicUrl = String(body?.storage_public_url || '').trim()
    const assetType = String(body?.asset_type || '').toLowerCase()
    const sceneNumber = body?.scene_number == null ? null : Number(body.scene_number)

    if (!storagePath) return NextResponse.json({ success: false, error: 'GCS storage path is required' }, { status: 400 })
    if (storageProvider !== 'gcs') return NextResponse.json({ success: false, error: 'Only GCS asset uploads are supported' }, { status: 400 })
    if (!ASSET_TYPES.has(assetType)) return NextResponse.json({ success: false, error: 'Invalid asset type' }, { status: 400 })
    if (sceneNumber != null && !Number.isFinite(sceneNumber)) {
        return NextResponse.json({ success: false, error: 'Invalid scene number' }, { status: 400 })
    }
    const { data: project, error: projectError } = await supabaseAdmin
        .from('std_projects')
        .select('*')
        .eq('id', params.projectId)
        .eq('employee_email', auth.requester.email)
        .maybeSingle()

    if (projectError) return NextResponse.json({ success: false, error: projectError.message }, { status: 500 })
    if (!project) return NextResponse.json({ success: false, error: 'Project not found' }, { status: 404 })
    if (!canEditStdAsset(project, assetType, sceneNumber)) {
        return NextResponse.json({ success: false, error: 'Project is not editable' }, { status: 409 })
    }

    if (sceneNumber != null && !strictRevisionSceneUploadAllowed(project, sceneNumber, assetType)) {
        return NextResponse.json({ success: false, error: 'Video is not selected for this scene.', code: 'video_not_selected' }, { status: 422 })
    }
    const sceneEditorUpload = optInSceneVisualUpload(project, sceneNumber, assetType)
    if (!sceneEditorUpload && sceneNumber != null && project.project_payload?.strict_content_identity !== true && isStdRequiredClipScene(sceneNumber, project) && assetType === 'image') {
        const requiredVideoSceneCount = stdRequiredVideoSceneCount(project)
        return NextResponse.json({
            success: false,
            error: `Video files are required for scenes 1-${requiredVideoSceneCount}.`,
            code: 'video_required_for_scene',
        }, { status: 422 })
    }
    if (
        sceneNumber != null
        && !sceneEditorUpload
        && !isComicProject(project)
        && !isStdImageFirstProject(project)
        && project.project_payload?.strict_content_identity !== true
        && sceneNumber > stdRequiredVideoSceneCount(project)
        && ['image', 'video'].includes(assetType)
        && !(assetType === 'video' && isStdVideoPromptScene(sceneNumber, project))
    ) {
        return NextResponse.json({
            success: false,
            error: `Image scenes after scene ${stdRequiredVideoSceneCount(project)} are protected and cannot be replaced.`,
            code: 'generated_image_scene_protected',
        }, { status: 422 })
    }

    let scene: any = null
    if (sceneNumber != null) {
        const { data: sceneRow, error: sceneError } = await supabaseAdmin
            .from('std_project_scenes')
            .select(shortsSelectedVideoScenes(project) !== null ? 'id,scene_number,image_prompt,video_prompt' : 'id,scene_number')
            .eq('project_id', project.id)
            .eq('scene_number', sceneNumber)
            .maybeSingle()
        if (sceneError) return NextResponse.json({ success: false, error: sceneError.message }, { status: 500 })
        if (!sceneRow) {
            if (sceneEditorUpload) return NextResponse.json({success: false, error: '프로젝트에 없는 씬입니다.'}, {status: 404})
            const payloadScenes = Array.isArray(project.project_payload?.structure?.scenes)
                ? project.project_payload.structure.scenes
                : (Array.isArray(project.project_payload?.scenes) ? project.project_payload.scenes : [])
            const payloadScene = payloadScenes.find((s: any, index: number) => sceneNumberOf(s, index) === sceneNumber) || {}
            const requiresVideoPrompt = isStdVideoPromptScene(sceneNumber, project)
            const { data: insertedScene, error: insertSceneError } = await supabaseAdmin
                .from('std_project_scenes')
                .insert({
                    project_id: project.id,
                    scene_number: sceneNumber,
                    scene_title: String(payloadScene.scene_title || payloadScene.title || `Scene ${sceneNumber}`).slice(0, 500),
                    scene_text: String(payloadScene.scene_text || payloadScene.script_excerpt || payloadScene.text || '').slice(0, 10000),
                    image_prompt: String(payloadScene.image_prompt || payloadScene.prompt || '').slice(0, 20000),
                    video_prompt: (requiresVideoPrompt || isComicProject(project)) ? String(payloadScene.video_prompt || '').slice(0, 20000) : '',
                    asset_status: 'missing',
                    metadata: {
                        ...(payloadScene.metadata || payloadScene || {}),
                        visual_type: requiresVideoPrompt ? (payloadScene.visual_type || 'video') : 'image',
                        video_prompt_required: requiresVideoPrompt,
                    },
                })
                .select('id,scene_number')
                .single()
            if (insertSceneError) return NextResponse.json({ success: false, error: insertSceneError.message }, { status: 500 })
            scene = insertedScene
        } else {
            scene = sceneRow
        }
    }

    try {
        const claim = await supabaseAdmin.from('std_project_assets').select('metadata').eq('project_id', project.id)
            .eq('metadata->>kind', 'asset_upload_claim').eq('metadata->>upload_path', storagePath).maybeSingle()
        if (claim.error) throw claim.error
        const uploadIdentity = claim.data?.metadata?.content_identity
        if (!uploadIdentity) return NextResponse.json({ success: false, code: 'CONTENT_IDENTITY_MISSING', error: '업로드 시작 기록이 없습니다. 현재 프로젝트에서 업로드를 다시 시작해 주세요.' }, { status: 409 })
        if (uploadIdentity.asset_type !== assetType || Number(uploadIdentity.scene_number) !== Number(sceneNumber))
            return NextResponse.json({ success: false, code: 'CONTENT_IDENTITY_MISMATCH', error: '업로드 시작 때의 자산 유형·씬 번호와 다릅니다.' }, { status: 409 })
        const atomicVisual = project.project_payload?.strict_content_identity === true
            && sceneNumber != null && ['image', 'video'].includes(assetType)
        if (sceneNumber != null && !atomicVisual) {
            const planned = (project.project_payload?.structure?.scenes || project.project_payload?.scenes || []).find((s: any, i: number) => Number(s.scene_number || s.scene_order || i + 1) === sceneNumber) || {}
            renderAssetIdentity(project, { ...planned, ...(shortsSelectedVideoScenes(project) !== null ? scene : {}), scene_number: sceneNumber }, { asset_type: assetType, metadata: { content_identity: uploadIdentity } })
        }
        if (uploadIdentity.script_sha256 !== projectContentIdentity(project).script_sha256)
            return NextResponse.json({ success: false, code: 'CONTENT_IDENTITY_MISMATCH', error: '업로드 중 대본 버전이 바뀌었습니다. 이전 파일을 현재 버전으로 자동 연결하지 않습니다.' }, { status: 409 })
        if (!storagePath.startsWith(`std-projects/${project.id}/`)) {
            return NextResponse.json({ success: false, error: 'Invalid GCS asset path' }, { status: 400 })
        }
        if (!(await isGcsConfiguredAsync())) {
            return NextResponse.json({ success: false, error: 'GCS storage is not configured' }, { status: 500 })
        }
        const uploadedObject = await getGcsObjectMetadata({ bucket: storageBucket, objectPath: storagePath })
        if (!uploadedObject.size || (assetType === 'video' && !uploadedObject.contentType.startsWith('video/'))) {
            return NextResponse.json({ success: false, error: 'Uploaded GCS file is missing or invalid' }, { status: 422 })
        }

        if (sceneEditorUpload && !atomicVisual && sceneNumber !== null) {
            return await registerSceneEditorUpload(project, auth.requester.email, {
                scene_number: sceneNumber, asset_type: assetType, file_name: body.file_name || 'asset',
                file_size: Number(uploadedObject.size), mime_type: uploadedObject.contentType, uploaded_by: uploadedById(auth.requester.user.id),
                metadata: {content_identity: uploadIdentity, storage_provider: 'gcs', gcs_bucket: storageBucket, gcs_path: storagePath,
                    storage_bucket: storageBucket, storage_path: storagePath, uploaded_by: auth.requester.email, upload_mode: 'browser_gcs_storage'},
            })
        }
        const { data: existingAsset, error: existingAssetError } = await supabaseAdmin
            .from('std_project_assets')
            .select('*')
            .eq('project_id', project.id)
            .eq('metadata->>gcs_path', storagePath)
            .maybeSingle()
        if (existingAssetError) {
            return NextResponse.json({ success: false, error: existingAssetError.message }, { status: 500 })
        }

        if (existingAsset && (
            Number(existingAsset.scene_number) !== Number(sceneNumber)
            || String(existingAsset.asset_type || '').toLowerCase() !== audioAssetStorageFields(assetType).asset_type
        )) {
            return NextResponse.json({ success: false, error: 'GCS file is already assigned to another asset' }, { status: 409 })
        }
        if (existingAsset && !['uploaded', 'assigned'].includes(existingAsset.status)) {
            return NextResponse.json({ success: false, error: 'This GCS file has already been replaced' }, { status: 409 })
        }

        let asset = existingAsset
        let replacedVideos: any[] = []
        if (!asset) {
            if (sceneNumber != null && ['image', 'video'].includes(assetType) && project.project_payload?.strict_content_identity !== true) {
                if (assetType === 'video') {
                    const previous = await supabaseAdmin.from('std_project_assets').select('id,metadata')
                        .eq('project_id', project.id).eq('scene_number', sceneNumber).eq('asset_type', 'video')
                        .in('status', ['uploaded', 'assigned'])
                    if (previous.error) throw previous.error
                    replacedVideos = previous.data || []
                }
                const { error: replaceError } = await supabaseAdmin
                    .from('std_project_assets')
                    .update({ status: 'replaced', updated_at: new Date().toISOString() })
                    .eq('project_id', project.id)
                    .eq('scene_number', sceneNumber)
                    .eq('asset_type', assetType)
                    .in('status', ['uploaded', 'assigned'])
                if (replaceError) return NextResponse.json({ success: false, error: replaceError.message }, { status: 500 })
            }

            const { data: insertedAsset, error: assetError } = await supabaseAdmin
                .from('std_project_assets')
                .insert({
                project_id: project.id,
                scene_id: scene?.id || null,
                scene_number: sceneNumber,
                asset_type: audioAssetStorageFields(assetType).asset_type,
                drive_file_id: null,
                drive_folder_id: null,
                file_name: body?.file_name || 'asset',
                mime_type: body?.mime_type || null,
                file_size: Number(body?.file_size || 0) || null,
                status: sceneNumber != null ? 'assigned' : 'uploaded',
                uploaded_by: uploadedById(auth.requester.user.id),
                metadata: {
                    content_identity: uploadIdentity,
                    storage_provider: 'gcs',
                    storage_bucket: storageBucket,
                    storage_path: storagePath,
                    storage_public_url: storagePublicUrl,
                    gcs_bucket: storageBucket,
                    gcs_path: storagePath,
                    ...audioAssetStorageFields(assetType).metadata,
                    uploaded_by: auth.requester.email,
                    upload_mode: 'browser_gcs_storage',
                },
            })
            .select('*')
            .single()

            if (assetError) return NextResponse.json({ success: false, error: assetError.message }, { status: 500 })
            asset = insertedAsset
        }

        // Project-level thumbnails and their editable backgrounds are already
        // registered above. The editor saves the design separately; rewriting
        // the entire project here is redundant and can time out on large jobs.
        const thumbnailBackground = assetType === 'original' && /^thumbnail_background_\d+\./.test(String(asset.file_name || ''))
        const shortsCoverImage = assetType === 'original' && /^shorts_cover_(?:background|final)_\d+\./.test(String(asset.file_name || ''))
        if (sceneNumber == null && (['sfx', 'bgm', 'thumbnail'].includes(assetType) || thumbnailBackground || shortsCoverImage)) {
            return NextResponse.json({ success: true, asset })
        }

        if (sceneNumber != null && !atomicVisual) {
            await updateSceneAssetStatus(project.id, sceneNumber, project)
        }

        const { count: readySceneCount } = await supabaseAdmin
            .from('std_project_scenes')
            .select('id', { count: 'exact', head: true })
            .eq('project_id', project.id)
            .eq('asset_status', 'ready')

        const progressPayload = project.progress_payload || {}
        const nextProjectPayload = buildProjectPayloadWithVisualAsset(project, sceneNumber, assetType, asset)

        let projectUpdateError: any = null
        if (atomicVisual) {
            const result = await supabaseAdmin.rpc('std_attach_revision_asset', {
                p_project_id: project.id, p_owner: auth.requester.email, p_expected_updated_at: project.updated_at,
                p_expected_status: project.status, p_asset_id: asset.id, p_scene_number: sceneNumber, p_payload: nextProjectPayload,
            })
            if (result.error || !result.data?.success) return NextResponse.json({ success: false, code: 'REVISION_ATTACH_CONFLICT',
                error: '프로젝트가 변경되어 자산 연결을 확인하지 못했습니다. 저장된 자산을 보존했으니 새로고침 후 다시 확인해 주세요.', asset_id: asset.id }, { status: 409 })
        } else {
            const result = await supabaseAdmin.from('std_projects').update({
                status: project.status === 'claimed' ? 'in_progress' : project.status,
                progress_payload: {
                    ...progressPayload,
                    ready_scene_count: readySceneCount || 0,
                    last_asset_uploaded_at: new Date().toISOString(),
                },
                project_payload: nextProjectPayload,
                updated_at: new Date().toISOString(),
            }).eq('id', project.id)
            projectUpdateError = result.error
        }
        if (projectUpdateError) {
            return NextResponse.json({ success: false, error: projectUpdateError.message }, { status: 500 })
        }

        let postprocessWarning: string | null = null
        if (assetType === 'video' && sceneNumber != null && project.status === 'review_requested') {
            try {
                await queueSubmittedVideoReplacement(project, nextProjectPayload)
            } catch (error: any) {
                console.error('[STD VideoReplacement] AE queue failed:', error?.message)
                postprocessWarning = '영상은 교체됐지만 AIR 작업을 다시 예약하지 못했습니다. 프로젝트를 다시 제출해 주세요.'
            }
        }

        try {
            await syncStdProjectToLegacy(project.id)
        } catch (syncError: any) {
            console.error('[STD AssetComplete] legacy sync failed:', syncError?.message)
        }

        if (replacedVideos.length && shortsSelectedVideoScenes(project) === null) {
            try {
                await cleanupReplacedSceneVideos(project.id, replacedVideos, asset)
            } catch (cleanupError: any) {
                console.error('[STD AssetComplete] replaced GCS video cleanup failed:', cleanupError?.message)
                postprocessWarning = [postprocessWarning, '영상은 교체됐지만 이전 GCS 파일을 삭제하지 못했습니다.'].filter(Boolean).join(' ')
            }
        }

        return NextResponse.json({
            success: true,
            postprocess_warning: postprocessWarning,
            asset: {
                ...asset,
                drive_file_link: null,
                drive_folder_link: null,
            },
        })
    } catch (error: any) {
        return NextResponse.json({ success: false, error: error?.message || 'GCS upload complete failed' }, { status: 500 })
    }
}
