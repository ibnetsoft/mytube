'use client'
import { useEffect, useState } from 'react'

type Note = { row?: number; scene_number?: number; start: number; end: number; message: string }
type Review = { state: string; quality_notes: Note[]; error?: string }
type Snapshot = Review & { context: string; authContext?: Record<string, string> }
const time = (n: number) => `${Math.floor(n / 60)}:${(n % 60).toFixed(2).padStart(5, '0')}`

/** Only current source-bound uncertainties. This component has no editing API. */
export default function SpeechTimingNotes({ projectId, sourceVersion, audioId, headers }: { projectId: string; sourceVersion?: string; audioId?: string; headers?: Record<string, string> }) {
    const context = `${projectId}|${sourceVersion || ''}|${audioId || ''}`
    const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
    const review = snapshot?.context === context && snapshot.authContext === headers ? snapshot : null
    useEffect(() => {
        let disposed = false, timer: ReturnType<typeof setTimeout>
        const controller = new AbortController()
        const setReview = (value: Review | null) => setSnapshot(value ? { ...value, context, authContext: headers } : null)
        setReview(null)
        const load = async () => {
            if (document.hidden) { timer = setTimeout(load, 30000); return }
            try {
                const response = await fetch(`/api/std/projects/${encodeURIComponent(projectId)}/speech-timing`,
                    { cache: 'no-store', signal: controller.signal, headers })
                const body = await response.json()
                if (disposed) return
                if (!response.ok) setReview({ state: 'unavailable', quality_notes: [], error: body.error })
                else if ((audioId && body.audio_id && audioId !== body.audio_id)
                    || (sourceVersion && body.project_updated_at && Date.parse(sourceVersion) !== Date.parse(body.project_updated_at))) setReview(null)
                else setReview(body)
                // Also fence changes made in another tab or worker. Hidden tabs
                // do not read the database; source changes clear notes immediately.
                timer = setTimeout(load, response.ok && ['completed', 'not_applicable', 'not_queued'].includes(body.state) ? 120000 : 30000)
            } catch (error) {
                if (!disposed) { setReview({ state: 'unavailable', quality_notes: [], error: '타이밍 보조 검증 연결을 확인하지 못했습니다.' }); timer = setTimeout(load, 60000) }
            }
        }
        load()
        return () => { disposed = true; controller.abort(); clearTimeout(timer) }
    }, [projectId, sourceVersion, audioId, headers, context])
    const notes = review?.quality_notes || []
    if (!notes.length && !review?.error) return null
    return <aside aria-label="대사 타이밍 품질 메모" className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
        <h3 className="font-semibold">대사 타이밍 · 확인이 필요한 구간</h3>
        <p className="mt-1 text-xs opacity-75">자동 검증의 추정 결과입니다. 원본 음성과 확정 타이밍은 유지됩니다.</p>
        {review?.error && <p role="status" className="mt-2">{review.error}</p>}
        {!!notes.length && <ul className="mt-3 space-y-2">{notes.map((note, i) => <li key={i}>
            <span className="font-medium">{note.scene_number ? `${note.scene_number}씬 · ` : ''}{note.row != null ? `${note.row + 1}번 대사 · ` : ''}{time(note.start)}–{time(note.end)}</span>
            <span className="ml-2">{note.message}</span>
        </li>)}</ul>}
    </aside>
}
