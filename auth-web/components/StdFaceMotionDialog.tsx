'use client'

import { useEffect, useId, useRef, useState, type PointerEvent } from 'react'
import type { SupportedLocale } from '@/lib/i18n'
import { faceMotionLabels, isFaceBox, MAX_FACE_MOTION_CUES, parseFaceMotion, type FaceBox, type FaceMotionCue, type FaceMotionId } from '@/lib/stdFaceMotion'
import { createSceneEffectUi } from '@/lib/stdSceneEffectUi'
import { useScenePanelSources } from './useScenePanelSources'
import type { BubbleLine } from './StdSceneBubblePicker'

type Part = 'mouth' | 'left' | 'right'
const partLabels = { mouth: '입 영역', left: '화면 왼쪽 눈', right: '화면 오른쪽 눈' }
const button = 'rounded-md border border-white/15 px-3 py-2 hover:bg-slate-800 disabled:opacity-40'
const field = 'mt-1 block w-full rounded-md border border-white/15 bg-[#10151e] p-2'
const clamp = (value: number) => Math.max(0, Math.min(1, value))
type Point = [number, number]

type Props = {
    mode: FaceMotionId
    project: string
    headers: Record<string, string>
    scene: number
    seconds: number
    locale: SupportedLocale
    lines: BubbleLine[]
    value: FaceMotionCue[]
    onSave: (value: FaceMotionCue[]) => Promise<void>
    onClose: () => void
}

