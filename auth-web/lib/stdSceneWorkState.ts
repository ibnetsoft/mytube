import type { StdSceneEffectDirection } from './stdSceneEffectChoice'

export type SceneWork = { ae: boolean; sound: boolean }
export type SoundWorkState = 'pending' | 'processing' | 'done'

// A scene may be reloaded through JSONB, which can reorder object keys.
function setting(value: unknown) {
    return JSON.stringify(value, (_, part) => part && typeof part === 'object' && !Array.isArray(part)
        ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => a.localeCompare(b))) : part)
}

export function sceneDirectionsChanged(current: StdSceneEffectDirection[], submitted: StdSceneEffectDirection[] = []) {
    return setting(current.map(({ label, ...direction }) => direction)) !== setting(submitted.map(({ label, ...direction }) => direction))
}

export function sceneWorkOptions(metadata: Record<string, any> | undefined) {
    return {
        camera: metadata?.image_effect ?? null,
        speed: metadata?.motion_speed == null ? null : String(metadata.motion_speed),
        transition: metadata?.transition_effect ?? null,
    }
}

export function sceneHasSavedAeWork({ metadata, job, stored, whipZoom, optionsEdited }: {
    metadata?: Record<string, any>; job?: {
        state: string; scene_effect_directions?: StdSceneEffectDirection[]; submitted_panel_revision?: string | null
        scene_options?: ReturnType<typeof sceneWorkOptions> | null; whip_pan?: unknown; whip_zoom_end?: number
    }
    stored?: unknown; whipZoom: number; optionsEdited?: boolean
}) {
    if (stored || job?.state === 'failed') return true
    if (sceneDirectionsChanged(metadata?.scene_effect_directions || [], job?.scene_effect_directions)) return true
    if ((metadata?.panel_composition_revision || null) !== (job?.submitted_panel_revision || null)) return true
    if (job?.whip_pan && whipZoom !== (job.whip_zoom_end ?? 1)) return true
    const options = sceneWorkOptions(metadata)
    return job?.scene_options ? setting(options) !== setting(job.scene_options)
        : Boolean(optionsEdited || (!job && (metadata?.picker_camera_selected || metadata?.picker_transition_selected)))
}
