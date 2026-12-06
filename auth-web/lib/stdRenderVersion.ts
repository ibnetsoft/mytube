export function stdRenderVersionOf(row: any): number {
    const value = Number(row?.metadata?.render_version ?? row?.render_version)
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

export function normalizeStdRenderHistory(rows: any[]) {
    const newestFirst = Array.isArray(rows) ? rows : []
    const chronological = [...newestFirst].reverse()
    const fallbackVersionById = new Map(chronological.map((row: any, index: number) => [row.id, index + 1]))
    return newestFirst.map((row: any) => ({
        ...row,
        render_version: stdRenderVersionOf(row) || fallbackVersionById.get(row.id) || 1,
    }))
}

export function attachStdRenderPlaybackAssets(rows: any[], assets: any[]) {
    const finalAssets = new Map<string, string>()
    for (const asset of assets) {
        const meta = asset.metadata || {}
        if (asset.asset_type === 'video' && ['uploaded', 'assigned'].includes(asset.status) && asset.id
            && meta.kind === 'motion_final' && meta.gcs_bucket && meta.gcs_path && meta.sha256) {
            finalAssets.set(JSON.stringify([meta.gcs_bucket, meta.gcs_path, meta.sha256]), asset.id)
        }
    }
    return rows.map(row => {
        const meta = row.metadata || {}
        const key = JSON.stringify([meta.gcs_bucket, meta.gcs_path, meta.sha256])
        return { ...row, playback_asset_id: row.status === 'completed' ? finalAssets.get(key) ?? null : null }
    })
}

export function nextStdRenderVersion(rows: any[]): number {
    return Math.max(0, ...normalizeStdRenderHistory(rows).map(stdRenderVersionOf)) + 1
}

/** Display the latest saved job, even when a previous version is playable. */
export function stdRenderDisplay(rows: any[]) {
    const latest = [...normalizeStdRenderHistory(rows)].sort((a, b) => b.render_version - a.render_version)[0]
    if (!latest) return { progress: 0, logs: ['대기 중 - 렌더링 시작 버튼을 누르면 작업이 진행됩니다.'] }
    const complete = latest.status === 'completed'
    const progress = complete ? 100 : Math.min(99, Math.max(0, Number(latest.progress) || 0))
    const label = complete ? '렌더링 완료' : latest.status === 'failed' ? '렌더링 실패'
        : latest.status === 'rendering' ? '렌더링 중' : latest.status === 'canceled' ? '렌더링 취소' : '렌더링 대기 중'
    return { progress, logs: [`v${latest.render_version} · ${label}`, ...(latest.message ? [String(latest.message)] : [])] }
}
