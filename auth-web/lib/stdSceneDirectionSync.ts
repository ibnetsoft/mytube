/** Small, scene-bound updates shared by chat delivery and the open directing page. */
export const DIRECTION_SYNC_FIELDS = ['director_visual_preview', 'video_asset_id', 'image_asset_id', 'ae_instruction', 'scene_production_notes'] as const
export type SceneDirectionState = { project_id: string; revision?: string; scenes: any[]; assets: any[] }

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Preserve local text/clock/effect edits; replace only persisted directing/media pointers. */
export function mergeSceneDirectionState<T extends {project: any; scenes: any[]; assets: any[]}>(current: T, state: SceneDirectionState): T {
    if (current.project.id !== state.project_id) return current
    const rows = new Map(state.scenes.map(row => [Number(row.scene_number), row]))
    let changed = false
    const accepted = new Set<number>()
    const scenes = current.scenes.map(scene => {
        const number = Number(scene.scene_number), row = rows.get(number)
        if (!row || row.id !== scene.id || Date.parse(row.updated_at) < Date.parse(scene.updated_at)) return scene
        accepted.add(number)
        const metadata = { ...scene.metadata }
        for (const key of DIRECTION_SYNC_FIELDS) {
            if (row[key] == null) delete metadata[key]
            else metadata[key] = row[key]
        }
        const next = { ...scene, updated_at: row.updated_at,
            ...(row.image_url ? { image_url: row.image_url } : {}), ...(row.video_url ? { video_url: row.video_url } : {}), metadata }
        if (same(scene, next)) return scene
        changed = true
        return next
    })
    const byId = new Map(current.assets.map(asset => [asset.id, asset]))
    for (const asset of state.assets) {
        if (asset.project_id !== state.project_id || !accepted.has(Number(asset.scene_number))) continue
        const row = rows.get(Number(asset.scene_number))
        if (![row.video_asset_id, row.image_asset_id, row.director_visual_preview?.asset_id].includes(asset.id)) continue
        if (!same(byId.get(asset.id), asset)) { changed = true; byId.set(asset.id, asset) }
    }
    if (!changed) return current
    // Subtitle grouping and cut thumbnails also read the structure's media pointers.
    const structure = current.project.project_payload?.structure
    const planned = structure?.scenes?.map((scene: any) => {
        const row = rows.get(Number(scene.scene_number))
        if (!row || !accepted.has(Number(scene.scene_number))) return scene
        const metadata = { ...scene.metadata }
        for (const key of DIRECTION_SYNC_FIELDS) {
            if (row[key] == null) delete metadata[key]
            else metadata[key] = row[key]
        }
        return { ...scene, ...(row.image_url ? { image_url: row.image_url } : {}), ...(row.video_url ? { video_url: row.video_url } : {}),
            ...(row.image_asset_id ? {image_asset_id: row.image_asset_id} : {}),
            ...(row.video_asset_id ? {video_asset_id: row.video_asset_id} : {}), metadata }
    })
    return { ...current, scenes, assets: [...byId.values()], project: planned ? { ...current.project,
        project_payload: { ...current.project.project_payload, structure: { ...structure, scenes: planned } } } : current.project }
}
