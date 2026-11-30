import { appendGeneratedSpeakerAssets } from './stdGeneratedSpeakerGeometry'
/** Read every active asset, including original clips older than the REST row limit. */
export async function loadStdProjectAssets(db: any, projectId: string, columns: string, options?: { excludeContentRevisions?: boolean; sceneAeSources?: boolean }) {
    const assets: any[] = []
    const pageSize = 500
    for (let start = 0; ; start += pageSize) {
        let query = db.from('std_project_assets')
            .select(columns)
            .eq('project_id', projectId)
            .in('status', ['uploaded', 'assigned'])
        if (options?.excludeContentRevisions) query = query.or('metadata->>kind.is.null,and(metadata->>kind.neq.content_revision,metadata->>kind.neq.content_revision_backup)')
        if (options?.sceneAeSources) query = query.or('metadata->>kind.is.null,metadata->>kind.not.in.(motion_automation,wuxia_scene_ae,final_scene_delivery)')
        const { data, error } = await query
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .range(start, start + pageSize - 1)
        if (error) return { data: null, error }
        assets.push(...(data || []))
        if ((data || []).length < pageSize) {
            try { return { data: await appendGeneratedSpeakerAssets(db, [projectId], assets), error: null } }
            catch (error) { return { data: null, error } }
        }
    }
}
