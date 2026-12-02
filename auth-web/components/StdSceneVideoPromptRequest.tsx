'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Loader2, RefreshCw, WandSparkles } from 'lucide-react'
import type { SupportedLocale } from '@/lib/i18n'
import { createSceneEffectUi } from '@/lib/stdSceneEffectUi'
import { startVisiblePolling } from '@/lib/stdVisiblePolling'

type Job = { id: string; state: string; instructions: string; source_url: string; duration: number; aspect: string; camera: string; error: string;
    validation?: { source_observation: string; limitations: string[] } | null;
    result: { prompt: string; source_observation: string; limitations: string[] } | null }
type Props = { projectId: string; scene: number; imageUrl?: string | null; duration: number; aspect: string; camera: string; prompt: string;
    instructions: string; onInstructions: (text: string) => void; onUse: (prompt: string) => void; headers: Record<string, string>; locale?: SupportedLocale }
const statusLabels: Record<string, string> = { queued: '프롬프트 작성 대기', processing: '원화를 보며 프롬프트 작성 중', ready: '프롬프트 초안 도착', failed: '작성 요청 확인 필요', stale: '씬 변경 · 다시 요청 필요' }

export default function StdSceneVideoPromptRequest(props: Props) {
    const ui = createSceneEffectUi(props.locale)
    const [job, setJob] = useState<Job | null>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [uncertain, setUncertain] = useState(false)
    const [used, setUsed] = useState('')
    const posting = useRef(false), version = useRef(0), mounted = useRef(true), touched = useRef(false)
    const latest = useRef(props)
    latest.current = props
    const headers = JSON.stringify(props.headers)
    const endpoint = `/api/std/projects/${encodeURIComponent(props.projectId)}/video-prompt?scene=${props.scene}`
    const active = ['queued', 'processing'].includes(job?.state || '')
    const refresh = useCallback(async (signal?: AbortSignal) => {
        if (posting.current) return 3000
        const revision = ++version.current
        const response = await fetch(endpoint, { headers: JSON.parse(headers), signal, cache: 'no-store' })
        const data = await response.json()
        if (!response.ok) throw Error(data.error || '작성 요청 상태를 불러오지 못했습니다.')
        if (!signal?.aborted && mounted.current && revision === version.current) {
            setJob(data.job); setUncertain(false); setError('')
            if (!touched.current && !latest.current.instructions && data.job?.instructions) latest.current.onInstructions(data.job.instructions)
        }
        return ['queued', 'processing'].includes(data.job?.state) ? 3000 : 30000
    }, [endpoint, headers])
    useEffect(() => {
        mounted.current = true
        const stop = startVisiblePolling(async signal => {
            try { return await refresh(signal) }
            catch { if (!signal.aborted && mounted.current) setError('작성 요청 상태를 불러오지 못했습니다.'); return 15000 }
        }, 3000)
        return () => { mounted.current = false; version.current++; stop() }
    }, [refresh, active])

    const matches = job?.source_url === props.imageUrl && job?.duration === props.duration && job?.aspect === props.aspect
        && job?.camera === props.camera && job?.instructions === props.instructions.trim()
    async function request() {
        if (posting.current || active || uncertain || !props.instructions.trim() || !props.imageUrl) return
        posting.current = true; version.current++; setBusy(true); setError(''); setUsed('')
        try {
            const response = await fetch(endpoint, { method: 'POST', headers: { ...JSON.parse(headers), 'Content-Type': 'application/json' },
                body: JSON.stringify({ scene_number: props.scene, image_url: props.imageUrl, instructions: props.instructions,
                    existing_prompt: props.prompt, duration: props.duration, aspect: props.aspect, camera: props.camera,
                    ...(['failed', 'stale'].includes(job?.state || '') ? { retry_of: job!.id } : {}) }) })
            const data = await response.json()
            if (!mounted.current) return
            if (!response.ok) throw Error(data.error || '프롬프트 작성 요청을 확인하지 못했습니다.')
            setJob(data.job)
        } catch (issue) {
            if (mounted.current) { setError(issue instanceof Error ? issue.message : '프롬프트 작성 요청을 확인하지 못했습니다.'); setUncertain(true) }
        } finally {
            posting.current = false
            if (mounted.current) setBusy(false)
        }
    }
    return <section aria-label={ui('영상 프롬프트 작성 요청')} className="mb-4 rounded-xl border border-violet-400/20 bg-violet-400/[0.06] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="flex items-center gap-2 text-sm font-medium text-violet-100"><WandSparkles size={16} aria-hidden="true" />{ui('프롬프트도 작성해 드릴까요?')}</h3>
            <span className="text-xs text-slate-400">{ui('로컬 Codex 대본 워커')}</span></div>
        <label className="mt-3 block text-sm text-slate-300">{ui('원하는 동작 · 추가 요청')}
            <textarea aria-label={ui('원하는 동작 · 추가 요청')} value={props.instructions} maxLength={1200} rows={2}
                onChange={event => { touched.current = true; props.onInstructions(event.target.value); setUsed('') }}
                placeholder={ui('예: 팔짱을 끼고 눈을 깜빡이게. 얼굴과 의상은 그대로 유지해 주세요.')}
                className="mt-2 w-full resize-y rounded-lg border border-white/10 bg-[#10151e] px-3 py-2.5 text-sm leading-6 text-white outline-none placeholder:text-slate-600 focus:border-violet-400" />
        </label>
        <div className="mt-3 flex flex-wrap items-center gap-3"><button type="button" onClick={() => void request()}
            disabled={busy || active || uncertain || !props.imageUrl || !props.instructions.trim()}
            className="inline-flex items-center gap-2 rounded-lg border border-violet-400/30 bg-violet-500/15 px-3 py-2 text-sm font-medium text-violet-100 hover:bg-violet-500/25 disabled:opacity-40">
            {busy || active ? <Loader2 size={15} className="motion-safe:animate-spin" aria-hidden="true" /> : <WandSparkles size={15} aria-hidden="true" />}
            {ui(busy ? '작성 요청 중…' : active ? statusLabels[job!.state] : '프롬프트 작성 요청')}</button>
            {job && !active && <span role="status" className="text-xs text-violet-200">{ui(statusLabels[job.state] || '작성 요청 확인 필요')}</span>}
        </div>
        <p className="mt-2 text-xs leading-5 text-slate-400">{ui('현재 원화와 선택한 영상 설정으로 프롬프트 초안을 작성합니다. 작성된 초안을 확인한 뒤 아래 입력란에 반영하세요.')}</p>
        {active && <p role="status" className="mt-3 text-sm text-violet-200">{ui('대본 워커에서 순서대로 작성합니다. 창을 닫아도 요청은 유지됩니다.')}</p>}
        {job?.error && <p role="status" className="mt-3 text-sm text-amber-200">{ui(job.error)}</p>}
        {job?.state === 'failed' && job.validation && <div className="mt-2 rounded-lg border border-amber-300/15 p-3 text-xs leading-5 text-amber-100">
            <p className="font-medium">{ui('작성할 수 없는 이유')}</p>
            {job.validation.limitations.map((note, i) => <p key={i} className="mt-2">{note}</p>)}
            {job.validation.source_observation && <details className="mt-2 text-slate-400"><summary className="cursor-pointer">{ui('원화에서 확인한 내용')}</summary><p className="mt-2">{job.validation.source_observation}</p></details>}
        </div>}
        {error && <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-amber-200"><p role="alert">{ui(error)}</p>
            <button type="button" disabled={busy} onClick={() => void refresh().catch(() => setError('작성 요청 상태를 불러오지 못했습니다.'))} className="inline-flex items-center gap-1 underline"><RefreshCw size={13} />{ui('상태 다시 확인')}</button></div>}
        {job?.state === 'ready' && job.result && <div className="mt-4 border-t border-violet-400/15 pt-4">
            <p className="mb-2 text-sm font-medium text-violet-100">{ui('작성된 프롬프트 초안')}</p>
            <pre className="max-h-44 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-[#10151e] p-3 font-sans text-sm leading-6 text-slate-200">{job.result.prompt}</pre>
            <details className="mt-2 text-xs leading-5 text-slate-400"><summary className="cursor-pointer">{ui('원화에서 확인한 내용')}</summary><p className="mt-2">{job.result.source_observation}</p></details>
            {job.result.limitations?.map((note, i) => <p key={i} className="mt-2 text-xs leading-5 text-amber-200">{note}</p>)}
            {!matches && <p className="mt-2 text-xs text-amber-200">{ui('원화·동작 또는 영상 설정이 달라졌습니다. 현재 조건으로 다시 요청하세요.')}</p>}
            <button type="button" disabled={!matches || used === job.id} onClick={() => { props.onUse(job.result!.prompt); setUsed(job.id) }}
                className="mt-3 inline-flex items-center gap-2 rounded-lg bg-violet-700 px-3 py-2 text-sm text-white hover:bg-violet-600 disabled:opacity-40"><Check size={15} aria-hidden="true" />{ui(used === job.id ? '입력란에 반영됨' : '이 프롬프트 사용')}</button>
            <p className="mt-2 text-xs text-slate-400">{ui('사용자가 입력한 프롬프트는 이 버튼을 누르기 전까지 바뀌지 않습니다.')}</p>
        </div>}
    </section>
}
