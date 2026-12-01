import { FACE_EXPRESSION_DIRECTION, parseFaceExpressionList } from './stdFaceExpression'
import type { StdSceneEffectDirection } from './stdSceneEffectChoice'

export type SceneAeRevisionCounts = {
    total: number
    direction: number
    face: number
    panel: number
    effectText: number
    pointCaption: number
    bubble: number
    whip: number
    presets: Record<string, number>
}

type RevisionRow = {
    id: string
    fingerprint?: string | null
    direction?: string | null
    scene_effect_directions?: StdSceneEffectDirection[] | null
    panel_composition?: unknown
    panel_composition_revision?: string | null
    effect_texts?: { kind?: string }[] | null
    bubble_choices?: unknown[] | null
    whip_pan?: unknown
    whip_zoom_end?: number | null
}

// JSONB key order can change when a saved setting is read back.
function setting(value: unknown): string {
    return JSON.stringify(value, (_, part) => part && typeof part === 'object' && !Array.isArray(part)
        ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => a.localeCompare(b))) : part)
}

function snapshot(row?: RevisionRow) {
    const directions = row?.scene_effect_directions || []
    const face = directions.find(item => item.id === FACE_EXPRESSION_DIRECTION)
    let faces: unknown = []
    try { faces = parseFaceExpressionList(face) } catch { faces = face }
    const texts = row?.effect_texts || []
    return {
        fingerprint: row?.fingerprint || row?.id || '',
        direction: row?.direction?.trim() || '',
        face: setting(faces ?? []),
        panel: setting(row?.panel_composition ?? row?.panel_composition_revision ?? null),
        effectText: setting(texts.filter(item => item.kind !== 'point_caption')),
        pointCaption: setting(texts.filter(item => item.kind === 'point_caption')),
        bubble: setting(row?.bubble_choices || []),
        whip: setting(row?.whip_pan ? { pan: row.whip_pan, zoomEnd: row.whip_zoom_end ?? 1 } : null),
        presets: new Map(directions.filter(item => item.id !== FACE_EXPRESSION_DIRECTION)
            .map(({ id, label, ...fields }) => [id, setting(fields)])),
    }
}

const fields = ['direction', 'face', 'panel', 'effectText', 'pointCaption', 'bubble', 'whip'] as const
const empty = snapshot()

/** Called with playable revisions in descending submission order. */
export function sceneAeRevisionHistory() {
    const pending = new Map<number, ReturnType<typeof snapshot>>()
    const totals = new Map<number, SceneAeRevisionCounts>()
    function compare(scene: number, newer: ReturnType<typeof snapshot>, older: ReturnType<typeof snapshot>) {
        if (newer.fingerprint === older.fingerprint) return
        const count = totals.get(scene) ?? {
            total: 0, direction: 0, face: 0, panel: 0, effectText: 0, pointCaption: 0, bubble: 0, whip: 0,
            presets: Object.create(null) as Record<string, number>,
        }
        count.total++
        for (const key of fields) if (newer[key] !== older[key]) count[key]++
        for (const id of new Set([...newer.presets.keys(), ...older.presets.keys()])) {
            if (newer.presets.get(id) !== older.presets.get(id)) count.presets[id] = (count.presets[id] || 0) + 1
        }
        totals.set(scene, count)
    }
    return {
        add(scene: number, row: RevisionRow) {
            const older = snapshot(row), newer = pending.get(scene)
            if (newer) compare(scene, newer, older)
            pending.set(scene, older)
        },
        finish() {
            for (const [scene, first] of pending) compare(scene, first, empty)
            return totals
        },
    }
}
