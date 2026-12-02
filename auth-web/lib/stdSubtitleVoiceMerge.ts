const selectionFields = ['voice_id', 'voice_name', 'voice_assignment_pending'] as const
const voiceFields = [...selectionFields, 'voice_direction'] as const
const voiceId = (row: any) => String(row?.voice_id || '').trim()
const direction = (row: any) => String(row?.voice_direction || '')
const rowKey = (row: any) => row?.id
    ? JSON.stringify([String(row.id), Number(row.scene_number), String(row.text || '')]) : null

function indexRows(rows: any[]) {
    const index = new Map<string, any>()
    for (const row of rows) {
        const key = rowKey(row)
        if (key) index.set(key, index.has(key) ? null : row)
    }
    return index
}

/** The caller's loaded voice choices, captured before optimistic edits or queue waits. */
export function subtitleVoiceBaseline(rows: any[]) {
    return rows.map(row => Object.fromEntries(['id', 'scene_number', 'text', ...voiceFields]
        .filter(key => Object.prototype.hasOwnProperty.call(row, key)).map(key => [key, row[key]])))
}

/** Merge only voice edits; another tab's unchanged selections are never replaced. */
export function mergeSubtitleVoices(incoming: any[], saved: any[], baseline?: any[]) {
    const current = indexRows(saved), before = indexRows(baseline || [])
    return incoming.map(row => {
        const key = rowKey(row), stored = key ? current.get(key) : null
        if (!stored) return row
        const base = key ? before.get(key) : null
        const merged = { ...row }
        const copy = (fields: readonly string[]) => fields.forEach(field => {
            if (Object.prototype.hasOwnProperty.call(stored, field)) merged[field] = stored[field]
            else delete merged[field]
        })
        const conflict = () => {
            throw new Error(`씬 ${row.scene_number}: 다른 창에서 성우 또는 말투가 변경되었습니다. 최신 내용을 확인한 뒤 다시 선택해 주세요.`)
        }
        if (base) {
            if (voiceId(row) === voiceId(base)) copy(selectionFields)
            else if (voiceId(stored) !== voiceId(base) && voiceId(stored) !== voiceId(row)) conflict()
            if (direction(row) === direction(base)) copy(['voice_direction'])
            else if (direction(stored) !== direction(base) && direction(stored) !== direction(row)) conflict()
        } else if (!voiceId(row) && voiceId(stored)) {
            // Older open tabs cannot express a deliberate clear. Preserve a saved
            // selection instead of treating their missing field as a new choice.
            copy(voiceFields)
        }
        return merged
    })
}
