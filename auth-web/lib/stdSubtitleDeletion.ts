/** The shared trash button deletes explicitly selected lines only. */
export function planSubtitleDeletion(rows: any[], blockIndexes: number[]) {
    const indexes = new Set(blockIndexes.filter(index => Number.isInteger(index) && index >= 0 && index < rows.length))
    const removed = rows.filter((_, index) => indexes.has(index))
    const remaining = rows.filter((_, index) => !indexes.has(index))
    const remainingScenes = new Set(remaining.map(row => Number(row.scene_number)))
    // The existing scene tombstone prevents source recovery from resurrecting
    // the final deleted line. Artwork and all surviving rows stay untouched.
    const deletedScenes = [...new Set(removed.map(row => Number(row.scene_number)))]
        .filter(number => Number.isInteger(number) && number > 0 && !remainingScenes.has(number))
    return { removed, remaining, deletedScenes, deletedRowKeys: removed.map(subtitleDeletionRowKey) }
}

export function subtitleDeletionRowKey(row: any): string {
    return JSON.stringify([Number(row.scene_number), row.id ? String(row.id) : null, row.id ? null : String(row.text || '')])
}

/** Reject legacy scene-wide deletes and snapshots that would remove unselected lines. */
export function subtitleDeletionError(current: any[], incoming: any[], scenes: number[], rowKeys?: unknown): string | null {
    if (rowKeys !== undefined && (!Array.isArray(rowKeys) || rowKeys.some(key => typeof key !== 'string'))) {
        return '삭제할 대사 선택 정보가 올바르지 않습니다.'
    }
    const selected = new Set<string>((rowKeys as string[] | undefined) || [])
    const excluded = new Set(scenes.map(Number))
    if (!selected.size) {
        return current.some(row => excluded.has(Number(row.scene_number)))
            ? '이전 편집 화면의 씬 전체 삭제 요청을 차단했습니다. 새로고침 후 삭제할 대사 번호를 다시 선택해 주세요.' : null
    }
    const incomingKeys = new Set(incoming.map(subtitleDeletionRowKey))
    const counts = new Map<string, number>()
    for (const row of current) {
        const key = subtitleDeletionRowKey(row)
        counts.set(key, (counts.get(key) || 0) + 1)
        if (selected.has(key) && (incomingKeys.has(key) || counts.get(key)! > 1)) {
            return '삭제할 대사가 변경되었거나 중복됩니다. 최신 내용을 다시 확인해 주세요.'
        }
        if (!selected.has(key) && (!incomingKeys.has(key) || excluded.has(Number(row.scene_number)))) {
            return '선택하지 않은 대사까지 삭제하는 요청을 차단했습니다. 새로고침 후 다시 선택해 주세요.'
        }
    }
    return null
}
