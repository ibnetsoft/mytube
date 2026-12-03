/** Row selection takes priority: selecting a line never implies deleting its scene. */
export function planSubtitleDeletion(rows: any[], blockIndexes: number[], sceneNumbers: number[]) {
    const scope = blockIndexes.length ? 'blocks' : 'scenes'
    const indexes = new Set(blockIndexes.filter(index => Number.isInteger(index) && index >= 0 && index < rows.length))
    const scenes = new Set(sceneNumbers.map(Number).filter(number => Number.isInteger(number) && number > 0))
    const removed = rows.filter((row, index) => scope === 'blocks' ? indexes.has(index) : scenes.has(Number(row.scene_number)))
    const remaining = rows.filter((row, index) => scope === 'blocks' ? !indexes.has(index) : !scenes.has(Number(row.scene_number)))
    const remainingScenes = new Set(remaining.map(row => Number(row.scene_number)))
    // The existing scene tombstone prevents source recovery from resurrecting
    // the final deleted line. Artwork and all surviving rows stay untouched.
    const deletedScenes = [...new Set(scope === 'scenes' ? scenes : removed.map(row => Number(row.scene_number)))]
        .filter(number => Number.isInteger(number) && number > 0 && !remainingScenes.has(number))
    return { scope, removed, remaining, deletedScenes }
}
