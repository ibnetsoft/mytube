import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { advanceReview } from '@/lib/stdWebtoonReview'
export const dynamic = 'force-dynamic'
export const maxDuration = 120
export async function POST(req: Request) {
    const expected = (process.env.WEBTOON_REVIEW_WORKER_TOKEN || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(), token = (req.headers.get('authorization') || '').replace(/^Bearer /, '').trim()
    if (!expected || Buffer.byteLength(token) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(token), Buffer.from(expected))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    try {
        const body = await req.json()
        if (!/^[a-f0-9-]{36}$/i.test(body.run_id || '')) return NextResponse.json({ error: 'Invalid run' }, { status: 400 })
        const run = await advanceReview(body.run_id)
        return NextResponse.json({ state: run.metadata.state, error: run.metadata.error || null })
    } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Review continuation failed' }, { status: 409 }) }
}
