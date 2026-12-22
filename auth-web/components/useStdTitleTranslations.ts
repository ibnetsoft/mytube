'use client'
import { useEffect, useRef } from 'react'
import { startVisiblePolling, PollingAuthenticationError } from '@/lib/stdVisiblePolling'
import { createTitleTranslationQueue, type TitleCandidate, type TitleTranslation } from '@/lib/stdTitleTranslationQueue'

export function useStdTitleTranslations({ enabled, scope, locale, candidates, headers, url, numericIds, onTranslations }: {
    enabled: boolean; scope: string; locale: string; candidates: TitleCandidate[]
    headers: Record<string, string>; url: string; numericIds?: boolean
    onTranslations: (translations: TitleTranslation[]) => void
}) {
    const queue = useRef<ReturnType<typeof createTitleTranslationQueue>>()
    if (!queue.current) queue.current = createTitleTranslationQueue()
    const publish = useRef(onTranslations)
    publish.current = onTranslations
    // Array/object refreshes do not restart a request for unchanged titles.
    const signature = JSON.stringify([...new Map(candidates.map(item => [item.id, item])).values()]
        .sort((a, b) => a.id.localeCompare(b.id)))
    const requestScope = JSON.stringify([scope, headers.Authorization || '', headers['x-impersonate-email'] || ''])
    const deniedScope = useRef<string | null>(null)
    useEffect(() => {
        if (!enabled || !scope || signature === '[]') return
        if (deniedScope.current === requestScope) return
        const targets: TitleCandidate[] = JSON.parse(signature)
        const accept = publish.current
        const state = queue.current!
        return startVisiblePolling(async signal => {
            const claims = state.claim(requestScope, locale, targets, numericIds ? 50 : 100)
            if (!claims.length) return
            try {
                const response = await fetch(url, {
                    method: 'POST', headers, signal,
                    body: JSON.stringify({ locale, ids: claims.map(({ candidate }) => numericIds ? Number(candidate.id) : candidate.id) }),
                })
                if (response.status === 401) { deniedScope.current = requestScope; throw new PollingAuthenticationError('Session expired') }
                if (!response.ok) throw new Error(`Title translation request failed (${response.status})`)
                const result = await response.json()
                if (result.success !== true || !Array.isArray(result.translations)) throw new Error('Invalid title translations')
                if (signal.aborted) { state.fail(claims); return }
                const translations = state.settle(claims, result.translations)
                if (translations.length) accept(translations)
            } catch (error) {
                state.fail(claims)
                if (!signal.aborted) console.warn('[STD title translation]', error instanceof Error ? error.message : 'Request failed')
                throw error
            }
        }, 30000, { timeoutMs: 70000 }) // The server allows 60s for title generation.
    }, [enabled, scope, requestScope, locale, signature, headers, url, numericIds])
}
