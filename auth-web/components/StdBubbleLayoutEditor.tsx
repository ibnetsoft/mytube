'use client'
import { useEffect, useRef, useState } from 'react'
import { clampBubbleBox, type BubbleBox, type EditableBubbles } from '@/lib/stdEditableBubbles'

type LayoutData = { ready: boolean; message?: string; composition: EditableBubbles; revision: string; applied_revision: string | null; urls: Record<string, string> }
export default function StdBubbleLayoutEditor({ projectId, scene, headers, onClose }: {
    projectId: string; scene: number; headers: Record<string, string>; onClose: () => void
}) {
    const endpoint = `/api/std/projects/${projectId}/bubble-layout?scene=${scene}`
    const [data, setData] = useState<LayoutData | null>(null), [active, setActive] = useState(0), [busy, setBusy] = useState(false)
    const [notice, setNotice] = useState(''), [error, setError] = useState(''), [dirty, setDirty] = useState(false), [seconds, setSeconds] = useState(0)
    const [playing, setPlaying] = useState(false)
    const video = useRef<HTMLVideoElement>(null), stage = useRef<HTMLDivElement>(null), close = useRef<HTMLButtonElement>(null)
    const drag = useRef<{ x: number; y: number; box: BubbleBox; resize: boolean; id: number; index: number; width: number; height: number } | null>(null)
    useEffect(() => {
        const abort = new AbortController(); close.current?.focus()
        fetch(endpoint, { headers, signal: abort.signal, cache: 'no-store' }).then(async r => { const value = await r.json(); if (!r.ok) throw Error(value.error); return value })
            .then(value => { if (!abort.signal.aborted) setData(value) }).catch(e => { if (!abort.signal.aborted) setError(e.message) })
        return () => abort.abort()
    }, [endpoint, headers])
    const composition = data?.composition, cue = composition?.cues[active]
    useEffect(() => {
        if (!playing) return
        let raf = 0, last = -1
        const tick = () => { const t = video.current?.currentTime ?? 0, frame = Math.floor(t * (composition?.fps || 24)); if (frame !== last) { last = frame; setSeconds(t) } raf = requestAnimationFrame(tick) }
        raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf)
    }, [playing, composition?.fps])
    const select = (index: number) => {
        setActive(index); const c = composition?.cues[index]
        if (c && video.current && composition) { const time = (c.start_frame + Math.min(8, (c.end_frame - c.start_frame) / 2)) / composition.fps; video.current.pause(); video.current.currentTime = time; setSeconds(time) }
    }
    const change = (box: BubbleBox, index = active) => {
        setData(previous => previous && ({ ...previous, composition: { ...previous.composition, cues: previous.composition.cues.map((c, i) => i === index ? { ...c, box: clampBubbleBox(box) } : c) } }))
        setDirty(true); setNotice('')
    }
    async function save(render: boolean) {
        if (!data || !composition) return
        setBusy(true); setError(''); video.current?.pause()
        try {
            let revision = data.revision
            if (dirty) {
                const res = await fetch(endpoint, { method: 'PUT', headers, body: JSON.stringify({ revision, cues: composition.cues.map(c => ({ id: c.id, box: c.box })) }) }), result = await res.json()
                if (!res.ok) throw Error(result.error)
                revision = result.revision; setData(previous => previous && ({ ...previous, revision, composition: result.composition })); setDirty(false)
            }
            if (render) {
                setNotice('저장한 위치로 씬 영상을 합성하고 있습니다…')
                const res = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ revision }) }), result = await res.json()
                if (!res.ok) throw Error(result.error)
                setData(previous => previous && ({ ...previous, applied_revision: revision }))
                if (result.asset) window.dispatchEvent(new CustomEvent('std-bubble-layout-applied', { detail: { projectId, asset: result.asset } }))
                setNotice('씬 영상에 반영했습니다. 전체 렌더를 새로 실행하면 최종 영상에도 적용됩니다.')
            } else setNotice('배치를 저장했습니다. 씬 영상에 반영을 누르면 영상이 바뀝니다.')
        } catch (e) { setError(e instanceof Error ? e.message : '저장하지 못했습니다.') }
        finally { setBusy(false) }
    }
    return <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 p-3" onClick={e => e.stopPropagation()}>
        <section role="dialog" aria-modal="true" aria-label={`씬 ${scene} 말풍선 위치·크기 편집`} className="max-h-[94vh] w-full max-w-5xl overflow-auto rounded-xl border border-cyan-400/40 bg-[#121923] p-4 text-sm text-white"
            onKeyDown={event => { if (event.key === 'Escape' && !busy) onClose(); if (event.key === 'Tab') { const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled),input:not(:disabled),[tabindex="0"]')); const first = controls[0], last = controls.at(-1); if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() } } }}>
            <div className="mb-3 flex items-center justify-between gap-3"><h2 className="text-lg font-bold">씬 {scene} · 말풍선 위치·크기</h2><button ref={close} type="button" onClick={onClose} disabled={busy} className="rounded border border-white/25 px-3 py-1">닫기</button></div>
            {!data && !error && <p role="status">말풍선 편집 소스를 불러오고 있습니다…</p>}
            {data && !data.ready && <p>{data.message}</p>}
            {data?.ready && composition && cue && <>
                <label className="mb-3 block">대사 선택<select aria-label="편집할 말풍선 대사" className="mt-1 block w-full rounded bg-slate-800 p-2" value={active} disabled={busy} onChange={e => select(Number(e.target.value))}>
                    {composition.cues.map((c, i) => <option key={c.id} value={i}>{c.speaker} · {c.text}</option>)}
                </select></label>
                <p className="mb-2 text-xs text-slate-300">말풍선을 끌어 위치를 옮기고, 오른쪽 아래 손잡이로 크기를 조절하세요. 방향키로 미세 이동할 수 있습니다.</p>
                <div ref={stage} className="relative mx-auto w-full overflow-hidden bg-black" style={{ aspectRatio: `${composition.width}/${composition.height}` }}>
                    <video ref={video} src={data.urls[composition.clean_asset_id]} muted playsInline preload="auto" className="absolute inset-0 h-full w-full"
                        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
                        onLoadedMetadata={() => select(active)}
                        onLoadedData={() => select(active)} onTimeUpdate={e => setSeconds(e.currentTarget.currentTime)} />
                    {composition.cues.map((c, i) => {
                        const selected = i === active, visible = seconds >= c.start_frame / composition.fps && seconds < c.end_frame / composition.fps
                        if (!visible && (!selected || playing)) return null
                        const frame = seconds * composition.fps, opacity = Math.max(0, Math.min(1, c.fade_in_frames ? (frame - c.start_frame) / c.fade_in_frames : 1, c.fade_out_frames ? (c.end_frame - frame) / c.fade_out_frames : 1))
                        return <div key={c.id} role="button" aria-label={`${c.speaker} 말풍선 이동`} tabIndex={selected ? 0 : -1}
                            className={`absolute touch-none ${selected ? 'outline outline-2 outline-cyan-400 cursor-move' : 'pointer-events-none'}`}
                            style={{ left: `${c.box.x * 100}%`, top: `${c.box.y * 100}%`, width: `${c.box.width * 100}%`, height: `${c.box.height * 100}%`, opacity: selected && !playing ? 1 : opacity }}
                            onPointerDown={e => { if (busy || !stage.current) return; e.preventDefault(); e.stopPropagation(); setActive(i); video.current?.pause(); const r = stage.current.getBoundingClientRect(); drag.current = { x: e.clientX, y: e.clientY, box: c.box, resize: (e.target as HTMLElement).dataset.resize === 'true', id: e.pointerId, index: i, width: r.width, height: r.height }; e.currentTarget.setPointerCapture(e.pointerId) }}
                            onPointerMove={e => { const d = drag.current; if (!d || d.id !== e.pointerId) return; const dx = (e.clientX - d.x) / d.width, dy = (e.clientY - d.y) / d.height; if (d.resize) { const factor = Math.max(.2, Math.min(3, 1 + Math.max(dx / d.box.width, dy / d.box.height))); const factorBound = Math.min(factor, (1 - d.box.x) / d.box.width, (1 - d.box.y) / d.box.height); change({ ...d.box, width: d.box.width * factorBound, height: d.box.height * factorBound }, d.index) } else change({ ...d.box, x: d.box.x + dx, y: d.box.y + dy }, d.index) }}
                            onPointerUp={e => { drag.current = null; if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId) }} onPointerCancel={() => { drag.current = null }}
                            onKeyDown={e => { if (busy || !e.key.startsWith('Arrow')) return; e.preventDefault(); const d = e.shiftKey ? .02 : .003; change({ ...c.box, x: c.box.x + (e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0), y: c.box.y + (e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0) }, i) }}>
                            <img src={data.urls[c.image_asset_id]} draggable={false} alt={c.text} className="pointer-events-none h-full w-full" />
                            {selected && <span data-resize="true" className="absolute -bottom-1 -right-1 h-5 w-5 cursor-se-resize rounded border-2 border-white bg-cyan-500" />}
                        </div>
                    })}
                </div>
                <div className="my-2 flex items-center gap-2"><button type="button" disabled={busy} className="rounded border border-white/25 px-3 py-1" onClick={() => { if (video.current?.paused) void video.current.play().catch(() => setError('영상 재생을 시작하지 못했습니다.')); else video.current?.pause() }}>재생 / 정지</button>
                    <input aria-label="씬 미리보기 시간" type="range" min="0" max={composition.frames / composition.fps - 1 / composition.fps} step={1 / composition.fps} value={seconds} disabled={busy} className="flex-1" onChange={e => { const t = Number(e.target.value); if (video.current) { video.current.pause(); video.current.currentTime = t } setSeconds(t) }} /><span>{seconds.toFixed(2)}초</span></div>
                <div className="flex flex-wrap items-center gap-3 text-xs">{(['x', 'y', 'width', 'height'] as const).map((key, i) => <label key={key}>{['가로 위치', '세로 위치', '너비', '높이'][i]} % <input type="number" aria-label={['말풍선 가로 위치', '말풍선 세로 위치', '말풍선 너비', '말풍선 높이'][i]} min="0" max="100" step="0.1" disabled={busy} value={Number((cue.box[key] * 100).toFixed(1))} className="w-16 rounded bg-slate-800 p-1" onChange={e => change({ ...cue.box, [key]: Number(e.target.value) / 100 })} /></label>)}
                    <button type="button" disabled={busy} className="rounded border border-white/25 px-2 py-1" onClick={() => change(cue.default_box)}>선택 말풍선 원래 위치</button></div>
                <div className="mt-4 flex flex-wrap items-center gap-2"><button type="button" disabled={busy || !dirty} className="rounded bg-slate-700 px-4 py-2 disabled:opacity-40" onClick={() => void save(false)}>배치 저장</button>
                    <button type="button" disabled={busy || (!dirty && data.revision === data.applied_revision)} className="rounded bg-cyan-700 px-4 py-2 font-bold disabled:opacity-40" onClick={() => void save(true)}>{busy ? '처리 중…' : '저장하고 씬 영상에 반영'}</button>
                    <span className="text-xs text-slate-400">{dirty ? '저장 전' : data.applied_revision === data.revision ? '씬 반영 완료' : '저장한 배치 · 씬 반영 대기'}</span></div>
                <p className="mt-2 text-xs text-slate-400">목소리와 대사 시간은 유지됩니다. 기존 전체 영상은 보존되며, 최종본은 전체 렌더를 새로 실행해야 바뀝니다. 미리보기는 영상만 재생합니다.</p>
            </>}
            {notice && <p role="status" className="mt-3 text-cyan-200">{notice}</p>}{error && <p role="alert" className="mt-3 text-amber-200">{error}</p>}
        </section>
    </div>
}
