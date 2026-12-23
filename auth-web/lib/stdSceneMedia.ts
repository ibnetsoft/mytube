import { recordedMotionSourceReuse } from './stdMotionSourceReuse'
import { comicSettingsForProject, selectComicMedia } from './stdComic'
import { reviewedVideoTail } from './stdVideoTail'
import { motionForProject } from './stdMotionStudio'
import { assetMatchesContentRevision } from './stdContentIdentity'
import { isStdVideoPromptScene } from './stdPolicy'

export function storageSourceForAsset(asset: any) {
    const metadata = asset?.metadata && typeof asset.metadata === 'object' ? asset.metadata : {}
    const nestedMetadata = metadata?.metadata && typeof metadata.metadata === 'object' ? metadata.metadata : {}
    const bucket = String(metadata?.storage_bucket || nestedMetadata?.storage_bucket || 'content-assets').trim()
    const provider = String(metadata?.storage_provider || nestedMetadata?.storage_provider || '').trim().toLowerCase()
    const path = String(
        metadata?.storage_path
        || metadata?.storage_object_path
        || nestedMetadata?.storage_path
        || nestedMetadata?.storage_object_path
        || ''
    ).trim().replace(/^\/+/, '')
    const gcsBucket = String(metadata?.gcs_bucket || nestedMetadata?.gcs_bucket || (provider === 'gcs' ? bucket : '')).trim()
    const gcsPath = String(metadata?.gcs_path || nestedMetadata?.gcs_path || (provider === 'gcs' ? path : '')).trim().replace(/^\/+/, '')
    if (gcsPath) return { bucket, path: path || gcsPath, provider: 'gcs', gcsBucket, gcsPath }
    return null
}

export function reviewedScenePostprocessAsset(project: any, sceneNumber: number) {
    const structureScenes = project?.project_payload?.structure?.scenes
    if (!Array.isArray(structureScenes)) return null
    const plannedScene = structureScenes.find((scene: any) => Number(scene?.scene_number || scene?.scene_order) === sceneNumber)
    if (!plannedScene) return null
    const effectPlan = plannedScene?.ae_effect_plan && typeof plannedScene.ae_effect_plan === 'object'
        ? plannedScene.ae_effect_plan : {}
    const motionPlan = plannedScene?.ae_motion_plan && typeof plannedScene.ae_motion_plan === 'object'
        ? plannedScene.ae_motion_plan : {}
    const kind = effectPlan.enabled ? 'effect' : motionPlan.enabled ? 'motion' : ''
    if (!kind) return null
    const metadata = plannedScene?.metadata && typeof plannedScene.metadata === 'object' ? plannedScene.metadata : {}
    const plan = kind === 'effect' ? effectPlan : motionPlan
    // Layer templates are allowed only after the exact PSD package passed QA.
    // An unapproved package is ignored and the original visual remains safe.
    if (plan.template) {
        const layered = metadata.psd_layer_asset && typeof metadata.psd_layer_asset === 'object'
            ? metadata.psd_layer_asset : {}
        if (layered.qa_status !== 'approved') return null
    }
    const rendered = metadata[`ae_${kind}_asset`] && typeof metadata[`ae_${kind}_asset`] === 'object'
        ? metadata[`ae_${kind}_asset`] : {}
    const status = String(rendered.status || plannedScene[`ae_${kind}_status`] || '')
    if (status === 'needs_attention') return null
    if (status !== 'ready' && project.project_payload?.submission_pipeline_version === 2) return null
    if (status !== 'ready') {
        const error: any = new Error(`${sceneNumber}번 씬의 AIR STUDIO 후작업을 기다리고 있습니다.`)
        error.code = 'SCENE_POSTPROCESS_PENDING'
        throw error
    }
    const wrapped = {
        asset_type: 'video', scene_number: sceneNumber, status: 'assigned',
        file_name: `scene_${String(sceneNumber).padStart(3, '0')}_air.mp4`, mime_type: 'video/mp4',
        file_size: rendered.file_size || rendered.size || null,
        metadata: rendered,
    }
    // Local-only artifacts are consumed by the Premiere worker. The remote
    // GCS renderer safely uses the original until a reviewed GCS artifact is present.
    return storageSourceForAsset(wrapped) ? wrapped : null
}

