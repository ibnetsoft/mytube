/** Server-only status projection: the database removes prompts and large receipts
 * before data crosses the network. Never fall back to downloading full projects. */
export async function loadStdProjectStatusContext(db: any, projectIds: string[]) {
    if (!projectIds.length) return []
    const { data, error } = await db.rpc('std_project_status_context', { p_project_ids: projectIds })
    if (error) throw error
    if (!Array.isArray(data)) throw new Error('Invalid project status context')
    return data
}

/** List-only projection omits subtitles, character geometry and full prompts. */
export async function loadStdProjectListStatusContext(db: any, projectIds: string[]) {
    if (!projectIds.length) return []
    const { data, error } = await db.rpc('std_project_list_context', { p_project_ids: projectIds })
    if (error) {
        // During a rolling deployment, the database schema cache can briefly lag.
        if (error.code === 'PGRST202') return loadStdProjectStatusContext(db, projectIds)
        throw error
    }
    if (!Array.isArray(data)) throw new Error('Invalid project list status context')
    return data
}

/** Scalar flags restore Shorts readiness without transferring manual prompts. */
export function hydrateStdProjectListShortsContext(project: any, context: any) {
    if ((project.saved_output_mode || project.planned_output_mode) !== 'shorts') return context
    const manual = project.saved_manual_workflow_contract === 'script_manual_workflow/v1'
    return { ...context, project_payload: { ...context.project_payload,
        ...(manual ? {required_video_scene_count:0} : {}),
        render_settings: { ...context.project_payload?.render_settings,
            output_format: {version:1,mode:'shorts',aspect_ratio:'9:16'} },
        shorts_cover_design: project.saved_cover }, progress_payload: { ...context.progress_payload,
        shorts_cover_completed: project.saved_cover_completed === 'true' || project.saved_cover_completed === true } }
}
