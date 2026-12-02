import { createHash } from 'node:crypto'
import { assertAssetScope, assetContentIdentity, assetMatchesContentRevision } from './stdContentIdentity'
import { withReviewedPayloadImages } from './stdReviewedPayloadImages'
import { storageSourceForAsset } from './stdSceneMedia'
import { timedBoundarySource } from './stdWuxiaNative'
import { isWuxiaMovingtoon } from './stdWuxiaPresentation'
import { legacyClipState } from './stdWuxiaClips'
import { parseStdPanelComposition } from './stdPanelComposition'
import {sceneVideoSourceProject,withSceneVideoSourceReviews} from './stdSceneVideoSource'

/** The edit dialog and the frozen render must resolve the same still, even when a clip exists. */
export function scenePanelSource(project: any, scene: any, assets: any[]) {
    project=sceneVideoSourceProject(withSceneVideoSourceReviews(project,assets),scene)
    const number = Number(scene.scene_number)
    const images = assets.filter(a => a.asset_type === 'image' && Number(a.scene_number) === number
        && ['uploaded','assigned'].includes(a.status) && storageSourceForAsset(a) && assetMatchesContentRevision(project,a))
        .sort((a,b) => String(b.created_at || '').localeCompare(String(a.created_at || '')) || String(b.id).localeCompare(String(a.id)))
    const wuxia=isWuxiaMovingtoon(project)
    const structure=project.project_payload?.structure
    const cut=structure?.scenes?.find((s:any,i:number)=>Number(s.scene_number??s.scene_order??i+1)===number)
    let fallback=images[0]
    if(!fallback && cut){
        const single={...project,project_payload:{...project.project_payload,structure:{...structure,scenes:[cut]}}}
        fallback=withReviewedPayloadImages(single,[])[0]
    }
    if(wuxia && !structure?.wuxia_ae_package && !project.project_payload?.wuxia_ae_package){
        if (!cut || !legacyClipState(cut,number,structure?.excluded_image_cut_ids||[])?.anatomy_approval) return null
    }
    const image = wuxia ? timedBoundarySource(project,number,fallback) : fallback
    const ref = storageSourceForAsset(image)
    if (!ref || !image?.id) return null
    // This image was synthesized from the current project's reviewed state, not an asset-table upload.
    if (image !== fallback && project.project_payload?.strict_content_identity && image.metadata?.source_state_asset_id) {
        image.metadata.content_identity = assetContentIdentity(project, { type: 'image', scene })
    }
    assertAssetScope(project,image,scene)
    const meta = image.metadata || {}
    const review = meta.wuxia_anatomy_check
    const sha = meta.sha256 || meta.reviewed_source_sha256 || ''
    if (review && (!sha || review.source_sha256 !== sha || review.excluded ||
        !(review.approval?.source_sha256 === sha && review.approval.passed && review.approval.decision === 'passed' ||
          review.previous_owner_use?.job_id && review.previous_owner_use.source_sha256 === sha))) {
        return null
    }
    const fingerprint = createHash('sha256').update(JSON.stringify([image.id,ref.gcsBucket,ref.gcsPath,sha])).digest('hex')
    const url = '/api/std/assets/gcs-file?'+new URLSearchParams({bucket:ref.gcsBucket,path:ref.gcsPath})
    return {image,url,fingerprint}
}

export function panelSourceMatches(metadata: any, source: ReturnType<typeof scenePanelSource>) {
    return Boolean(source && metadata?.panel_source_asset_id === source.image.id && metadata?.panel_source_fingerprint === source.fingerprint)
}

/** Native transition backdrops need the preceding last or following first authored panel frame. */
export function freezePanelSource(project:any,scene:any,assets:any[],duration:number) {
    const source=scenePanelSource(project,scene,assets),m=scene.metadata
    if(!source || !panelSourceMatches(m,source))throw Error(scene.scene_number+'번 씬의 패널 원화가 바뀌었습니다. 패널 구성을 다시 적용해 주세요.')
    return {scene_panel_composition:parseStdPanelComposition(m.scene_panel_composition,duration),
        panel_source_asset_id:source.image.id,panel_composition_revision:m.panel_composition_revision,asset:source.image,duration}
}
