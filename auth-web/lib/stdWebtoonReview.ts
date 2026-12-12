import { validateSourceText } from './stdWebtoonSourceText'
import { createHash, randomUUID } from 'node:crypto'
import { supabaseAdmin as db } from './supabaseAdmin'
import { assetMatchesContentRevision } from './stdContentIdentity'
import { defaultMotionDraft, switchHorizontalWebtoon } from './stdMotionStudio'
import { webtoonInputs, readyWebtoonPlan, reviewSourceAssets } from './stdHorizontalWebtoon'
import { WEBTOON_REVIEW } from './stdWebtoonReviewPlan'
import { registerMotionAutomation } from './stdMotionAutomation'

export const REVIEW_RUN = 'webtoon_review_run'
const mutable = (p: any) => !p.submitted_at && !['approved', 'canceled'].includes(p.status)
const stableId = (value: string) => {
    const h = createHash('sha256').update(value).digest('hex')
    return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`
}

export async function reviewContext(id: string, owner?: string) {
    let query = db.from('std_projects').select('*').eq('id', id)
    if (owner) query = query.eq('employee_email', owner)
    const project = await query.maybeSingle()
    if (project.error) throw project.error
    if (!project.data) throw Error('프로젝트를 찾을 수 없습니다.')
    const scenes = await db.from('std_project_scenes').select('*').eq('project_id', id).order('scene_number')
    if (scenes.error) throw scenes.error
    const assets: any[] = []
    for (let offset = 0; offset < 20000; offset += 500) {
        const page = await db.from('std_project_assets').select('*').eq('project_id', id).in('status', ['uploaded', 'assigned']).order('id').range(offset, offset + 499)
        if (page.error) throw page.error
        assets.push(...(page.data || []))
        if ((page.data || []).length < 500) return { project: project.data, scenes: scenes.data || [], assets: assets.filter(a => assetMatchesContentRevision(project.data, a)) }
    }
    throw Error('프로젝트 자산이 너무 많습니다. 원본 범위를 나눠 주세요.')
}

export async function queueReviewPlans(ctx: Awaited<ReturnType<typeof reviewContext>>, runId: string) {
    const items = webtoonInputs(ctx.project, ctx.scenes, ctx.assets)
    for (const item of items) {
        const jobs = ctx.assets.filter(a => a.metadata?.kind === 'motion_preview' && a.metadata.fingerprint === item.fingerprint).sort((a,b) => String(b.created_at).localeCompare(String(a.created_at)))
        if (jobs.some(a => ['queued', 'processing', 'ready'].includes(a.metadata.state) && a.metadata.enabled !== false)) continue
        const id = stableId(`${ctx.project.id}:${item.fingerprint}:${jobs[0]?.id || 'first'}`)
        const inserted = await db.from('std_project_assets').insert({ id, project_id: ctx.project.id, scene_number: item.number,
            asset_type: 'other', status: 'uploaded', mime_type: 'application/json', file_name: `webtoon-review-${item.number}.json`,
            metadata: { kind: 'motion_preview', state: 'queued', enabled: true, fingerprint: item.fingerprint, input: { ...item.input, review_run_id: runId } } })
        if (inserted.error && inserted.error.code !== '23505') throw inserted.error
    }
    return items
}

export async function startReview(ctx: Awaited<ReturnType<typeof reviewContext>>, userId: string, expected: string, selections: any) {
    if (!mutable(ctx.project) || ctx.project.updated_at !== expected) throw Error('프로젝트가 변경되었거나 제출되었습니다. 최신 내용을 확인하세요.')
    const prior = ctx.assets.find(a => a.metadata?.kind === REVIEW_RUN && ['planning','submitting','queued'].includes(a.metadata.state))
    if (prior) throw Error('이미 웹툰 리뷰 제작이 진행 중입니다. 제작 현황을 확인하세요.')
    if (!ctx.scenes.length || ctx.scenes.length > 1000) throw Error('웹툰 리뷰의 대본과 원본 씬을 먼저 준비하세요.')
    const available = reviewSourceAssets(ctx.project, ctx.assets)
    const sources: Record<string, string[]> = {}
    for (const scene of ctx.scenes) {
        const key = String(scene.scene_number), ids = selections?.[key]
        if (!Array.isArray(ids) || !ids.length || ids.length > 8 || new Set(ids).size !== ids.length || ids.some(id => !available.some(a => a.id === id))) throw Error(`${key}번 씬의 원본을 1~8개 선택하세요.`)
        sources[key] = ids
    }
    if (ctx.scenes.some(s => s.metadata?.scene_panel_composition)) throw Error('기존 씬 패널 편집이 있습니다. 해당 편집을 보존한 별도 프로젝트에서 리뷰 모드를 시작하세요.')
    const id = randomUUID(), payload = ctx.project.project_payload || {}, settings = payload.render_settings || {}
    const motion = switchHorizontalWebtoon(defaultMotionDraft(settings.motion), true)
    const next = { ...payload, lipsync: { ...payload.lipsync, enabled: false }, render_settings: { ...settings, output_format:{version:1,mode:'longform',aspect_ratio:'16:9'}, comic:{...(settings.comic||{}),version:1,mode:'standard'}, motion: { ...motion, final_renderer: 'python' },
        webtoon_review: { contract: WEBTOON_REVIEW, sources, run_id: id, previous_output_format:settings.webtoon_review?.previous_output_format??settings.output_format??null,previous_comic:settings.webtoon_review?.previous_comic??settings.comic??null,previous_lipsync: settings.webtoon_review?.previous_lipsync ?? payload.lipsync ?? null } } }
    const candidate = { ...ctx.project, project_payload: next }
    let soundWarning:string|null=null
    try { const {seedReviewSounds}=await import('./stdWebtoonReviewSounds');ctx.assets.push(...await seedReviewSounds(ctx.project.id,ctx.assets)) }
    catch { soundWarning='공용 편집 효과음을 연결하지 못해 기존 등록 음향으로 제작합니다.' }
    const items = webtoonInputs(candidate, ctx.scenes, ctx.assets) // Validate final voice and all selected sources before any write.
    const saved = await db.from('std_projects').update({ project_payload: next, updated_at: new Date().toISOString() }).eq('id', ctx.project.id).eq('employee_email', ctx.project.employee_email).eq('updated_at', expected).is('submitted_at', null).select('*').maybeSingle()
    if (saved.error || !saved.data) throw Error('설정 저장 중 프로젝트가 변경되었습니다. 다시 확인하세요.')
    const metadata = { kind: REVIEW_RUN, contract: WEBTOON_REVIEW, state: 'planning', enabled: true, owner_id: userId, owner_email: ctx.project.employee_email,
        project_updated_at: saved.data.updated_at, fingerprints: items.map(i => ({ number: i.number, fingerprint: i.fingerprint })), requested_at: new Date().toISOString(), sound_warning:soundWarning, error: null }
    const run = await db.from('std_project_assets').insert({ id, project_id: ctx.project.id, asset_type: 'other', status: 'uploaded', mime_type: 'application/json', file_name: 'webtoon-review-run.json', metadata }).select('*').single()
    if (run.error) throw run.error
    await queueReviewPlans({ ...ctx, project: saved.data }, id)
    return run.data
}

async function saveRun(run: any, changes: any) {
    const saved = await db.from('std_project_assets').update({ metadata: { ...run.metadata, ...changes }, updated_at: new Date().toISOString() }).eq('id', run.id).eq('updated_at', run.updated_at).eq('metadata->>state',run.metadata.state).select('*').maybeSingle()
    if (saved.error) throw saved.error
    return saved.data
}

export async function advanceReview(id: string, owner?: string) {
    const result = await db.from('std_project_assets').select('*').eq('id', id).eq('metadata->>kind', REVIEW_RUN).maybeSingle()
    if (result.error) throw result.error
    let run = result.data
    if (!run || owner && run.metadata.owner_email !== owner) throw Error('리뷰 제작 요청을 찾을 수 없습니다.')
    if (!['planning', 'submitting', 'queued'].includes(run.metadata.state)) return run
    const ctx = await reviewContext(run.project_id, run.metadata.owner_email)
    const recovery = ctx.assets.find(a => a.metadata?.kind === 'horizontal_webtoon_automation' && a.metadata?.input?.webtoon_review_run_id === id)
    if (recovery) {
        const state=recovery.metadata.state
        return await saveRun(run, { state: state==='complete'?'complete':state==='canceled'?'canceled':'queued', pipeline_job_id: recovery.id,
            pipeline_state:state, final:recovery.metadata.final||null, error:recovery.metadata.error||null, connection_error:null }) || run
    }
    if (run.metadata.state === 'queued') return run
    if (run.metadata.state === 'submitting' && Date.now() - Date.parse(run.updated_at) < 120000) return run
    try {
        if (!mutable(ctx.project) || ctx.project.updated_at !== run.metadata.project_updated_at || ctx.project.project_payload?.render_settings?.webtoon_review?.run_id !== id) throw Error('제작 중 프로젝트가 변경되었습니다. 기존 편집을 보존하고 자동 제출을 중단했습니다.')
        const items = webtoonInputs(ctx.project, ctx.scenes, ctx.assets)
        if (JSON.stringify(items.map(i => ({ number: i.number, fingerprint: i.fingerprint }))) !== JSON.stringify(run.metadata.fingerprints)) throw Error('원본·음성·대본이 변경되었습니다. 최신 내용으로 다시 시작하세요.')
        const jobs = items.map(i => ctx.assets.filter(a => a.metadata?.kind === 'motion_preview' && a.metadata.fingerprint === i.fingerprint && a.metadata.enabled !== false).sort((a,b) => String(b.created_at).localeCompare(String(a.created_at)))[0])
        const failed = jobs.find(j => j && ['failed', 'canceled'].includes(j.metadata.state))
        if (failed) throw Error(`${failed.scene_number}번 씬 연출 준비: ${failed.metadata.error || failed.metadata.state}`)
        if (jobs.some(j => j?.metadata.state !== 'ready')) {
            await queueReviewPlans(ctx, id) // Also recovers an interruption between saving the run and enqueuing its scene jobs.
            return run
        }
        items.forEach(i => readyWebtoonPlan(i, ctx.assets))
        const claimed = await saveRun(run, { state: 'submitting', error: null })
        if (!claimed) return run
        run = claimed
        const pipeline: any = await registerMotionAutomation(ctx.project, ctx.scenes, ctx.assets, run.metadata.owner_id)
        return await saveRun(run, { state: 'queued', pipeline, error: null, connection_error:null }) || run
    } catch (error) {
        return await saveRun(run, { state: 'needs_attention', error: error instanceof Error ? error.message : '자동 제작 연결 실패' }) || run
    }
}

export async function cancelReview(id: string, owner: string) {
    const result = await db.from('std_project_assets').select('*').eq('id', id).eq('metadata->>kind', REVIEW_RUN).maybeSingle()
    if (result.error) throw result.error
    const run = result.data
    if (!run || run.metadata.owner_email !== owner) throw Error('리뷰 요청을 찾을 수 없습니다.')
    if (run.metadata.state === 'submitting' || run.metadata.state === 'queued') throw Error('렌더 제출 단계입니다. 프로젝트 제작 현황의 중단 기능을 사용하세요.')
    return await saveRun(run, { state: 'canceled', enabled: false, error: null }) || run
}

/** Save reviewed original text independently of a render run, preserving CAS and ownership. */
export async function saveReviewSourceText(ctx: Awaited<ReturnType<typeof reviewContext>>, expected:string, ledgers:any) {
    if(!mutable(ctx.project)||ctx.project.updated_at!==expected)throw Error('프로젝트가 변경되었거나 제출되었습니다.')
    if(!ledgers||typeof ledgers!=='object'||Array.isArray(ledgers)||!Object.keys(ledgers).length||Object.keys(ledgers).length>1000)throw Error('원작 문장 목록을 확인하세요.')
    if(ctx.assets.some(a=>a.metadata?.kind===REVIEW_RUN&&['planning','submitting','queued'].includes(a.metadata.state)))throw Error('진행 중인 제작의 원문은 변경할 수 없습니다.')
    const payload=ctx.project.project_payload||{},settings=payload.render_settings||{},available=reviewSourceAssets(ctx.project,ctx.assets)
    for(const [number,ledger]of Object.entries(ledgers)){
        if(!ctx.scenes.some(s=>String(s.scene_number)===number))throw Error('원문을 연결할 씬을 확인하세요.')
        const subtitles=(payload.subtitles||[]).filter((s:any)=>String(s.scene_number)===number)
        validateSourceText(ledger,subtitles,Object.fromEntries(available.map(a=>[a.id,a.metadata?.sha256])))
    }
    const next={...payload,render_settings:{...settings,webtoon_source_text:{...settings.webtoon_source_text,...ledgers}}}
    const saved=await db.from('std_projects').update({project_payload:next,updated_at:new Date().toISOString()}).eq('id',ctx.project.id).eq('employee_email',ctx.project.employee_email).eq('updated_at',expected).is('submitted_at',null).select('*').maybeSingle()
    if(saved.error||!saved.data)throw Error('원문 저장 중 다른 편집이 발생했습니다. 최신 내용을 확인하세요.')
    ctx.project=saved.data
    return saved.data
}
