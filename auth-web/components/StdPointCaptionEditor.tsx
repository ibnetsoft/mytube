'use client'

import type { SupportedLocale } from '@/lib/i18n'
import { createSceneEffectUi, sceneEffectNotice } from '@/lib/stdSceneEffectUi'

import { memo, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { effectTextDesign, effectTextPose, type EffectText } from '@/lib/stdEffectText'
import { POINT_CAPTION_ANIMATIONS, pointCaptionFrame } from '@/lib/stdPointCaption'
import TypographyMarks from './StdTypographyMarks'
import { usePointCaptionFonts } from './usePointCaptionFonts'
import { DEFAULT_POINT_CAPTION_STYLE } from '@/lib/stdPointCaptionStyle'
import { useStdSceneEditorPreview } from './StdSceneEditorPreview'

const field = 'mt-1 block w-full min-w-0 rounded border border-white/15 bg-[#171d26] px-2 py-1.5 text-white disabled:opacity-50'
const button = 'rounded border border-white/15 px-2 py-1.5 text-cyan-100 hover:border-cyan-400 disabled:opacity-40'
const Marks = memo(TypographyMarks)
const clampPosition = (value: number) => Math.max(0, Math.min(1, value))

function Seconds({ label, value, min, max, disabled, onChange }: {
    label: string; value: number; min: number; max: number; disabled: boolean; onChange: (value: number) => void
}) {
    const [typing, setTyping] = useState<string | null>(null)
    return <label>{label}<input type="number" min={min} max={max} step=".01" className={field}
        value={typing ?? value} disabled={disabled} onBlur={() => setTyping(null)}
        onChange={event => {
            setTyping(event.currentTarget.value)
            if (Number.isFinite(event.currentTarget.valueAsNumber)) onChange(event.currentTarget.valueAsNumber)
        }} /></label>
}

export default function StdPointCaptionEditor({ locale, items, index, aspect = '16:9', fps, sceneSeconds, imageUrl, sourceFit = 'cover',
    disabled, onChange, onRemove }: {
    locale?: SupportedLocale; items: EffectText[]; index: number; aspect?: string; fps?: number; sceneSeconds?: number; imageUrl?: string | null
    sourceFit?: 'cover' | 'contain'; disabled: boolean; onChange: (change: Partial<EffectText>) => void; onRemove: () => void
}) {
    const ui = createSceneEffectUi(locale)
    const selected = items[index]
    const preview = useStdSceneEditorPreview('포인트 자막 위치 편집')
    useEffect(() => preview.activate(), [preview.activate, index])
    const frame = pointCaptionFrame(aspect)
    const rate = fps === 30 ? 30 : 24
    const knownSeconds = sceneSeconds && sceneSeconds > 0 ? sceneSeconds : undefined
    const captions = useMemo(() => items.flatMap((item, order) => item.kind === 'point_caption' ? [{ item, order }] : []), [items])
    const total = knownSeconds ?? Math.max(1.8, ...captions.map(({ item }) => item.start + item.duration))
    const fonts = usePointCaptionFonts(items)
    const prepared = useMemo(() => captions.map(({ item, order }) => {
        const duration = Math.min(item.duration, total - item.start)
        if (!item.text.trim()) return { order, error: '포인트 자막 문구를 입력해 주세요.' }
        if (item.start < 0 || item.duration < .13 || item.duration > 12 || duration < 3 / rate - 1e-7) {
            return { order, error: '표시 시간은 0.13~12초이며 씬 안에서 최소 3프레임이 필요합니다.' }
        }
        const source = fonts.sources[item.captionStyle?.fontFamily || DEFAULT_POINT_CAPTION_STYLE.fontFamily]
        if (!source) return { order }
        try {
            const layout = source.glyphs.pointCaptionOutline(source.font, item.text, aspect, item.size, item.captionStyle)
            return { order, design: effectTextDesign({ ...item, duration }, undefined, layout) }
        } catch (error) {
            return { order, error: error instanceof Error ? error.message : '자막 문구의 글꼴을 확인해 주세요.' }
        }
    }), [captions, total, rate, aspect, fonts.sources])
    const current = prepared.find(caption => caption.order === index)
    const [playFrom, setPlayFrom] = useState<number | null>(null)
    const [scrubTime, setScrubTime] = useState<number | null>(null)
    const at = Math.min(total, Math.max(0, scrubTime ?? (selected.start + Math.min(selected.duration, total - selected.start) * .45)))
    const update = (change: Partial<EffectText>) => {
        setPlayFrom(null)
        setScrubTime(null)
        onChange(change)
    }
    useEffect(() => {
        if (playFrom === null) return
        let raf = 0
        const origin = performance.now()
        const tick = (now: number) => {
            const time = playFrom + (now - origin) / 1000
            if (time >= total) {
                setScrubTime(total)
                setPlayFrom(null)
            } else {
                setScrubTime(Math.floor(time * rate) / rate)
                raf = requestAnimationFrame(tick)
            }
        }
        raf = requestAnimationFrame(tick)
        return () => cancelAnimationFrame(raf)
    }, [playFrom, total, rate])
    const timingText = selected.start + selected.duration > total && current?.design
        ? ui('씬 끝까지 {seconds}초 표시됩니다.', {seconds:Math.max(0,total-selected.start).toFixed(2)}) : ''
    return <section onPointerDownCapture={preview.activate} onFocusCapture={preview.activate} aria-label={ui('포인트 자막 편집')} className="space-y-2">
        <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-3">
            <label className="col-span-2 sm:col-span-3">{ui('포인트 자막 문구')} <span className="text-slate-400">{ui('최대 두 줄 · 48자')}</span>
                <textarea aria-label={ui('포인트 자막 문구')} rows={2} maxLength={48}
                    className={field} placeholder={ui('화면에서 강조할 문구를 입력하세요.')} value={selected.text} disabled={disabled}
                    onChange={event => update({ text: event.currentTarget.value })} /></label>
            <label className="flex items-center gap-2"><input type="checkbox" disabled={disabled}
                checked={selected.captionStyle?.italic === true}
                onChange={event => update({ captionStyle: { ...(selected.captionStyle || DEFAULT_POINT_CAPTION_STYLE), italic: event.currentTarget.checked } })} />
                {ui('기울임')}
            </label>
            <label>{ui('등장 애니메이션')}<select className={field} disabled={disabled} value={selected.animation}
                onChange={event => update({ animation: event.currentTarget.value as EffectText['animation'] })}>
                {POINT_CAPTION_ANIMATIONS.map(([id, label]) => <option key={id} value={id}>{ui(label)}</option>)}
            </select></label>
            <Seconds label={ui('시작 시간(초)')} value={selected.start} min={0} max={knownSeconds ?? 3600} disabled={disabled} onChange={start => update({ start })} />
            <Seconds label={ui('표시 시간(초)')} value={selected.duration} min={.13} max={12} disabled={disabled} onChange={duration => update({ duration })} />
            <label>{ui('가로 위치')} · {Math.round(selected.x * 100)}%<input type="range" aria-label={ui('자막 가로 위치')} className="block h-7 w-full"
                min={0} max={100} step={1} value={Math.round(selected.x * 100)} disabled={disabled}
                onChange={event => update({ x: Number(event.currentTarget.value) / 100 })} /></label>
            <label>{ui('세로 위치')} · {Math.round(selected.y * 100)}%<input type="range" aria-label={ui('자막 세로 위치')} className="block h-7 w-full"
                min={0} max={100} step={1} value={Math.round(selected.y * 100)} disabled={disabled}
                onChange={event => update({ y: Number(event.currentTarget.value) / 100 })} /></label>
        </div>
        <div className="rounded border border-white/10 bg-[#111722] p-1.5">
            {preview.render(<button type="button" aria-label={ui('씬 화면에서 포인트 자막 위치 지정')} disabled={disabled}
                className="std-scene-editor-preview relative mx-auto block w-full overflow-hidden rounded bg-black enabled:cursor-crosshair"
                style={{ aspectRatio: frame.width + '/' + frame.height, '--scene-editor-aspect': frame.width / frame.height } as CSSProperties}
                onClick={event => {
                    if (!event.detail) return
                    const rect = event.currentTarget.getBoundingClientRect()
                    update({ x: clampPosition((event.clientX - rect.left) / rect.width), y: clampPosition((event.clientY - rect.top) / rect.height) })
                }}
                onKeyDown={event => {
                    const step = event.shiftKey ? .05 : .01
                    const delta: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
                    if (!delta[event.key]) return
                    event.preventDefault()
                    const [dx, dy] = delta[event.key]
                    update({ x: clampPosition(selected.x + dx), y: clampPosition(selected.y + dy) })
                }}>
                {imageUrl && <img alt="" src={imageUrl} className="absolute inset-0 h-full w-full" style={{ objectFit: sourceFit }} />}
                <svg aria-hidden="true" viewBox={'0 0 ' + frame.width + ' ' + frame.height} className="absolute inset-0 h-full w-full">
                    {prepared.map(({ order, design }) => {
                        if (!design) return null
                        const pose = effectTextPose(design, at)
                        return <g key={order} data-caption-order={order} opacity={pose.opacity}
                            transform={'translate(' + pose.x + ' ' + pose.y + ') scale(' + pose.scale + ')'}>
                            <Marks design={design} />
                        </g>
                    })}
                </svg>
            </button>, disabled)}
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <button type="button" className={button} disabled={!prepared.some(caption => caption.design)}
                    onClick={() => {
                        if (playFrom !== null) { setPlayFrom(null); return }
                        const start = scrubTime !== null && scrubTime < total ? scrubTime : 0
                        setScrubTime(start)
                        setPlayFrom(start)
                    }}>{ui(playFrom !== null ? '일시 정지' : '원화 자막 미리보기 재생')}</button>
                <input type="range" aria-label={ui('씬 미리보기 시간')} className="h-7 min-w-20 flex-1" min={0} max={total} step="any"
                    value={at} onChange={event => { setPlayFrom(null); setScrubTime(Number(event.currentTarget.value)) }} />
                <span className="text-xs tabular-nums text-slate-300">{at.toFixed(2)} / {total.toFixed(2)}{ui('초')}</span>
            </div>
        </div>
        {current?.design && (Math.abs(current.design.x - selected.x) > .005 || Math.abs(current.design.y - selected.y) > .005) &&
            <p className="text-slate-300">{ui('문구가 화면 안에 들어오도록 중심을 가로 {x}%, 세로 {y}%에 맞췄습니다.', {x:Math.round(current.design.x * 100), y:Math.round(current.design.y * 100)})}</p>}
        {current?.error ? <p role="status" className="text-amber-200">{sceneEffectNotice(locale,current.error)}</p>
            : fonts.failed ? <p role="status" className="text-amber-200">{ui('자막 글꼴을 불러오지 못했습니다.')}</p>
            : !fonts.sources[selected.captionStyle?.fontFamily || DEFAULT_POINT_CAPTION_STYLE.fontFamily] ? <p role="status" className="text-slate-300">{ui('자막 글꼴을 불러오는 중입니다.')}</p>
            : timingText && <p className="text-slate-300">{timingText}</p>}
        <button type="button" className={button} disabled={disabled} onClick={onRemove}>{ui('이 포인트 자막 제거')}</button>
    </section>
}
