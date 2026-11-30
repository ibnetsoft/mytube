
'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { startVisiblePolling } from '@/lib/stdVisiblePolling'
import StdSceneWhipEditor from './StdSceneWhipEditor'
import type { SceneWhip } from '@/lib/stdSceneWhip'
import StdSceneTypographyEditor from './StdSceneTypographyEditor'
import { needsBrushOutline, type EffectText } from '@/lib/stdEffectText'
import StdSceneBubblePicker, { type BubbleLine } from './StdSceneBubblePicker'
import type { BubbleChoice } from '@/lib/stdEditorBubbles'
import type { MotionActivity } from '@/lib/stdMotionJobStatus'
import type { StdSceneEffectDirection } from '@/lib/stdSceneEffectChoice'

type Status = { id: string; direction: string | null; scene_effect_directions?: StdSceneEffectDirection[]; bubble_choices?: BubbleChoice[]; effect_texts?: EffectText[]; whip_pan?: SceneWhip | null; effect_text_outline_version?: number; state: string; heartbeat: string; activity: MotionActivity | null;
    error: string | null; clip: string | null; effects: string[]; notes: string[] }
type Draft = { direction?: string; bubble_choices?: BubbleChoice[]; effect_texts?: EffectText[]; whip_pan?: SceneWhip | null; base: string | null }

export function useStdSceneAe(projectId: string, headers: Record<string, string>, active: boolean) {
    const endpoint = '/api/std/projects/' + projectId + '/scene-ae'
    const [status, setStatus] = useState<Record<number, Status>>({})
    const [drafts, setDrafts] = useState<Record<number, Draft>>({})
    const [saving, setSaving] = useState(false)
    const [notice, setNotice] = useState('')
    const [loaded, setLoaded] = useState(false)
    const posting = useRef(false)
    const [offline, setOffline] = useState(false)
    const request = useRef(0)
    const project = useRef(projectId)
    project.current = projectId

    useEffect(() => {
        request.current++
        posting.current = false
        setDrafts({}); setStatus({}); setSaving(false); setNotice(''); setLoaded(false); setOffline(false)
    }, [projectId])

    const refresh = useCallback(async (signal?: AbortSignal) => {
        const revision = ++request.current
        try {
            const res = await fetch(endpoint, { headers, signal })
            if (!res.ok) throw Error('씬 AE 작업 상태를 불러오지 못했습니다.')
            const { scenes } = await res.json()
            if (!signal?.aborted && revision === request.current) {
                setLoaded(true); setStatus(scenes); setOffline(false)
            }
            return (Object.values(scenes) as Status[]).some(s => s.state === 'processing' || s.state === 'queued') ? 3000 : 30000
        } catch (error) {
            if (!signal?.aborted && revision === request.current) setOffline(true)
            throw error
        }
    }, [endpoint, headers])

    useEffect(() => {
        if (active && projectId) return startVisiblePolling(refresh, 3000)
    }, [active, projectId, refresh])

    const update = (number: number, change: Partial<Draft>) => {
        setDrafts(previous => {
            const next = { ...previous }
            const draft = { ...previous[number], ...change, base: previous[number]?.base ?? status[number]?.id ?? null }
            if (draft.direction === undefined && draft.bubble_choices === undefined && draft.effect_texts === undefined && draft.whip_pan === undefined) delete next[number]
            else next[number] = draft
            return next
        })
    }
    const edit = (number: number, direction: string, saved: string) =>
        update(number, { direction: saved.trim() === direction.trim() ? undefined : direction })
    const editBubbles = (number: number, choices: BubbleChoice[]) =>
        update(number, { bubble_choices: JSON.stringify(choices) === JSON.stringify(status[number]?.bubble_choices || []) ? undefined : choices })
    const editEffectTexts = (number: number, items: EffectText[]) =>
        update(number, { effect_texts: JSON.stringify(items) === JSON.stringify(status[number]?.effect_texts || []) ? undefined : items })
    const editWhipPan = (number: number, value: SceneWhip | null) =>
        update(number, { whip_pan: JSON.stringify(value) === JSON.stringify(status[number]?.whip_pan ?? null) ? undefined : value })
    const save = async (number?: number, retry = false) => {
        const chosen = Object.entries(drafts).filter(([scene]) => number === undefined || Number(scene) === number)
        const edits: ({ scene: number; retry?: boolean } & Draft)[] = chosen.map(([scene, draft]) => ({ scene: Number(scene), ...draft }))
        const last = number === undefined ? null : status[number]
        if (retry && number !== undefined && !chosen.length) edits.push({ scene: number, base: last?.id ?? null, retry: true })
        if (posting.current || !edits.length) return
        posting.current = true
        setSaving(true); setNotice('')
        try {
            const res = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ edits }) })
            const data = await res.json()
            if (project.current !== projectId) return
            if (!res.ok) throw Error(data.error || 'AE 지침을 저장하지 못했습니다.')
            setDrafts(previous => {
                const next = { ...previous }
                for (const [scene, sent] of chosen) if (next[Number(scene)] === sent) delete next[Number(scene)]
                return next
            })
            setNotice(data.registered.length ? data.registered.join('·') + '씬 AE 작업을 등록했습니다.' : '이미 같은 지침으로 등록된 작업이 있습니다.')
            await refresh().catch(() => {})
        } catch (error) {
            if (project.current === projectId) setNotice(error instanceof Error ? error.message : 'AE 지침을 저장하지 못했습니다.')
        } finally {
            if (project.current === projectId) { posting.current = false; setSaving(false) }
        }
    }
    const clipUrl = async (id: string) => {
        const res = await fetch(endpoint + '?clip=' + encodeURIComponent(id), { headers })
        if (!res.ok) throw Error('결과 클립을 불러오지 못했습니다. 다시 시도해 주세요.')
        return (await res.json()).url as string
    }
    return { status, drafts, saving, notice, loaded, offline, edit, editBubbles, editEffectTexts, editWhipPan, save, clipUrl }
}