/** Bind an applied native preview to the scene's current persisted source selection.
 * Arrays keep the key stable through JSONB serialization. Result/job rows are excluded. */
export function nativeSceneSourceSelection(scene:any,assets:any[],projectId:string):string {
    const metadata=scene.metadata||{}
    const sources=assets.filter(a=>a.project_id===projectId&&Number(a.scene_number)===Number(scene.scene_number)
        &&['uploaded','assigned'].includes(a.status)&&['image','video','original'].includes(a.asset_type)
        &&a.metadata?.kind!=='air_motion_scene_video').map(a=>[a.id,a.metadata?.sha256||null]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))
    return JSON.stringify([metadata.image_asset_id||null,metadata.video_asset_id||null,metadata.director_visual_preview?.asset_id||null,sources])
}

export function nativeSceneAudioSelection(project:any,scene:any,assets:any[]):string {
    const recordings=assets.filter(a=>a.project_id===project.id&&['uploaded','assigned'].includes(a.status)&&a.metadata?.contract==='scene_editor_recording/v1'&&a.metadata.scene_clocks?.[String(scene.scene_number)]).sort((a,b)=>String(a.id).localeCompare(String(b.id)))
    const indexes=new Set(recordings.flatMap(a=>Object.keys(a.metadata.row_timeline||{})))
    const audioAssets=assets.filter(a=>a.project_id===project.id&&['uploaded','assigned'].includes(a.status)&&(a.asset_type==='audio'||/^audio\//.test(a.mime_type||''))).map(a=>[a.id,a.metadata?.sha256||null]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))
    const stable=(v:any):any=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v
    return JSON.stringify(stable({audioAssets,recordings:recordings.map(a=>({id:a.id,sha256:a.metadata.sha256,duration:a.metadata.duration_seconds,rows:a.metadata.row_timeline,clocks:a.metadata.scene_clocks})),subtitles:(project.project_payload?.subtitles||[]).map((row:any,i:number)=>({i,row})).filter((v:any)=>indexes.has(String(v.i)))}))
}

/** One authoritative visual selector for frozen continuity review and final composition. */
export function resolveSceneMedia(project: any, scene: any, assets: any[], override?: any) {
    const number = Number(scene.scene_number)
    const draft = motionForProject(project)
    const originals = [...assets].filter(a => a.metadata?.kind !== 'air_motion_scene_video' && assetMatchesContentRevision(project, a) && ['uploaded', 'assigned'].includes(String(a.status || ''))
        && Number(a.scene_number) === number && (!a.metadata?.ae_mouth_fingerprint || (draft?.enabled && recordedMotionSourceReuse(project,a,assets,assets.find(a=>a.id===project.progress_payload?.tts_asset_id)))) && !a.metadata?.lipsync_fingerprint)
        .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')) || String(b.id || '').localeCompare(String(a.id || '')))
    const image = originals.find(a => String(a.asset_type).toLowerCase() === 'image')
    const video = originals.find(a => String(a.asset_type).toLowerCase() === 'video')
    const blender = originals.find(a => a.id === scene.metadata?.video_asset_id && a.asset_type === 'video'
        && a.metadata?.kind === 'blender_scene_video' && a.metadata?.visual_review === 'owner_reviewed')
    if (blender && (!override||override.id===blender.id)) {
        if (blender.metadata?.source_image_sha256 && image?.metadata?.sha256 && blender.metadata.source_image_sha256 !== image.metadata.sha256)
            throw new Error(`${number}번 블렌더 영상의 제품 원본이 변경되었습니다. 다시 제작해 주세요.`)
        return blender
    }
    const nativeBinding=scene.metadata?.air_motion_result
    if((process.env.NODE_ENV!=='production'&&nativeBinding?.isolated_only===true)||nativeBinding?.transport==='central'&&nativeBinding.isolated_only===false){
        const result=assets.find(a=>a.id===nativeBinding.asset_id&&a.project_id===project.id&&Number(a.scene_number)===number&&a.metadata?.kind==='air_motion_scene_video')
        const job=assets.find(a=>a.id===nativeBinding.job_asset_id&&a.project_id===project.id&&Number(a.scene_number)===number&&a.metadata?.kind==='air_motion_scene_job')
        if(nativeBinding.transport==='central'&&(result?.metadata?.transport!=='central'||result?.metadata?.isolated_only!==false||!job?.metadata?.input?.bundle?.storage_path))throw new Error('중앙 Motion 결과의 전달 증명이 다릅니다.')
        if(job?.metadata?.base_source_assets?.some((a:any)=>originals.some(v=>v.id===a.id&&v.metadata?.sha256!==a.sha256)))throw new Error('현재 원화와 연결된 검증 Motion 영상이 아닙니다.')
        if(nativeBinding.source_selection===nativeSceneSourceSelection(scene,assets,project.id)){
        if(nativeBinding.transport==='central'&&nativeBinding.audio_selection!==nativeSceneAudioSelection(project,scene,assets))throw new Error('현재 저장 음성·화자 시간표와 연결된 검증 Motion 영상이 아닙니다. 다시 제작하거나 검증 후 적용해 주세요.')
        if(!result||job?.metadata?.output_verified!==true||result.metadata.sha256!==nativeBinding.sha256||job.metadata.result?.sha256!==nativeBinding.sha256||job.metadata.input?.plan_sha256!==nativeBinding.plan_sha256||!job.metadata.base_source_assets?.length||!job.metadata.base_source_assets.every((a:any)=>originals.some(v=>v.id===a.id&&v.project_id===project.id&&v.metadata?.sha256===a.sha256)&&result.metadata.source_assets?.some((v:any)=>v.id===a.id&&v.sha256===a.sha256)))throw new Error('현재 원화와 연결된 검증 Motion 영상이 아닙니다.')
        return result
        }
    }
    if (project.project_payload?.strict_content_identity === true) {
        const videoRequired = isStdVideoPromptScene(number, project)
        const selected = videoRequired ? video : image
        if (!selected) throw new Error(`Scene ${number} requires ${videoRequired ? 'video' : 'image'} for this revision`)
        return selected
    }
    if (override) {
        const sourcePath = (video || image)?.metadata?.gcs_path || (video || image)?.metadata?.storage_path
        if (override.metadata?.source_image?.object_path && override.metadata.source_image.object_path !== sourcePath)
            throw Object.assign(new Error(`${number}번 검수 영상의 원본 자산이 현재 씬과 다릅니다.`), { code: 'CONTENT_IDENTITY_MISMATCH' })
        return override
    }
    if (draft?.enabled) {
        const choice=draft.scenes[String(number)]?.source || 'auto'
        if (choice==='psd') {
            const prepared=assets.some(a=>Number(a.scene_number)===number && a.metadata?.kind==='ae_scene_preparation' && a.metadata.enabled!==false && a.metadata.state==='prepared')
            if (!prepared) throw new Error(`${number}번 PSD 레이어 준비·검수를 완료해 주세요.`)
            // Reviewed submission output arrives through override; retain the source for continuity snapshots.
            return image || video || null
        }
        const chosen=choice==='image'?image:choice==='video'?video:video||image
        if (!chosen) throw new Error(`${number}번 씬의 선택한 Motion Studio 소스가 없습니다.`)
        return chosen
    }
    const comic = comicSettingsForProject(project), motion = comic.panels[String(number)]?.motion
    if ((motion === 'pan' || motion === 'still') && !image)
        throw new Error(`Scene ${number} needs an image for the selected comic motion`)
    const source = selectComicMedia(motion === 'pan' || motion === 'still' ? 'comic' : comic.mode, image, video)
    let selected = reviewedScenePostprocessAsset(project, number) || reviewedVideoTail(scene, source, project.project_payload)
    const sourcePath = source?.metadata?.gcs_path || source?.metadata?.storage_path
    if (selected?.metadata?.source_image?.object_path && selected.metadata.source_image.object_path !== sourcePath) {
        if (project.project_payload?.submission_pipeline_version === 2) selected = source
        else throw Object.assign(new Error(`${number}번 후처리 영상의 원본 자산이 현재 씬과 다릅니다.`), { code: 'CONTENT_IDENTITY_MISMATCH' })
    }
    return selected || null
}
