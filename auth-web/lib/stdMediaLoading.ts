export const STD_INITIAL_MEDIA_SCENES = [1, 2, 3, 4]

export function directStorageUrl(asset: any): string {
    if (!asset) return ''
    const metadata = asset?.metadata || {}
    const nestedMetadata = metadata?.metadata || {}

    // Stored objects must go through the authorized Supabase-first reader.
    if (metadata.storage_path || metadata.gcs_path) return ''

    // GCS 직접 URL (V4 서명 URL 또는 직접 공용 CDN URL)
    const gcsUrl = String(
        metadata?.gcs_signed_url
        || nestedMetadata?.gcs_signed_url
        || metadata?.gcs_public_url
        || nestedMetadata?.gcs_public_url
        || ''
    ).trim()
    if (gcsUrl) return gcsUrl

    return ''
}

export function resolveFastAssetUrl(
    projectId: string | null | undefined,
    asset: any,
    fallbackUrl?: string | null
): string | null {
    const direct = directStorageUrl(asset)
    if (direct) return direct

    if (projectId && asset?.id && (asset.metadata?.storage_path || asset.metadata?.gcs_path)) {
        return `/api/std/projects/${encodeURIComponent(projectId)}/assets/file?assetId=${encodeURIComponent(asset.id)}`
    }

    const fallback = String(fallbackUrl || '').trim()
    if (fallback && (fallback.startsWith('http://') || fallback.startsWith('https://'))) {
        return fallback
    }

    const id = String(projectId || '').trim()
    const assetId = String(asset?.id || '').trim()
    if (id && assetId) {
        return `/api/std/projects/${encodeURIComponent(id)}/assets/file?assetId=${encodeURIComponent(assetId)}`
    }
    return fallback || null
}

export function prioritizedSceneNumbers(currentScene: number, totalScenes: number, ahead = 3): number[] {
    const start = Number.isFinite(currentScene) && currentScene > 0 ? Math.floor(currentScene) : 1
    const total = Number.isFinite(totalScenes) && totalScenes > 0 ? Math.floor(totalScenes) : start
    const numbers = start === 1 ? STD_INITIAL_MEDIA_SCENES : Array.from({ length: ahead + 1 }, (_, index) => start + index)
    return [...new Set(numbers)].filter(sceneNumber => sceneNumber >= 1 && sceneNumber <= total)
}

export function selectFallbackAssetsForScenes(
    assets: any[],
    sceneNumbers: number[],
    includeProjectAssets = false,
) {
    const wantedScenes = new Set(sceneNumbers.map(Number))
    // Restoring every historical image lets a later batch overwrite the current
    // scene with its predecessor. Pick one active image before filtering direct
    // URLs, so a directly served replacement cannot revive an older blob either.
    const newestImages = new Map<number, any>()
    for (const asset of Array.isArray(assets) ? assets : []) {
        if (!asset?.id || String(asset.asset_type || '').toLowerCase() !== 'image'
            || !['uploaded', 'assigned'].includes(asset.status)) continue
        const number = Number(asset.scene_number)
        if (!wantedScenes.has(number)) continue
        const previous = newestImages.get(number)
        const created = Date.parse(asset.created_at || '') || 0
        const previousCreated = Date.parse(previous?.created_at || '') || 0
        if (!previous || created > previousCreated
            || (created > 0 && created === previousCreated && String(asset.id) > String(previous.id))) {
            newestImages.set(number, asset)
        }
    }
    return (Array.isArray(assets) ? assets : []).filter((asset: any) => {
        if (!['uploaded', 'assigned'].includes(String(asset?.status || ''))) return false
        const assetType = String(asset?.asset_type || '').toLowerCase()
        if (!['image', 'video', 'thumbnail', 'audio'].includes(assetType)) return false
        if (assetType === 'image' && newestImages.get(Number(asset.scene_number)) !== asset) return false
        if (!asset?.id || directStorageUrl(asset)) return false
        if (['thumbnail', 'audio'].includes(assetType)) return includeProjectAssets
        return wantedScenes.has(Number(asset?.scene_number))
    }).sort((left: any, right: any) => {
        const leftScene = Number(left?.scene_number)
        const rightScene = Number(right?.scene_number)
        const leftPriority = wantedScenes.has(leftScene) ? sceneNumbers.indexOf(leftScene) : sceneNumbers.length
        const rightPriority = wantedScenes.has(rightScene) ? sceneNumbers.indexOf(rightScene) : sceneNumbers.length
        return leftPriority - rightPriority
    })
}

// Worker-generated images may live in scene metadata without an asset row.
export function sceneGcsImageAssets(scenes: any[], projectId: string) {
    return (scenes || []).flatMap((scene: any) => {
        const url = String(scene.image_url || scene.image || '').trim()
        if (!url.startsWith('/api/std/assets/gcs-file?')) return []
        const parsed = new URL(url, 'https://local.invalid')
        if (!parsed.searchParams.get('path')) return []
        return [{ id: `scene-gcs-image:${url}`, project_id: projectId,
            scene_number: Number(scene.scene_number || scene.scene_order), asset_type: 'image',
            status: 'uploaded', scene_media_url: url }]
    })
}
