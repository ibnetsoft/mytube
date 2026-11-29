import { NextResponse } from 'next/server'
import { randomUUID } from 'crypto'
import { requireScriptWorkerUser, validScriptWorkerPath } from '@/lib/stdScriptWorkerAccess'
import { relayKey, relayRedis, parseRelayValue } from '@/lib/scriptWorkerRelayStore'
export const dynamic = 'force-dynamic'
export const maxDuration = 30
const noStore = { 'Cache-Control': 'no-store' }
export async function GET(req: Request) {
    const auth = await requireScriptWorkerUser(req)
    if (!auth.ok) return auth.response
    try {
        const id = new URL(req.url).searchParams.get('id')
        if (id) {
            if (!/^[a-f0-9-]{36}$/.test(id)) return NextResponse.json({ error: '잘못된 요청입니다.' }, { status: 400 })
            const data = parseRelayValue(await relayRedis(['GET', relayKey('request:' + id)]))
            if (!data || data.user_id !== auth.requester.user.id) return NextResponse.json({ error: '요청을 찾을 수 없습니다.' }, { status: 404 })
            const { user_id: _user, request: _request, ...result } = data
            return NextResponse.json(result, { headers: noStore })
        }
        const now = Date.now()
        const ids: string[] = await relayRedis(['ZRANGEBYSCORE', relayKey('workers'), now - 86400000, '+inf', 'LIMIT', 0, 20])
        const values = ids.length ? await relayRedis(['MGET', ...ids.map(id => relayKey('presence:' + id))]) : []
        return NextResponse.json({ workers: values.map(parseRelayValue).filter(Boolean).map((row: any) => ({ ...row, online: now - row.last_seen < 45000 })) }, { headers: noStore })
    } catch { return NextResponse.json({ error: '대본워커 연결 정보를 읽지 못했습니다.' }, { status: 503 }) }
}
export async function POST(req: Request) {
    const auth = await requireScriptWorkerUser(req)
    if (!auth.ok) return auth.response
    if (Number(req.headers.get('content-length') || 0) > 4_000_000) return NextResponse.json({ error: '요청 파일이 너무 큽니다.' }, { status: 413 })
    let body
    try { body = await req.json() } catch { return NextResponse.json({ error: '잘못된 요청입니다.' }, { status: 400 }) }
    if (!validScriptWorkerPath(body.path) || !['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].includes(body.method)
        || !/^[a-zA-Z0-9_-]{1,80}$/.test(body.worker_id || '') || JSON.stringify(body).length > 4_000_000) {
        return NextResponse.json({ error: '지원하지 않는 대본워커 요청입니다.' }, { status: 400 })
    }
    try {
        const worker = parseRelayValue(await relayRedis(['GET', relayKey('presence:' + body.worker_id)]))
        if (!worker || Date.now() - worker.last_seen > 45000) return NextResponse.json({ error: '대본워커 연결 대기 중입니다. 해당 컴퓨터에서 대본워커를 실행한 뒤 다시 연결하세요.' }, { status: 409 })
        const id = randomUUID()
        const value = { id, user_id: auth.requester.user.id, worker_id: body.worker_id, state: 'queued', expires_at: Date.now() + 120000,
            request: { path: body.path, method: body.method, body: body.body ?? null, content_type: String(body.content_type || '').slice(0, 200) } }
        await relayRedis(['SET', relayKey('request:' + id), JSON.stringify(value), 'EX', 180])
        await relayRedis(['RPUSH', relayKey('queue:' + body.worker_id), id])
        await relayRedis(['EXPIRE', relayKey('queue:' + body.worker_id), 180])
        return NextResponse.json({ id, state: 'queued' }, { status: 202, headers: noStore })
    } catch { return NextResponse.json({ error: '대본워커 요청을 전달하지 못했습니다.' }, { status: 503 }) }
}
