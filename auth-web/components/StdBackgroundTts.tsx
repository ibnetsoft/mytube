'use client'
import { useEffect, useRef } from 'react'
import { TtsNotice, ttsNoticeCopy } from './StdTtsNotice'
import { ttsNoticeAcknowledged } from '@/lib/stdTtsNoticeAcknowledgement'
import { formatTtsErrorMessage } from '@/lib/stdTtsErrorMessage'
import { localizeStdActionError } from '@/lib/stdActionFeedback'
import { startVisiblePolling, pollingSessionAllowed, denyPollingSession } from '@/lib/stdVisiblePolling'

export default function StdBackgroundTts({ projectId, projectTitle, headers, locale, refreshKey, onBusy, onNotice, onComplete }: {
    projectId: string; projectTitle: string; headers: Record<string, string>; locale: string; refreshKey: number
    onBusy: (busy: boolean) => void; onNotice: (notice: TtsNotice) => void
    onComplete?: () => void
}) {
    const delivered = useRef('')
    const completion = useRef(onComplete)
    completion.current = onComplete
    const authScope = JSON.stringify([headers.Authorization || '', headers['x-impersonate-email'] || ''])
    const current=useRef({headers,projectTitle,locale,onBusy,onNotice});current.current={headers,projectTitle,locale,onBusy,onNotice}
    useEffect(() => {
        if (!projectId) { onBusy(false); return }
        const headers=current.current.headers
        if (!pollingSessionAllowed(headers)) { onBusy(false);return }
        let stopped = false
        const stop = startVisiblePolling(async signal => {
            const {locale,projectTitle,onBusy,onNotice}=current.current
            if(!pollingSessionAllowed(headers))throw denyPollingSession(headers)
            const res = await fetch(`/api/std/projects/${projectId}/tts/jobs`, { headers, cache: 'no-store', signal })
            if ([401,403].includes(res.status)) { if(!stopped&&!signal.aborted)onBusy(false);throw denyPollingSession(headers) }
            if (!res.ok) throw new Error('Status unavailable')
            const result = await res.json()
            if (result.success !== true || !Object.prototype.hasOwnProperty.call(result, 'job')) throw new Error('Invalid TTS status')
            if (stopped || signal.aborted) return
            const { job } = result
            const active = job && ['queued', 'processing'].includes(job.status)
            onBusy(Boolean(active))
            if (job && (active || (delivered.current !== job.id && !ttsNoticeAcknowledged(window.localStorage, projectId, job.id)))) {
                const copy = ttsNoticeCopy(locale)
                onNotice({ projectId, projectTitle, background: true, jobId: job.id,
                    phase: active ? 'running' : job.status === 'completed' ? 'success' : 'error',
                    detail: active ? `${copy.progress(job.ready, job.total)}${job.ready === job.total ? ` · ${copy.assembling}` : ''}`
                        : job.status === 'completed' ? `${copy.saved} ${copy.counts(job.reused, job.generated)}` : localizeStdActionError(formatTtsErrorMessage(job.error || 'TTS generation failed'), locale, 'tts') })
                if (!active) {
                    delivered.current = job.id
                    if (job.status === 'completed') completion.current?.()
                }
            }
            return active ? 10000 : 300000
        }, 10000)
        // Pausing observation never cancels the durable server job.
        return () => { stopped = true; stop(); onBusy(false) }
    }, [projectId, authScope, refreshKey])
    return null
}
