import { createHash } from 'crypto'
import { DIRECTION_SYNC_FIELDS, type SceneDirectionState } from './stdSceneDirectionSync'

export async function loadSceneDirectionState(db: any, projectId: string, previousRevision?: string | null): Promise<SceneDirectionState | null> {
    const scenes: any[] = []
    const columns = 'id,scene_number,updated_at,image_url:metadata->>image_url,video_url:metadata->>video_url,' + DIRECTION_SYNC_FIELDS.map(key => `${key}:metadata->${key}`).join(',')
    for (let offset = 0; ; offset += 500) {
        const { data, error } = await db.from('std_project_scenes').select(columns).eq('project_id', projectId)
            .order('scene_number').range(offset, offset + 499)
        if (error) throw error
        scenes.push(...(data || []))
        if ((data || []).length < 500) break
    }
    const revision = createHash('sha256').update(JSON.stringify(scenes)).digest('hex')
    if (revision === previousRevision) return null
    const ids = [...new Set(scenes.flatMap(scene => [scene.director_visual_preview?.asset_id, scene.video_asset_id, scene.image_asset_id]).filter(Boolean))]
    const assets: any[] = []
    for (let offset = 0; offset < ids.length; offset += 200) {
        const { data, error } = await db.from('std_project_assets').select('id,project_id,scene_id,scene_number,asset_type,status,file_name,mime_type,created_at,updated_at,metadata')
            .eq('project_id', projectId).in('id', ids.slice(offset, offset + 200)).in('status', ['uploaded', 'assigned'])
        if (error) throw error
        assets.push(...(data || []))
    }
    return { project_id: projectId, revision, scenes, assets }
}