export default function StdFaceMotionDialog({ mode, project, headers, scene, seconds, locale, lines, value, onSave, onClose }: Props) {
    const ui = createSceneEffectUi(locale)
    const title = useId()
    const dialog = useRef<HTMLDialogElement>(null)
    const origin = useRef<Point | null>(null)
    const mouth = mode === 'editor_mouth_motion'
    const wholeLabel = faceMotionLabels[mode]
    const key = project + '/face-motion/' + scene
    const original = useScenePanelSources(project, headers, [{ number: scene, key }]).get(key)
    const fingerprint = original?.info?.source_fingerprint
    const [cues, setCues] = useState(value)
    const [editing, setEditing] = useState<number | null>(null)
    const [part, setPart] = useState<Part>(mouth ? 'mouth' : 'left')
    const [boxes, setBoxes] = useState<Partial<Record<Part, FaceBox>>>({})
    const [drawing, setDrawing] = useState<FaceBox | null>(null)
    const [zoomed, setZoomed] = useState(false)
    const [character, setCharacter] = useState('')
    const [rows, setRows] = useState<number[]>([])
    const [start, setStart] = useState('0')
    const [duration, setDuration] = useState(String(Math.min(.2, seconds)))
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
    const parts: Part[] = mouth ? ['mouth'] : ['left', 'right']
    const speakers = [...new Set(lines.map(line => line.speaker.trim()).filter(Boolean))]
    const selectedLines = lines.filter(line => line.speaker.trim() === character && rows.includes(line.row))
    const from = start.trim() ? Number(start) : NaN
    const span = duration.trim() ? Number(duration) : NaN
    const draft = { character: character.trim(), source_fingerprint: fingerprint,
        ...(mouth ? { mouth: boxes.mouth, dialogue: selectedLines.map(({ row, text }) => ({ row, text })) }
            : { left: boxes.left, right: boxes.right, start: from, duration: span }) }
    const hasDraft = editing !== null || Boolean(character || Object.keys(boxes).length || rows.length)
    const proposed = !hasDraft ? cues : editing === null
        ? [...cues, draft] : cues.map((cue, index) => index === editing ? draft : cue)
    const parsed = proposed.length ? parseFaceMotion(mode, proposed) : []
    const next = parsed?.every(cue => cue.source_fingerprint === fingerprint
        && ('mouth' in cue || cue.start + cue.duration <= seconds + 1e-6)) ? parsed : null

    useEffect(() => {
        const element = dialog.current
        element?.showModal()
        return () => element?.close()
    }, [])

    function resetDraft() {
        setEditing(null)
        setBoxes({})
        setCharacter('')
        setRows([])
        setPart(mouth ? 'mouth' : 'left')
        setStart('0')
        setDuration(String(Math.min(.2, seconds)))
        setError('')
    }
    function edit(cue: FaceMotionCue, index: number) {
        resetDraft()
        setEditing(index)
        setCharacter(cue.character)
        if ('mouth' in cue) {
            setRows(cue.dialogue.filter(saved => lines.some(line => line.row === saved.row && line.text === saved.text)).map(line => line.row))
            if (cue.source_fingerprint === fingerprint) setBoxes({ mouth: cue.mouth })
        } else {
            setStart(String(cue.start))
            setDuration(String(cue.duration))
            if (cue.source_fingerprint === fingerprint) setBoxes({ left: cue.left, right: cue.right })
        }
    }
    function coords(event: PointerEvent<HTMLDivElement>): Point {
        const rectangle = event.currentTarget.getBoundingClientRect()
        return [clamp((event.clientX - rectangle.left) / rectangle.width), clamp((event.clientY - rectangle.top) / rectangle.height)]
    }
    function updateBox(event: PointerEvent<HTMLDivElement>, finish: boolean) {
        if (!origin.current) return
        const [x, y] = coords(event)
        const [a, b] = origin.current
        const box: FaceBox = [Math.min(a, x), Math.min(b, y), Math.max(a, x), Math.max(b, y)]
        setDrawing(finish ? null : box)
        if (!finish) return
        origin.current = null
        if (!isFaceBox(box)) { setError(ui('입 또는 눈 주변만 다시 드래그해 주세요.')); return }
        setBoxes(current => ({ ...current, [part]: box }))
        if (!mouth && part === 'left') setPart('right')
        setError('')
    }
    async function save() {
        if (!next || saving) return
        setSaving(true)
        setError('')
        try { await onSave(next); onClose() }
        catch (issue) { setError(issue instanceof Error ? ui(issue.message) : ui('씬 연출을 저장하지 못했습니다.')) }
        finally { setSaving(false) }
    }
    const stale = fingerprint && cues.some((cue, index) => index !== editing && cue.source_fingerprint !== fingerprint)
    const boxOverlay = (box: FaceBox, key: string, active: boolean) => <span key={key} aria-hidden="true"
        className={`pointer-events-none absolute border-2 ${active ? 'border-violet-300 bg-violet-400/20' : 'border-cyan-300 bg-cyan-400/15'}`}
        style={{ left: box[0] * 100 + '%', top: box[1] * 100 + '%', width: (box[2] - box[0]) * 100 + '%', height: (box[3] - box[1]) * 100 + '%' }} />
    return <dialog ref={dialog} aria-labelledby={title} onCancel={event => { event.preventDefault(); if (!saving) onClose() }}
        onClick={event => event.stopPropagation()}
        className="m-auto w-[min(96vw,1100px)] max-w-none overflow-hidden rounded-xl border border-slate-700 bg-[#151a23] text-sm text-slate-100 backdrop:bg-black/70">
        <div className="flex max-h-[92dvh] flex-col">
            <header className="flex items-start justify-between border-b border-slate-700 px-5 py-3">
                <div><p className="text-xs text-slate-400">{ui('씬 {scene}', { scene })} · AE</p><h2 className="text-xl font-bold" id={title}>{ui(wholeLabel)}</h2></div>
                <button type="button" className={button} disabled={saving} aria-label={ui('닫기')} onClick={onClose}>×</button>
            </header>
            <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[minmax(0,1.7fr)_minmax(290px,1fr)]">
                <section className="min-w-0 p-4">
                    <div className="mb-2 flex items-center justify-between gap-2">
                        <h3 className="font-semibold">{ui('원화에서 영역 선택')}</h3>
                        <button className={button} type="button" disabled={!original?.url} aria-pressed={zoomed} onClick={() => setZoomed(!zoomed)}>
                            {ui(zoomed ? '원래 크기' : '확대해서 지정')}
                        </button>
                    </div>
                    <div className="mb-2 flex flex-wrap gap-2">{parts.map(name => <button key={name} type="button" aria-pressed={part === name}
                        className={button + (part === name ? ' border-violet-400 bg-violet-950 text-violet-200' : '')}
                        disabled={saving} onClick={() => { setPart(name); setError('') }}>{ui(partLabels[name])}{boxes[name] && ' ✓'}</button>)}</div>
                    {original?.url ? <div className="max-h-[50dvh] overflow-auto rounded-md bg-[#0c0f16]">
                        <div className="relative touch-none cursor-crosshair select-none" style={{ width: zoomed ? '200%' : '100%' }}
                            onPointerDown={event => {
                                if (event.button !== 0 || saving || !fingerprint) return
                                origin.current = coords(event)
                                event.currentTarget.setPointerCapture(event.pointerId)
                            }} onPointerMove={event => updateBox(event, false)} onPointerUp={event => updateBox(event, true)}
                            onPointerCancel={() => { origin.current = null; setDrawing(null) }}>
                            {/* The authenticated source is loaded as a blob URL. */}
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img className="pointer-events-none block h-auto w-full" src={original.url} alt={ui('원화')} draggable={false} />
                            {parts.map(name => boxes[name] && boxOverlay(boxes[name]!, name, part === name))}
                            {drawing && boxOverlay(drawing, 'drawing', true)}
                        </div>
                    </div> : <div role="status" className="grid min-h-36 place-items-center rounded bg-[#0c0f16] text-slate-400">{ui(original?.error || '원화를 불러오는 중…')}</div>}
                    <p className="mt-2 text-xs text-slate-400">{ui(mouth
                        ? '입술 전체와 바로 주변 피부를 포함해 드래그하세요.'
                        : '화면에서 보이는 왼쪽 눈과 오른쪽 눈을 각각 드래그하세요.')}</p>
                </section>
                <section className="border-slate-700 p-4 md:border-l">
                    {mouth ? <>
                        <label>{ui('대상 화자')}<select className={field} value={character} disabled={saving} onChange={event => { setCharacter(event.target.value); setRows([]) }}>
                            <option value="">{ui('화자 선택')}</option>{speakers.map(name => <option key={name}>{name}</option>)}
                        </select></label>
                        {speakers.length ? <fieldset className="mt-3"><legend className="font-semibold">{ui('움직임을 적용할 대사')}</legend>
                            <div className="mt-1 max-h-36 space-y-1 overflow-y-auto">
                                {lines.filter(line => line.speaker.trim() === character).map(line => <label className="flex items-start gap-2 rounded bg-[#10151e] p-2" key={line.row}>
                                    <input type="checkbox" checked={rows.includes(line.row)} disabled={saving}
                                        onChange={event => setRows(event.target.checked ? [...rows, line.row] : rows.filter(row => row !== line.row))} />
                                    <span>{line.text}</span>
                                </label>)}
                            </div>
                            <p className="mt-2 text-xs text-slate-400">{ui('선택한 대사의 확정 음성에 맞춰 입이 움직입니다.')}</p>
                        </fieldset> : <p className="mt-2 text-amber-200">{ui('이 씬에 화자가 지정된 대사가 없습니다.')}</p>}
                    </> : <>
                        <label>{ui('인물 이름')}<input className={field} value={character} maxLength={80} disabled={saving}
                            onChange={event => setCharacter(event.target.value)} /></label>
                        {speakers.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{speakers.map(name =>
                            <button className={button} type="button" key={name} disabled={saving} onClick={() => setCharacter(name)}>{name}</button>)}</div>}
                        <div className="mt-3 grid grid-cols-2 gap-2">
                            <label>{ui('씬 시작 후(초)')}<input className={field} type="number" value={start} min="0" max={seconds} step=".01" disabled={saving}
                                onChange={event => setStart(event.target.value)} /></label>
                            <label>{ui('지속시간(초)')}<input className={field} type="number" value={duration} min=".1" max={Math.min(3, seconds)} step=".01" disabled={saving}
                                onChange={event => setDuration(event.target.value)} /></label>
                        </div>
                        <p className="mt-2 text-xs text-slate-400">{ui('씬 길이 {seconds}초', { seconds: seconds.toFixed(2) })}</p>
                    </>}
                    <div className="mt-4 border-t border-slate-700 pt-3">
                        <h3 className="font-semibold">{ui('저장할 움직임')} · {cues.length}</h3>
                        {cues.map((cue, index) => <div className="mt-2 flex items-center justify-between gap-2 rounded bg-[#10151e] p-2" key={index}>
                            <button type="button" className="min-w-0 text-left text-violet-200 hover:underline disabled:opacity-40" disabled={saving} onClick={() => edit(cue, index)}>
                                {cue.character} · {'mouth' in cue ? ui('대사 {count}개', { count: cue.dialogue.length }) : cue.start.toFixed(2) + '–' + (cue.start + cue.duration).toFixed(2) + 's'}
                            </button>
                            <button type="button" className="text-xs text-slate-300 hover:text-red-300" disabled={saving} onClick={() => { setCues(cues.filter((_, i) => i !== index)); resetDraft() }}>{ui('삭제')}</button>
                        </div>)}
                        <div className="mt-3 flex flex-wrap gap-2">
                            <button type="button" className={button} disabled={!next || !hasDraft || saving || (editing === null && cues.length >= MAX_FACE_MOTION_CUES)}
                                onClick={() => { if (next) { setCues(next); resetDraft() } }}>{ui(editing === null ? '움직임 추가' : '변경 적용')}</button>
                            {hasDraft && <button type="button" className={button} disabled={saving} onClick={resetDraft}>{ui('입력 취소')}</button>}
                        </div>
                    </div>
                </section>
            </div>
            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-700 bg-[#191e28] px-4 py-3">
                <div className="text-xs text-slate-300" role={error ? 'alert' : 'status'}>
                    {error || (stale ? ui('원화가 변경되었습니다. 저장한 영역을 다시 지정해 주세요.')
                        : hasDraft && !next ? ui(mouth ? '입 영역, 화자와 대사를 선택해 주세요.' : '양쪽 눈 영역, 인물과 깜빡일 시간을 지정해 주세요.')
                            : ui('저장 후 씬의 작업요청을 누르면 AE에 반영됩니다.'))}
                </div>
                <div className="flex items-center gap-2">
                    <button type="button" className={button} disabled={saving} onClick={onClose}>{ui('취소')}</button>
                    <button type="button" className="rounded-md bg-violet-200 px-4 py-2 font-bold text-violet-950 disabled:opacity-40"
                        disabled={!next || saving || (!hasDraft && !cues.length && !value.length)} onClick={() => void save()}>{ui(saving ? '저장 중…' : '작업저장')}</button>
                </div>
            </footer>
        </div>
    </dialog>
}
