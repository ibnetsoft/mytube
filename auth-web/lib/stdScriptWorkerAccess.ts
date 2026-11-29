import { NextResponse } from 'next/server'
import { requireStdUser } from '@/lib/stdWeb'

import { canUseScriptWorker } from '@/lib/stdScriptWorkerEntitlement'
export { validScriptWorkerPath } from '@/lib/stdScriptWorkerPath'
export async function requireScriptWorkerUser(req: Request) {
    // This tool belongs to the signed-in account, never an impersonated profile.
    const url = new URL(req.url)
    url.searchParams.delete('impersonate')
    url.searchParams.delete('email')
    const headers = new Headers(req.headers)
    headers.delete('x-impersonate-email')
    const auth = await requireStdUser(new Request(url, { headers }))
    if (!auth.ok) return auth
    if (!canUseScriptWorker(auth.requester.email)) {
        return { ok: false as const, response: NextResponse.json({ error: '대본워커 접근 권한이 없습니다.' }, { status: 403 }) }
    }
    return auth
}
