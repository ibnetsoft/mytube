import { NextResponse } from 'next/server'
import { requireStdUser } from '@/lib/stdWeb'
import { reviewContext, startReview, advanceReview, cancelReview, saveReviewSourceText, REVIEW_RUN } from '@/lib/stdWebtoonReview'
import { reviewSourceAssets, webtoonInputs } from '@/lib/stdHorizontalWebtoon'
import { reviewEnabled } from '@/lib/stdWebtoonReviewPlan'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

async function handle(req: Request, projectId: string, write: boolean) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response
    try {
        const ctx = await reviewContext(projectId, auth.requester.email)
        const runs = ctx.assets.filter(a => a.metadata?.kind === REVIEW_RUN).sort((a,b) => String(b.created_at).localeCompare(String(a.created_at)))
        let run = runs[0] || null
        if (write) {
            const body = await req.json()
            if(body.action==='save_source_text')await saveReviewSourceText(ctx,body.expected_updated_at,body.source_text)
            else if (body.action === 'start') run = await startReview(ctx, auth.requester.user.id, body.expected_updated_at, body.sources)
            else if (body.action === 'advance' || body.action === 'cancel') {
                if (!runs.some(r => r.id === body.run_id)) throw Error('프로젝트의 리뷰 요청을 확인하세요.')
                run = body.action === 'advance' ? await advanceReview(body.run_id, auth.requester.email) : await cancelReview(body.run_id, auth.requester.email)
            } else throw Error('지원하지 않는 리뷰 작업입니다.')
        }
        const sources = reviewSourceAssets(ctx.project, ctx.assets)
        let plans: any[] = []
        if (reviewEnabled(ctx.project)) {
            try { plans = webtoonInputs(ctx.project, ctx.scenes, ctx.assets).map(item => {
                const job = ctx.assets.filter(a => a.metadata?.kind === 'motion_preview' && a.metadata.fingerprint === item.fingerprint).sort((a,b) => String(b.created_at).localeCompare(String(a.created_at)))[0]
                const p = job?.metadata?.suggestion?.webtoon
                return { number: item.number, state: job?.metadata?.state || 'queued', shots: p?.shots?.length || 0, captions: p?.review?.captions?.length || 0, bubbles: p?.review?.bubbles?.length || 0, quality_notes: p?.review?.quality_notes || [], error: job?.metadata?.error || null }
            }) } catch { /* Current source/voice edits are reported by advance, while the source picker remains available. */ }
        }
        return NextResponse.json({ updated_at: ctx.project.updated_at, enabled: reviewEnabled(ctx.project), sources: sources.map(a => ({ id: a.id, number: a.scene_number, name: a.file_name })),
            scenes: ctx.scenes.map(s => ({ number: s.scene_number, title: s.scene_title, selected: ctx.project.project_payload?.render_settings?.webtoon_review?.sources?.[String(s.scene_number)] || sources.filter(a => a.scene_number === s.scene_number).sort((a,b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0,1).map(a => a.id) })),
            source_text: Object.entries(ctx.project.project_payload?.render_settings?.webtoon_source_text||{}).map(([number,ledger]:[string,any])=>({number:Number(number),quotes:(ledger.quotes||[]).map((q:any)=>({id:q.id,text:q.text,speaker:q.speaker,kind:q.kind,source_name:sources.find(a=>a.id===q.source_id)?.file_name||'',layer_path:q.layer_path}))})),
            run: run ? { id: run.id, state: run.metadata.state, error: run.metadata.error, connection_error: run.metadata.connection_error, pipeline: run.metadata.pipeline, final: run.metadata.final } : null, plans }, { headers: { 'Cache-Control': 'private, no-store' } })
    } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : '웹툰 리뷰 처리 실패' }, { status: 409 }) }
}
export const GET = (req: Request, { params }: { params: { projectId: string } }) => handle(req, params.projectId, false)
export const POST = (req: Request, { params }: { params: { projectId: string } }) => handle(req, params.projectId, true)
