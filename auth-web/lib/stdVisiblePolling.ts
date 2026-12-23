/** Serial polling: hidden tabs pause; slow requests cannot overlap; errors back off. */
export class PollingAuthenticationError extends Error {}
const deniedSessions=new Set<string>()
const sessionKey=(headers:Record<string,string>)=>JSON.stringify([headers.Authorization||'',headers['x-impersonate-email']||''])
export function pollingSessionAllowed(headers:Record<string,string>){
    const token=(headers.Authorization||'').replace(/^Bearer\s*/i,'').trim()
    return Boolean(token)&&!token.startsWith('std_impersonate_')&&!deniedSessions.has(sessionKey(headers))
}
export function denyPollingSession(headers:Record<string,string>){
    deniedSessions.add(sessionKey(headers))
    if(deniedSessions.size>32)deniedSessions.delete(deniedSessions.values().next().value!)
    return new PollingAuthenticationError('Session expired')
}
export function startVisiblePolling(task: (signal: AbortSignal) => Promise<number | void>, intervalMs: number, options: { timeoutMs?: number; initialDelayMs?: number } = {}) {
    let stopped = false, running = false, failures = 0, authenticationExpired = false, dirty = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let controller: AbortController | undefined
    const run = async () => {
        if (stopped || running || authenticationExpired || document.hidden) return
        running = true; dirty = false
        controller = new AbortController()
        const timeout = setTimeout(() => controller?.abort(), options.timeoutMs ?? 20000)
        let delay = intervalMs
        try {
            const nextDelay = await task(controller.signal)
            failures = 0
            if (typeof nextDelay === 'number') delay = Math.max(intervalMs, nextDelay)
        } catch (error) {
            if (error instanceof PollingAuthenticationError) authenticationExpired = true
            failures++
            delay = Math.min(120000, intervalMs * 2 ** Math.min(failures, 5))
        } finally {
            clearTimeout(timeout)
            running = false
            if (!stopped && !authenticationExpired && !document.hidden) timer = setTimeout(() => void run(), dirty ? 0 : delay)
        }
    }
    const visibility = () => {
        clearTimeout(timer)
        if (!document.hidden) void run()
    }
    document.addEventListener('visibilitychange', visibility)
    if (options.initialDelayMs) timer = setTimeout(() => void run(), options.initialDelayMs)
    else void run()
    const refresh = () => {
        clearTimeout(timer)
        if (stopped || authenticationExpired || document.hidden) return
        if (running) dirty = true
        else void run()
    }
    const stop = () => {
        stopped = true
        clearTimeout(timer)
        controller?.abort()
        document.removeEventListener('visibilitychange', visibility)
    }
    return Object.assign(stop, { refresh })
}
