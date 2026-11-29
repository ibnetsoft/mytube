'use client'

import { useEffect, useState } from 'react'
import type { MotionActivity } from '@/lib/stdMotionJobStatus'
import { startVisiblePolling } from '@/lib/stdVisiblePolling'

type JobStatus = { state: string; phase: string; progress: string; activity: MotionActivity | null;
    heartbeat_at?: string; rendered_scenes: number; total_scenes?: number; effect_pending_scenes?: number; error?: string }

export default function StdAeRenderProgress({ projectId, headers }: { projectId: string; headers: Record<string, string> }) {
    const [status, setStatus] = useState<{ job: JobStatus | null; checkedAt: number; unavailable: boolean }>({ job: null, checkedAt: 0, unavailable: false })
    const headerKey = JSON.stringify(headers)
    useEffect(() => startVisiblePolling(async signal => {
        try {
            const response = await fetch(`/api/std/projects/${projectId}/motion-automation`, { headers: JSON.parse(headerKey), signal })
            if (!response.ok) throw Error('Motion status unavailable')
            const { job }: { job: JobStatus | null } = await response.json()
            if (!signal.aborted) setStatus({ job, checkedAt: Date.now(), unavailable: false })
            return job?.state === 'processing' ? 3000 : job?.state === 'queued' ? 6000 : 30000
        } catch (error) {
            if (!signal.aborted) setStatus(previous => ({ ...previous, unavailable: true }))
            throw error
        }
    }, 3000), [projectId, headerKey])

    const job = status.job
    if (!job) return null
    const heartbeat = Date.parse(job.heartbeat_at || '')
    const running = !status.unavailable && job.state === 'processing' && Number.isFinite(heartbeat) && status.checkedAt - heartbeat < 60000
    const stateLabel: Record<string, string> = { queued: '워커 대기', processing: running ? '작업 중' : '워커 응답 대기',
        needs_review: '보완 필요', failed: '작업 오류', complete: '렌더 완료', cancelled: '작업 중단', awaiting_worker_update: '렌더 워커 업데이트 필요' }
    const activity = running ? job.activity : null
    return <section role="status" className="space-y-1 rounded-xl border border-cyan-400/30 bg-[#101722] p-3 text-sm text-slate-200">
        <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-cyan-200">통합워커 · {status.unavailable ? '상태 갱신 대기' : stateLabel[job.state] || job.state}</span>
            {running ? <span aria-hidden="true" className="inline-flex gap-1">{[0, 1, 2].map(i => <span key={i} className="size-1 rounded-full bg-cyan-300 motion-safe:animate-bounce" style={{ animationDelay: `${i * 150}ms` }} />)}</span> : null}
            {job.total_scenes ? <span className="text-xs text-slate-400">컷 출력 {job.rendered_scenes}/{job.total_scenes}씬</span> : null}
            {job.effect_pending_scenes ? <span className="text-xs text-amber-200">효과 보완 {job.effect_pending_scenes}씬</span> : null}
        </div>
        {activity ? <>
            <p className="font-medium">{activity.scene_number}씬{activity.scene_title ? ` · ${activity.scene_title}` : ''} · {activity.action}</p>
            {activity.effects.length ? <p className="text-cyan-100">{activity.effects.join(' · ')}</p> : null}
        </> : job.progress ? <p>{job.progress}</p> : null}
        {job.error ? <p className="text-amber-200">{job.error}</p> : null}
    </section>
}