export function StdSceneAeEditor({ scene, baseline, editor, lines = [], imageUrl, aspect, fps, effectDirections = [] }: {
    scene: number; baseline: string; editor: ReturnType<typeof useStdSceneAe>; lines?: BubbleLine[]; imageUrl?: string | null; aspect?: string; fps?: number; effectDirections?: StdSceneEffectDirection[]
}) {
    const job = editor.status[scene]
    const saved = job?.direction ?? baseline
    const draft = editor.drafts[scene]
    const previousDirections = job?.scene_effect_directions || []
    const selectedChanged = effectDirections.length !== previousDirections.length || effectDirections.some((d, i) => {
        const previous = previousDirections[i]
        return !previous || d.id !== previous.id || d.note !== previous.note || d.x !== previous.x || d.y !== previous.y || d.at !== previous.at
    })
    const updatedBrush = job?.state === 'ready' && !job.effect_text_outline_version && job.effect_texts?.some(needsBrushOutline)
    const running = !editor.offline && job?.state === 'processing' && Date.now() - Date.parse(job.heartbeat) < 60000
    const [expanded, setExpanded] = useState(false)
    const [player, setPlayer] = useState<{ clip: string; url: string } | null>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const open = async () => {
        if (!job?.clip) return
        if (player?.clip === job.clip) { setPlayer(null); return }
        setBusy(true); setError('')
        try { setPlayer({ clip: job.clip, url: await editor.clipUrl(job.clip) }) }
        catch (issue) { setError((issue as Error).message) }
        finally { setBusy(false) }
    }
    return <details className="my-1 rounded-md border border-cyan-500/30 bg-[#111923] px-2 py-1.5 text-xs text-slate-200"
        onClick={event => event.stopPropagation()} onToggle={event => setExpanded(event.currentTarget.open)}>
        <summary className="cursor-pointer text-cyan-200">
            AE 연출 지침{draft ? ' · 저장 전' : selectedChanged ? ' · 선택 연출 변경' : ''}
            {job?.state === 'queued' ? ' · 작업 대기' : running ? ' · 작업 중' :
                job?.state === 'processing' ? ' · 워커 응답 대기' : job?.state === 'failed' ? ' · 작업 오류' : job?.state === 'ready' && !selectedChanged ? ' · 재생 가능' : ''}
            {running && job.activity && ' · ' + (job.activity.effects[0] || job.activity.action)}
        </summary>
        {running && job.activity && <p role="status" className="my-1 text-cyan-100">
            {scene}씬 · {job.activity.action}{job.activity.effects.length > 0 && ' · ' + job.activity.effects.join(' · ')}
            <span aria-hidden="true" className="ml-1 inline-flex gap-1">{[0, 1, 2].map(i => <span key={i} className="size-1 rounded-full bg-cyan-300 motion-safe:animate-bounce" style={{ animationDelay: (i * 150) + 'ms' }} />)}</span>
        </p>}
        {editor.offline && <p role="status" className="mt-1 text-amber-200">작업 상태 연결을 다시 시도하고 있습니다.</p>}
        <label className="mt-2 block text-slate-300">씬 {scene} AE 지침
            <textarea className="mt-1 block w-full rounded border border-white/15 bg-[#10131a] p-2 text-white"
                rows={3} maxLength={3000} disabled={!editor.loaded || editor.saving}
                placeholder="효과 종류, 적용 위치, 시작 시점과 지속시간을 적어 주세요."
                value={draft?.direction ?? saved} onChange={event => editor.edit(scene, event.target.value, saved)} />
        </label>
        {expanded && <StdSceneWhipEditor imageUrl={imageUrl} aspect={aspect} fps={fps}
            value={draft?.whip_pan !== undefined ? draft.whip_pan : job?.whip_pan ?? null}
            disabled={!editor.loaded || editor.saving} onChange={value => editor.editWhipPan(scene,value)} />}
        {expanded && lines.length > 0 && <StdSceneBubblePicker lines={lines} imageUrl={imageUrl}
            choices={draft?.bubble_choices ?? job?.bubble_choices ?? []} disabled={!editor.loaded || editor.saving}
            onChange={choices => editor.editBubbles(scene, choices)} />}
        {expanded && <StdSceneTypographyEditor imageUrl={imageUrl}
            items={draft?.effect_texts ?? job?.effect_texts ?? []} disabled={!editor.loaded || editor.saving}
            onChange={items => editor.editEffectTexts(scene,items)} />}
        <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" className="rounded bg-cyan-800 px-2 py-1 text-white disabled:opacity-40"
                disabled={(!draft && !updatedBrush && !selectedChanged) || !editor.loaded || editor.saving} onClick={() => void editor.save(scene, !draft && (!!updatedBrush || selectedChanged))}>저장하고 이 씬 렌더</button>
            {job?.state === 'failed' && !draft && <button type="button" className="rounded bg-slate-700 px-2 py-1"
                disabled={editor.saving} onClick={() => void editor.save(scene, true)}>다시 시도</button>}
            {job?.clip && <button type="button" className="rounded bg-slate-700 px-2 py-1" disabled={busy}
                onClick={() => void open()}>{player?.clip === job.clip ? '클립 닫기' : job.clip === job.id && !selectedChanged ? 'AE 결과 재생' : '이전 결과 재생'}</button>}
        </div>
        {job?.error && <p className="mt-2 text-amber-200">{job.error}</p>}
        {job?.state === 'ready' && job.effects.length > 0 && <p className="mt-2 text-cyan-100">{job.effects.join(' · ')}</p>}
        {job?.state === 'ready' && job.notes.map(note => <p key={note} className="mt-1 text-amber-200">{note}</p>)}
        {error && <p role="alert" className="mt-2 text-amber-200">{error}</p>}
        {player && player.clip === job?.clip && <video key={player.clip} className="mt-2 aspect-video w-full max-w-xl rounded bg-black"
            controls autoPlay playsInline src={player.url} aria-label={scene + '씬 AE 결과 영상'} />}
    </details>
}
