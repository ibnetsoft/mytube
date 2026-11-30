import { attachStdRenderPlaybackAssets, normalizeStdRenderHistory } from './stdRenderVersion'
import { readStdFinalSceneDelivery, type FinalSceneDelivery } from './stdFinalSceneDelivery'

const sha256 = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)

function unchangedVisualCut(master: any, versions: Map<string, any>, number: number) {
    const visited = new Set<string>()
    let asset = master
    while (asset.metadata.scene_revision) {
        const revision = asset.metadata.scene_revision
        if (visited.has(asset.id) || revision.contract !== 'operator_ae_scene_revision/v1'
            || revision.output_sha256 !== asset.metadata.sha256 || !Array.isArray(revision.scene_updates)
            || revision.scene_updates.some((edit: any) => Number(edit.scene_number) === number)
            || (revision.ending && number >= revision.ending.first_scene)) return false
        visited.add(asset.id)
        asset = versions.get(revision.previous_final_asset_id)
        if (!asset || asset.metadata.sha256 !== revision.previous_final_sha256 || asset.metadata.job_id !== master.metadata.job_id) return false
    }
    return true
}

export function bindDeliveredSceneAudio(master: any, versions: Map<string, any>, delivery: FinalSceneDelivery,
    audio: any, scene: any, result: any, fps: number) {
    const sourceHash = scene.source?.metadata?.sha256, voiceHash = audio?.metadata?.sha256, meta = master.metadata
    const cut = delivery.scenes.find(item => item.number === scene.number)
    if (!cut || !sha256(sourceHash) || !sha256(voiceHash) || !sha256(meta.sha256)
        || delivery.master.asset_id !== master.id || delivery.master.sha256 !== meta.sha256
        || audio.id !== meta.audio_asset_id || meta.review?.final_voice_sha256 !== voiceHash || meta.review?.render_sha256 !== meta.sha256
        || result?.number !== scene.number || result.source_execution_sha256 !== sourceHash || !sha256(result.sha256)
        || result.review?.render_sha256 !== result.sha256 || !unchangedVisualCut(master, versions, scene.number)
        || scene.wuxia_timeline?.states?.some((state: any) => state.clip)
        || !Number.isFinite(fps) || fps <= 0 || !Number.isFinite(scene.start) || !Number.isFinite(scene.end)) return null
    const tolerance = 1000 / fps + 1
    if (Math.abs(scene.start * 1000 - cut.start_ms) > tolerance || Math.abs(scene.end * 1000 - cut.end_ms) > tolerance
        || cut.end_ms - cut.start_ms + 1 < (scene.end - scene.start) * 1000) return null
    return {
        master: { id: master.id, file_name: master.file_name, metadata: { sha256: meta.sha256, gcs_bucket: meta.gcs_bucket, gcs_path: meta.gcs_path } },
        scene_number: scene.number, start_ms: cut.start_ms, end_ms: cut.end_ms, render_version: delivery.master.render_version,
        voice_sha256: voiceHash, source_sha256: sourceHash,
    }
}

export async function loadDeliveredSceneAudio(db: any, projectId: string, assets: any[], frozen: any) {
    const references = new Map<number, NonNullable<ReturnType<typeof bindDeliveredSceneAudio>>>()
    const masters = assets.filter(a => a.project_id === projectId && a.asset_type === 'video'
        && a.metadata?.kind === 'motion_final' && ['uploaded','assigned'].includes(a.status))
    if (!masters.some(a => a.metadata.audio_asset_id === frozen.audio?.id)) return references

    // Keep the same completed master/version identity as the user-facing delivered scene player.
    const queue = await db.from('remote_render_queue').select('id,status,created_at,render_version:metadata->render_version,sha256:metadata->sha256,gcs_bucket:metadata->gcs_bucket,gcs_path:metadata->gcs_path')
        .contains('metadata', { std_web_project_id: projectId }).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(501)
    if (queue.error) throw Error('등록된 최종 믹스를 조회하지 못했습니다. 다시 요청해 주세요.')
    if ((queue.data || []).length > 500) return references
    const history = attachStdRenderPlaybackAssets(normalizeStdRenderHistory((queue.data || []).map((r: any) => ({ ...r, metadata: {
        render_version:r.render_version, sha256:r.sha256, gcs_bucket:r.gcs_bucket, gcs_path:r.gcs_path,
    } }))), masters)
    const completed = history.filter(r => r.status === 'completed').sort((a,b) => b.render_version-a.render_version)[0]
    const versions = new Map<string, any>(masters.map(a => [a.id,a]))
    const master = versions.get(completed?.playback_asset_id)
    if (!master?.metadata.job_id || master.metadata.audio_asset_id !== frozen.audio.id) return references
    const receipt = await db.from('std_project_assets').select('asset_type,status,metadata').eq('project_id',projectId)
        .eq('metadata->>kind','final_scene_delivery').eq('metadata->delivery->master->>asset_id',master.id).eq('status','uploaded')
        .order('created_at',{ascending:false}).limit(1)
    if (receipt.error) throw Error('최종본의 씬별 오디오 구간을 읽지 못했습니다. 다시 요청해 주세요.')
    const delivery = readStdFinalSceneDelivery(receipt.data || [],history)
    if (!delivery) return references

    // Project this completed job's results once; the frozen episode input can be much larger.
    const job = await db.from('std_project_assets').select('id,asset_id:metadata->final->asset_id,sha:metadata->final->sha256,results:metadata->results')
        .eq('id',master.metadata.job_id).eq('project_id',projectId).eq('metadata->>kind','motion_automation')
        .eq('metadata->>state','complete').maybeSingle()
    if (job.error) throw Error('최종본과 씬 원본의 연결을 확인하지 못했습니다. 다시 요청해 주세요.')
    if (!job.data || job.data.asset_id !== master.id || job.data.sha !== master.metadata.sha256 || !Array.isArray(job.data.results)) return references
    const results = new Map<number, any>(job.data.results.map((row: any) => [row.number, row]))
    for (const scene of frozen.ordered) {
        const binding = bindDeliveredSceneAudio(master,versions,delivery,frozen.audio,scene,results.get(scene.number),frozen.motion.fps)
        if (binding) references.set(scene.number,binding)
    }
    return references
}
