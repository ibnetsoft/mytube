// Only existing console routes, never an arbitrary URL or remote host.
export function validScriptWorkerPath(path: unknown): path is string {
    if (typeof path !== 'string' || path.length > 4096 || /[\\\r\n#]/.test(path)) return false
    const pathname = path.split('?')[0]
    if (pathname.includes('..') || path.startsWith('//')) return false
    return pathname === '/' || pathname === '/health' || pathname.startsWith('/api/')
        || /^\/assets\/[a-z0-9_.-]+$/i.test(pathname) || /^\/production-settings\.(js|css)$/.test(pathname)
}
