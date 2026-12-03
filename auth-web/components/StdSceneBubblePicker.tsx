'use client'

import StdSceneAeRevisionDots from './StdSceneAeRevisionDots'
import { useStdSceneEditorPreview } from './StdSceneEditorPreview'

import type { SupportedLocale } from '@/lib/i18n'
import { createSceneEffectUi } from '@/lib/stdSceneEffectUi'

import { useState } from 'react'
import { bubbleGeometry, bubblePreset, WUXIA_BUBBLE_PRESETS, type BubbleChoice } from '@/lib/stdEditorBubbles'

export type BubbleLine = { row: number; text: string; speaker: string }
const xy = (points: number[][]) => points.map(point => point.join(',')).join(' ')
const initialCenter = (style: string): [number, number] => style === 'thought_radial' ? [.33,.28] : [.50,.28]

function ArtworkBubble({ style, text, center, tail, icon = false }: {
    style: string; text: string; center: [number, number]; tail?: [number, number]; icon?: boolean
}) {
    const shape = bubbleGeometry(style, text, center, tail)
    const viewBox = icon ? '570 355 780 370' : '0 0 1920 1080'
    return <svg viewBox={viewBox} aria-hidden="true" className={icon ? 'pointer-events-none mx-auto h-9 w-full' : 'pointer-events-none absolute inset-0 h-full w-full'}>
        {shape.rays.length > 0 && <path fill="#0a0a0a" d={'M' + shape.rays.flat().map(point => point.join(' ')).join('L') + 'Z'} />}
        <polygon points={xy(shape.body)} fill="#fff" stroke="#0a0a0a" strokeWidth={shape.stroke}
            strokeLinejoin="round" strokeDasharray={shape.dash?.join(' ')} />
        {!icon && <g fill="#0a0a0a" fontFamily="Malgun Gothic, Wuxia Noto Sans KR, sans-serif" fontSize={shape.font} fontWeight="700"
            textAnchor="middle" dominantBaseline="central">
            {shape.lines.map((line,index) => <text key={index} x={shape.x} y={shape.y + (index - (shape.lines.length - 1) / 2) * shape.font * 1.2}>{line}</text>)}
        </g>}
    </svg>
}

export default function StdSceneBubblePicker({ locale, lines, choices, imageUrl, disabled, onChange, revisionCount }: {
    locale?: SupportedLocale; lines: BubbleLine[]; choices: BubbleChoice[]; imageUrl?: string | null; disabled: boolean; onChange: (choices: BubbleChoice[]) => void; revisionCount?: number
}) {
    const ui = createSceneEffectUi(locale)
    const [active, setActive] = useState<number | null>(null)
    const [positionTail, setPositionTail] = useState(false)
    const current = lines.find(line => line.row === active) || lines[0]
    const preview = useStdSceneEditorPreview('말풍선 위치·꼬리 편집', current?.row)
    if (!current) return null
    const selected = choices.find(choice => choice.row === current.row && choice.text === current.text.trim())
    const preset = selected && bubblePreset(selected.style)
    const setChoice = (choice?: BubbleChoice) =>
        onChange([...choices.filter(existing => existing.row !== current.row), ...(choice ? [choice] : [])].sort((a,b) => a.row - b.row))
    const position = (point: [number, number]) => {
        if (selected) setChoice(positionTail ? { ...selected, tail: point } : { ...selected, center: point })
    }
    return <section onPointerDownCapture={preview.activate} onFocusCapture={preview.activate} className="mt-3 space-y-2 rounded-md border border-white/10 bg-[#0f141b] p-2" aria-label={ui('대사별 말풍선')}>
        <label className="block font-semibold text-cyan-100">{ui('말풍선 · 대사 선택')}<StdSceneAeRevisionDots count={revisionCount} locale={locale} />
            <select value={current.row} onChange={event => { setActive(Number(event.target.value)); setPositionTail(false) }}
                className="mt-1 block w-full rounded border border-white/15 bg-[#171d26] p-1.5 text-white">
                {lines.map(line => {
                    const choice = choices.find(saved => saved.row === line.row && saved.text === line.text.trim())
                    return <option key={line.row} value={line.row}>{[line.speaker, line.text, choice && ui(bubblePreset(choice.style)?.label || '')].filter(Boolean).join(' · ')}</option>
                })}
            </select>
        </label>
        <div role="group" aria-label={ui('말풍선 모양')} className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
            {WUXIA_BUBBLE_PRESETS.map(option => <button key={option.id} type="button" aria-pressed={selected?.style === option.id}
                disabled={disabled} onClick={() => { setPositionTail(false); setChoice({ row: current.row, text: current.text.trim(),
                    style: option.id, center: selected?.center || initialCenter(option.id), ...(option.tail && selected?.tail ? { tail: selected.tail } : {}) }) }}
                className="min-w-0 rounded border border-white/10 bg-[#161d28] p-1 text-center text-slate-200 hover:border-cyan-500/70 aria-pressed:border-cyan-400 aria-pressed:bg-cyan-950 disabled:opacity-50">
                <ArtworkBubble style={option.id} text={ui('말풍선')} center={[.5,.5]} tail={[.63,.70]} icon />
                <span className="block min-h-[2rem] break-keep px-0.5 text-[10px] leading-tight">{ui(option.label)}</span>
            </button>)}
        </div>
        {imageUrl && preview.render(<button type="button" aria-label={ui(positionTail ? '원화 위 꼬리 방향 지정' : '원화 위 말풍선 위치 지정')}
            disabled={disabled || !selected} className="std-scene-editor-preview relative mx-auto block aspect-video w-full overflow-hidden rounded border border-white/10 bg-black enabled:cursor-crosshair"
            onClick={event => {
                if (!event.detail) return
                const rect = event.currentTarget.getBoundingClientRect()
                position([(event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height])
            }}
            onKeyDown={event => {
                if (!selected || !['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)) return
                event.preventDefault()
                const [x,y] = positionTail ? selected.tail || selected.center : selected.center
                const step = event.shiftKey ? .05 : .015
                const clamp = (coordinate: number) => Math.max(0, Math.min(1, coordinate))
                position([clamp(x + (event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0)),
                    clamp(y + (event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0))])
            }}>
            <img src={imageUrl} alt={ui('씬 원화')} loading="lazy" className="absolute inset-0 h-full w-full object-contain" />
            {selected && <ArtworkBubble style={selected.style} text={current.text} center={selected.center} tail={selected.tail} />}
        </button>, disabled)}
        {selected && <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
            {imageUrl && <span>{ui(positionTail ? '원화에서 화자 방향을 선택하세요.' : '원화에서 눌러 위치를 옮기세요.')}</span>}
            {imageUrl && preset?.tail && <button type="button" aria-pressed={positionTail} className="rounded border border-white/15 px-2 py-1 aria-pressed:border-cyan-400"
                disabled={disabled} onClick={() => setPositionTail(value => !value)}>{ui('꼬리 방향')}</button>}
            <button type="button" disabled={disabled} className="rounded border border-white/15 px-2 py-1"
                onClick={() => { setPositionTail(false); setChoice() }}>{ui('기본 지침으로')}</button>
        </div>}
    </section>
}
