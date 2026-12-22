const proxyUntil = new Map<string, number>()
/** Resolve owned private media first, then fetch storage bytes without app credentials. */
export async function fetchStdAssetFile(input: string, options: {
    headers?: Record<string, string>; signal?: AbortSignal; origin?: string
} = {}): Promise<Response> {
    const origin = options.origin || window.location.origin
    const target = new URL(input, origin)
    const local = target.origin === origin
    const headers = local ? options.headers : undefined
    const request = { headers, signal: options.signal }
    if (!local || !/^\/api\/std\/projects\/[^/]+\/assets\/file$/.test(target.pathname)) {
        return fetch(input, { ...request, ...(!local ? { credentials: 'omit', referrerPolicy: 'no-referrer' } as const : {}) })
    }
    const proxy = new URL(target)
    proxy.searchParams.delete('delivery')
    const fallbackKey = JSON.stringify([proxy.origin, proxy.pathname, headers?.Authorization || '', headers?.['x-impersonate-email'] || ''])
    if ((proxyUntil.get(fallbackKey) || 0) > Date.now()) return fetch(proxy.toString(), request)
    const delivery = new URL(proxy)
    delivery.searchParams.set('delivery', 'url')
    const resolved = await fetch(delivery.toString(), { ...request, cache: 'no-store' })
    // Authorization failures must not cause a second read, and Native may already return bytes.
    if (!resolved.ok || !resolved.headers.get('content-type')?.includes('application/json')) return resolved
    try {
        const value = await resolved.json()
        const url = new URL(value.url)
        if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid storage URL')
        const response = await fetch(url.toString(), {
            signal: options.signal, credentials: 'omit', mode: 'cors', referrerPolicy: 'no-referrer',
        })
        if (response.ok) return response
        await response.body?.cancel()
    } catch (error) {
        if (options.signal?.aborted) throw error
        // CORS, expiry or an unavailable archive can reuse the existing authenticated reader.
    }
    if (options.signal?.aborted) throw options.signal.reason
    // A missing CORS policy must not double every asset lookup on each restoration.
    if (proxyUntil.size >= 100) proxyUntil.delete(proxyUntil.keys().next().value!)
    proxyUntil.set(fallbackKey, Date.now() + 300000)
    return fetch(proxy.toString(), request)
}
