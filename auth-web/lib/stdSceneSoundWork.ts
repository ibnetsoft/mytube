import { supabaseAdmin as db } from './supabaseAdmin'
import { sceneSfxInput } from './stdSceneSfxGeneration'
import type { SoundWorkState } from './stdSceneWorkState'

type Draft = { prompt: string; duration_seconds: number; retry_id?: string; saved_at?: string }
type Request = { phase: string; retryable: boolean; regeneration_id: string | null; selected_at: string | null }

function soundState(draft: Draft, request?: Request): SoundWorkState {
    if (!request) return 'pending'
    if (request.phase === 'processing' || request.phase === 'reserved') return 'processing'
    if (request.phase === 'failed')
        return request.retryable || (draft.retry_id && draft.retry_id === request.regeneration_id) ? 'pending' : 'done'
    if (draft.saved_at && request.selected_at && Date.parse(draft.saved_at) > Date.parse(request.selected_at))
        return 'pending'
    return 'done'
}

export async function loadSceneSoundWork(projectId: string) {
    const result: Record<number, SoundWorkState> = {}
    for (let offset = 0; ; offset += 30) {
        const { data, error } = await db.from('std_project_scenes').select('id,scene_number,draft:metadata->scene_sfx_draft')
            .eq('project_id', projectId).not('metadata->>scene_sfx_draft', 'is', null).order('id').range(offset, offset + 29)
        if (error) throw error
        const drafts = (data || []).flatMap(({ id, scene_number, draft }) => {
            if (!draft) return []
            try { return [{ id, scene_number, draft: draft as Draft, fingerprint: sceneSfxInput(draft).fingerprint }] }
            catch { return [] }
        })
        if (drafts.length) {
            const { data: requests, error: readError } = await db.from('std_scene_sfx_requests')
                .select('scene_id,fingerprint,phase,retryable,regeneration_id,selected_at').eq('project_id', projectId)
                .in('scene_id', drafts.map(row => row.id)).in('fingerprint', [...new Set(drafts.map(row => row.fingerprint))])
            if (readError) throw readError
            const byKey = new Map((requests || []).map(row => [row.scene_id + ':' + row.fingerprint, row]))
            for (const row of drafts) result[row.scene_number] = soundState(row.draft, byKey.get(row.id + ':' + row.fingerprint))
        }
        if ((data || []).length < 30) return result
    }
}
