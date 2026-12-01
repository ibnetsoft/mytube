'use client'

import { useEffect, useId, useRef, useState } from 'react'
import type { SupportedLocale } from '@/lib/i18n'
import { faceExpressionLabel, faceExpressions, freezeFaceExpressionWindows, parseFaceExpressionList, type FaceExpression } from '@/lib/stdFaceExpression'
import { createSceneEffectUi } from '@/lib/stdSceneEffectUi'
import { useScenePanelSources } from './useScenePanelSources'

type Props = {
    project: string
    headers: Record<string, string>
    scene: number
    seconds: number
    fps: number
    locale: SupportedLocale
    speakers: string[]
    value: FaceExpression[]
    onSave: (value: FaceExpression[]) => Promise<void>
    onClose: () => void
}

const secondary = 'rounded-md border border-white/15 bg-[#10151e] px-3 py-2 text-slate-100 hover:bg-slate-800 disabled:opacity-50'
const field = 'mt-1 block w-full rounded border border-white/15 bg-[#10151e] p-2 text-slate-100 disabled:opacity-50'

export default function StdFaceExpressionDialog({ project, headers, scene, seconds, fps, locale, speakers, value, onSave, onClose }: Props) {
    const ui = createSceneEffectUi(locale)
    const title = useId()
    const targetHint = useId()
    const dialog = useRef<HTMLDialogElement>(null)
    const artwork = useRef<HTMLImageElement>(null)
    const [cues, setCues] = useState(value)
    const [editing, setEditing] = useState<number | null>(null)
    const [expression, setExpression] = useState(1)
    const [character, setCharacter] = useState('')
    const [anchor, setAnchor] = useState<{ point: FaceExpression['center']; fingerprint: string } | null>(null)
    const [partial, setPartial] = useState(true)
    const [start, setStart] = useState('0')
    const [duration, setDuration] = useState(String(Math.min(1, seconds)))
    const [saving, setSaving] = useState(false)
    const [saveError, setSaveError] = useState('')
    const key = project + '/face/' + scene
    const original = useScenePanelSources(project, headers, [{ number: scene, key }]).get(key)
    const source = original?.info
    const image = original?.url
    const fingerprint = source?.source_fingerprint
    const point = fingerprint && anchor?.fingerprint === fingerprint ? anchor.point : null
    const from = start.trim() ? Number(start) : NaN
    const span = duration.trim() ? Number(duration) : NaN
    const window = partial ? { start: from, duration: span } : null
    const badTime = partial && (!Number.isFinite(from) || !Number.isFinite(span) || from < 0 || span < .1 || seconds < from + span - 1e-7)
    const selection = fingerprint && point && expression !== 1
        ? { id: expression, character: character.trim(), center: point, source_fingerprint: fingerprint, window } : null
    const hasForm = expression !== 1 || editing !== null
    const needsFace = hasForm && !point
    const candidate = selection && image && !badTime
        ? editing === null ? [...cues, selection] : cues.map((cue, i) => i === editing ? selection : cue)
        : hasForm ? null : cues
    let next: FaceExpression[] | null = null
    let timingError = ''
    if (candidate) try {
        next = candidate.length ? parseFaceExpressionList({ face_expressions: candidate }) : []
        freezeFaceExpressionWindows(next, seconds, fps)
        if (fingerprint && next.some(cue => cue.source_fingerprint !== fingerprint))
            throw Error('현재 원화에서 각 인물의 얼굴 위치를 다시 지정해 주세요.')
    } catch (error) {
        next = null
        timingError = error instanceof Error ? ui(error.message) : ''
    }
    const secondsLabel = (s: number) => s.toFixed(2)
    useEffect(() => {
        const element = dialog.current
        element?.showModal()
        return () => element?.close()
    }, [])
    async function save() {
        if (!next || saving) return
        setSaving(true)
        setSaveError('')
        try {
            await onSave(next)
            onClose()
        } catch (error) {
            setSaveError(error instanceof Error ? error.message : ui('AE 지침을 저장하지 못했습니다. 씬의 상태를 확인해 주세요.'))
        } finally { setSaving(false) }
    }
    function editCue(index: number) {
        const cue = cues[index]
        setEditing(index)
        setExpression(cue.id)
        setCharacter(cue.character)
        setAnchor({ point: cue.center, fingerprint: cue.source_fingerprint })
        setPartial(Boolean(cue.window))
        setStart(String(cue.window?.start ?? 0))
        setDuration(String(cue.window?.duration ?? Math.min(1, seconds)))
    }

    function clearEdit() {
        setEditing(null)
        setExpression(1)
    }

    function addCue() {
        if (!next || !selection) return
        setCues(next)
        clearEdit()
    }
    return <dialog ref={dialog} aria-labelledby={title} onClick={e => e.stopPropagation()}
        onCancel={event => { event.preventDefault(); if (!saving) onClose() }}
        className="m-auto max-h-[calc(100dvh-24px)] w-[min(1172px,calc(100vw-24px))] max-w-none overflow-auto rounded-2xl border border-[#3b4659] bg-[#151a24] p-0 text-slate-100 shadow-2xl backdrop:bg-[#070a11b8]">
        <header className="flex items-start justify-between gap-4 border-b border-[#2b3444] px-5 py-4 sm:px-6">
            <div><p className="mb-1 text-xs text-slate-400">{ui('씬 {scene}', { scene })} · {ui('AE 연출 지침')}</p>
                <h2 id={title} className="text-2xl font-bold tracking-tight">{ui('얼굴 표정')}</h2></div>
            <button type="button" disabled={saving} aria-label={ui('닫기')} onClick={onClose}
                className="size-8 rounded text-xl text-slate-400 hover:bg-white/10">×</button>
        </header>
        <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(240px,29%)]">
            <section className="px-4 py-4 sm:px-6" aria-label={ui('표정 선택')}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-1"><h3 className="text-sm font-bold">{ui('표정 선택')}</h3>
                    <p className="text-xs text-slate-400">{ui('이미지는 표정 예시입니다.')}</p></div>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {faceExpressions.map((_, i) => {
                        const index = i + 1
                        const selected = expression === index
                        return <button key={index} type="button" disabled={saving} aria-pressed={selected} onClick={() => setExpression(index)}
                            className={`relative overflow-hidden rounded-lg border text-start hover:border-violet-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-200 ${selected ? 'border-violet-300 bg-[#2b2343] ring-1 ring-violet-300' : 'border-[#323b4c] bg-[#111620]'}`}>
                            <span aria-hidden="true" className="block aspect-[1.52] bg-[#ccc7df] bg-no-repeat"
                                style={{ backgroundImage: 'url(/scene-face-expressions.webp)', backgroundSize: '400% auto',
                                    backgroundPosition: `${i % 4 * (100 / 3)}% ${[6.8, 49.6, 93.6][Math.floor(i / 4)]}%` }} />
                            {selected && <span aria-hidden="true" className="absolute end-1.5 top-1.5 flex size-5 items-center justify-center rounded-full bg-violet-200 text-xs font-bold text-violet-950">✓</span>}
                            <span className="flex min-h-8 items-center gap-1.5 px-2 py-1.5 text-[11px] leading-tight sm:text-xs">
                                <span className="text-[10px] font-bold text-violet-300/80">{String(index).padStart(2, '0')}</span>{faceExpressionLabel(index, locale)}
                                {index === 1 && <span className="rounded border border-violet-300/35 px-1 text-[9px] text-violet-200">{ui('기본')}</span>}
                            </span>
                        </button>
                    })}
                </div>
                <div className="mt-4 border-t border-[#2b3444] pt-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold">{ui('표정 타임라인')}</h3>
                        <span className="text-xs text-slate-400">{ui('표정 {count}개', { count: cues.length })}</span>
                    </div>
                    {cues.length ? <ol className="space-y-1.5">
                        {cues.map((cue, i) => <li key={i} className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs ${editing === i ? 'border-violet-300/60 bg-violet-950/40' : 'border-white/10 bg-[#10151e]'}`}>
                            <span className="tabular-nums text-violet-200">
                                {cue.window ? `${secondsLabel(cue.window.start)}–${secondsLabel(cue.window.start + cue.window.duration)} ${ui('초')}` : ui('씬 전체')}{' · '}
                                {cue.character || ui('지정한 인물')}{' · '}{faceExpressionLabel(cue.id, locale)}
                            </span>
                            <span className="flex gap-1.5">
                                <button type="button" disabled={saving} className="rounded px-2 py-1 text-slate-200 hover:bg-white/10"
                                    aria-label={ui('{index}번 표정 구간 편집', {index:i+1})} onClick={() => editCue(i)}>{ui('편집')}</button>
                                <button type="button" disabled={saving} className="rounded px-2 py-1 text-slate-300 hover:bg-white/10"
                                    aria-label={ui('{index}번 표정 구간 삭제', {index:i+1})} onClick={() => {
                                        setCues(previous => previous.filter((_, j) => j !== i))
                                        if (editing === i) clearEdit()
                                        else if (editing !== null && editing > i) setEditing(editing - 1)
                                    }}>{ui('삭제')}</button>
                            </span>
                        </li>)}
                    </ol> : <p className="text-xs text-slate-400">{ui('표정과 인물, 적용 시간을 고른 뒤 구간을 추가하세요.')}</p>}
                </div>
            </section>
            <section className="border-t border-[#2b3444] bg-[#141923] px-4 py-4 md:border-s md:border-t-0" aria-label={ui('대상 인물')}>
                <h3 className="mb-2 text-sm font-bold">{ui('대상 인물')}</h3>
                {image ? <button type="button" className={`relative block w-full cursor-crosshair overflow-hidden rounded-lg border bg-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-200 ${needsFace ? 'border-amber-300' : 'border-white/15'}`}
                    disabled={saving || !fingerprint} aria-label={ui('원화에서 얼굴 중심 선택')} aria-describedby={targetHint}
                    onClick={event => {
                        const bounds = artwork.current?.getBoundingClientRect()
                        if (!fingerprint || !bounds?.width || !bounds.height) return
                        const unit = (n: number) => Math.min(1, Math.max(0, Math.round(n * 100000) / 100000))
                        setAnchor({ point: event.detail ? [unit((event.clientX - bounds.left) / bounds.width),
                            unit((event.clientY - bounds.top) / bounds.height)] : point || [.5, .5], fingerprint })
                    }} onKeyDown={event => {
                        const step = { ArrowLeft: [-.02, 0], ArrowRight: [.02, 0], ArrowUp: [0, -.02], ArrowDown: [0, .02] }[event.key]
                        if (!step || !fingerprint) return
                        event.preventDefault()
                        const [x, y] = point || [.5, .5]
                        setAnchor({ point: [Math.max(0, Math.min(1, x + step[0])), Math.max(0, Math.min(1, y + step[1]))], fingerprint })
                    }}>
                    {/* The button uses the intrinsic source aspect so its normalized coordinates are the artwork's coordinates. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img ref={artwork} src={image} alt={ui('현재 씬 원화')} className="block w-full" />
                    {point && <span aria-hidden="true" className="pointer-events-none absolute size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-violet-200 shadow-[0_0_0_2px_#2b2343]" style={{ left: point[0] * 100 + '%', top: point[1] * 100 + '%' }} />}
                </button> : <div className="grid aspect-video place-content-center rounded-lg border border-white/10 px-3 text-xs text-slate-400">
                    {ui(original?.error || (source ? '표정을 지정할 원화가 없습니다.' : '원화를 불러오는 중…'))}
                </div>}
                <p id={targetHint} aria-live="polite" className={`my-2 text-xs ${image && needsFace ? 'rounded bg-amber-400/10 px-2.5 py-2 font-semibold text-amber-200' : 'text-slate-400'}`}>
                    {ui(point ? '얼굴 위치를 지정했습니다.' : image && needsFace
                        ? '작업저장하려면 원화 속 얼굴 가운데를 눌러 주세요.'
                        : '원화에서 적용할 얼굴의 중심을 눌러 주세요.')}
                </p>
                {speakers.length > 0 && <div className="flex flex-wrap gap-1.5">
                    {speakers.map(name => <button type="button" className={secondary + (name === character ? ' border-violet-300 text-violet-200' : '')}
                        key={name} aria-pressed={name === character} disabled={saving} onClick={() => {
                            if (character !== name && (character.trim() || !point)) {
                                const prior = cues.find(cue => cue.character === name && cue.source_fingerprint === fingerprint)
                                setAnchor(prior ? {point:prior.center,fingerprint:prior.source_fingerprint} : null)
                            }
                            setCharacter(name)
                        }}>{name}</button>)}
                </div>}
                <label className="mt-2 block text-xs text-slate-300">{ui('인물 이름 (선택)')}
                    <input type="text" disabled={saving} value={character} className={field} maxLength={80} onChange={event => setCharacter(event.target.value)} />
                </label>
                <div className="mt-3 border-t border-[#2b3444] pt-3">
                    <div className="mb-2 flex justify-between gap-2"><h3 className="text-sm font-bold">{ui('적용 구간')}</h3>
                        <span className="text-xs text-slate-400">{ui('씬 길이 {seconds}초', { seconds: secondsLabel(seconds) })}</span></div>
                    <div className="grid grid-cols-2 gap-2">
                        {[false, true].map(mode => <button key={String(mode)} disabled={saving || expression === 1} type="button"
                            aria-pressed={mode === partial} onClick={() => setPartial(mode)}
                            className={secondary + (mode === partial ? ' border-violet-300 bg-violet-950/50 text-violet-200' : '')}>
                            {ui(mode ? '구간 지정' : '씬 전체')}</button>)}
                    </div>
                    {partial && expression !== 1 && <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                        <label>{ui('씬 시작 후(초)')}<input className={field} disabled={saving} type="number" value={start}
                            min={0} max={seconds} step="any" onChange={e => setStart(e.target.value)} /></label>
                        <label>{ui('지속시간(초)')}<input className={field} disabled={saving} type="number" value={duration}
                            min={.1} max={seconds} step="any" onChange={e => setDuration(e.target.value)} /></label>
                    </div>}
                    <div aria-hidden="true" className="relative mt-3 h-1.5 overflow-hidden rounded-full bg-slate-700">
                        <span className="absolute h-full rounded-full bg-violet-300"
                            style={{ left: partial && expression !== 1 && !badTime ? from / seconds * 100 + '%' : '0%',
                                width: expression === 1 || !partial ? '100%' : badTime ? '0%' : span / seconds * 100 + '%' }} />
                    </div>
                    {expression !== 1 && badTime && <p role="status" className="mt-2 text-xs text-amber-200">{ui('표정 시작 시간과 지속시간을 씬 구간에 맞춰 주세요.')}</p>}
                    {timingError && <p role="status" className="mt-2 text-xs text-amber-200">{timingError}</p>}
                    <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" className={secondary + ' border-violet-400/60 text-violet-100'}
                            disabled={saving || !next || !selection} onClick={addCue}>
                            {ui(editing === null ? '표정 구간 추가' : '표정 구간 수정')}
                        </button>
                        {hasForm && <button type="button" className={secondary} disabled={saving} onClick={clearEdit}>{ui('입력 취소')}</button>}
                    </div>
                </div>
            </section>
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#2b3444] bg-[#191e2a] px-4 py-3 sm:px-6">
            <div aria-live="polite">
                <p className="text-sm font-bold text-violet-100">{[character, faceExpressionLabel(expression, locale),
                    expression !== 1 && partial ? (!badTime ? `${secondsLabel(from)}–${secondsLabel(from + span)} ${ui('초')}` : '') : ui('씬 전체')].filter(Boolean).join(' · ')}</p>
                <p className="mt-1 text-xs text-slate-400">{ui(expression === 1 ? '일반을 선택하면 원화의 표정을 사용합니다.' :
                    point ? '저장한 표정은 이 씬의 AE 작업 요청에 포함됩니다.' : '먼저 원화에서 적용할 얼굴을 지정해 주세요.')}</p>
                {saveError && <p role="alert" className="mt-1 text-xs text-amber-200">{saveError}</p>}
            </div>
            <div className="ms-auto flex gap-2">
                <button type="button" className={secondary} disabled={saving} onClick={onClose}>{ui('취소')}</button>
                <button type="button" disabled={!next || saving} aria-describedby={needsFace ? targetHint : undefined} onClick={() => void save()}
                    className="rounded-md bg-violet-200 px-4 py-2 font-bold text-violet-950 hover:bg-violet-100 disabled:opacity-50">
                    {ui(saving ? '저장 중' : '작업저장')}</button>
            </div>
        </footer>
    </dialog>
}
