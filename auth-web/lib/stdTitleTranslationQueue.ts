export type TitleCandidate = { id: string; source: string }
export type TitleTranslation = TitleCandidate & { title: string }
type Entry = { pending: boolean; done: boolean; failures: number; retryAt: number }
type Claim = { key: string; candidate: TitleCandidate; entry: Entry }

/** Per-view queue. Results and cooldowns are isolated by owner, locale and exact source. */
export function createTitleTranslationQueue() {
    const entries = new Map<string, Entry>()
    const defer = (entry: Entry, now: number) => {
        entry.pending = false
        entry.failures++
        entry.retryAt = now + Math.min(900000, 30000 * 2 ** Math.min(entry.failures - 1, 5))
    }
    return {
        claim(scope: string, locale: string, candidates: TitleCandidate[], limit: number, now = Date.now()): Claim[] {
            const claims: Claim[] = []
            for (const candidate of candidates) {
                if (!scope || !candidate.id || !candidate.source) continue
                const key = JSON.stringify([scope, locale, candidate.id, candidate.source])
                let entry = entries.get(key)
                if (entry?.pending || entry?.done || (entry && entry.retryAt > now)) continue
                if (claims.length >= limit) break
                if (!entry) { entry = { pending: false, done: false, failures: 0, retryAt: 0 }; entries.set(key, entry) }
                entry.pending = true
                claims.push({ key, candidate, entry })
            }
            // Only evict settled entries. A still-running claim must retain its dedupe lock.
            if (entries.size > 2000) for (const [key, entry] of entries) {
                if (!entry.pending) entries.delete(key)
                if (entries.size <= 2000) break
            }
            return claims
        },
        settle(claims: Claim[], raw: unknown, now = Date.now()): TitleTranslation[] {
            const results = new Map<string, TitleTranslation>()
            for (const item of Array.isArray(raw) ? raw : []) {
                if (typeof item?.title !== 'string' || !item.title.trim()) continue
                const claim = claims.find(({ candidate }) => candidate.id === String(item?.id) && candidate.source === item?.source)
                if (claim) results.set(claim.key, { ...claim.candidate, title: item.title.trim() })
            }
            const accepted: TitleTranslation[] = []
            for (const claim of claims) {
                if (entries.get(claim.key) !== claim.entry || !claim.entry.pending) continue
                const result = results.get(claim.key)
                if (result) { claim.entry.pending = false; claim.entry.done = true; accepted.push(result) }
                else defer(claim.entry, now)
            }
            return accepted
        },
        fail(claims: Claim[], now = Date.now()) {
            for (const claim of claims) if (entries.get(claim.key) === claim.entry && claim.entry.pending) defer(claim.entry, now)
        },
    }
}
