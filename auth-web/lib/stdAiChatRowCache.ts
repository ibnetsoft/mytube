/** Each DB write rotates poll_revision, including writes that retain updated_at.
 * Cache only owner-scoped rows whose exact current revision was just read.
 * Delivery links and worker liveness are deliberately read afresh by chatState.
 */
export function createChatRowCache(maxBytes = 16 * 1024 * 1024) {
    const entries = new Map<string, { revision: string; row: any; bytes: number }>()
    let bytes = 0
    const key = (owner: string, id: string) => JSON.stringify([owner, id])
    return {
        async read(owner: string, heads: any[], load: (ids: string[]) => Promise<any[]>) {
            const result = new Map<string, any>(), missing: string[] = []
            for (const head of heads) {
                const k = key(owner, head.id), item = entries.get(k)
                if (item && head.poll_revision && item.revision === head.poll_revision) {
                    entries.delete(k); entries.set(k, item)
                    result.set(head.id, item.row)
                } else missing.push(head.id)
            }
            if (missing.length) for (const row of await load([...new Set(missing)])) {
                result.set(row.id, row)
                const k = key(owner, row.id), old = entries.get(k)
                if (old) { bytes -= old.bytes; entries.delete(k) }
                const size = Buffer.byteLength(JSON.stringify(row))
                if (!row.poll_revision || size > maxBytes) continue
                while (bytes + size > maxBytes || entries.size >= 200) {
                    const oldest = entries.keys().next().value!
                    bytes -= entries.get(oldest)!.bytes; entries.delete(oldest)
                }
                entries.set(k, { revision: row.poll_revision, row, bytes: size }); bytes += size
            }
            return heads.flatMap(head => result.has(head.id) ? [result.get(head.id)] : [])
        },
    }
}
export const chatRowCache = createChatRowCache()
