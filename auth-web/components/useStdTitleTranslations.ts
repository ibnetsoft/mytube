'use client'
import { useEffect, useRef } from 'react'
import { startVisiblePolling, pollingSessionAllowed, denyPollingSession } from '@/lib/stdVisiblePolling'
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
    const requestHeaders=useRef(headers);requestHeaders.current=headers
    // Array/object refreshes do not restart a request for unchanged titles.
    const signature = JSON.stringify([...new Map(candidates.map(item => [item.id, item])).values()]
        .sort((a, b) => a.id.localeCompare(b.id)))
    const requestScope = JSON.stringify([scope, headers.Authorization || '', headers['x-impersonate-email'] || ''])
    useEffect(() => {
        if (!enabled || !scope || signature === '[]') return
        const headers=requestHeaders.current
        if (!pollingSessionAllowed(headers)) return
        const targets: TitleCandidate[] = JSON.parse(signature)
        const accept = publish.current
        const state = queue.current!
        return startVisiblePolling(async signal => {
            if(!pollingSessionAllowed(headers))throw denyPollingSession(headers)
            const claims = state.claim(scope, locale, targets, numericIds ? 50 : 100)
            if (!claims.length) return
            try {
                const response = await fetch(url, {
                    method: 'POST', headers, signal,
                    body: JSON.stringify({ locale, ids: claims.map(({ candidate }) => numericIds ? Number(candidate.id) : candidate.id) }),
                })
                if ([401,403].includes(response.status)) throw denyPollingSession(headers)
                if (!response.ok) throw new Error(`Title translation request failed (${response.status})`)
                const result = await response.json()
                if (result.success !== true || !Array.isArray(result.translations)) throw new Error('Invalid title translations')
                if (signal.aborted) { state.fail(claims); return }
                const translations = state.settle(claims, result.translations)
                if (translations.length) accept(translations)
            } catch (error) {
                state.fail(claims)
                if (!signal.aborted && pollingSessionAllowed(headers)) console.warn('[STD title translation]', error instanceof Error ? error.message : 'Request failed')
                throw error
            }
        }, 30000, { timeoutMs: 70000 }) // The server allows 60s for title generation.
    }, [enabled, scope, requestScope, locale, signature, url, numericIds])
}
