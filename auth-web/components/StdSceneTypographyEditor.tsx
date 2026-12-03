'use client'

import type { SceneAeRevisionCounts } from '@/lib/stdSceneAeRevisions'
import StdSceneAeRevisionDots from './StdSceneAeRevisionDots'
import { useStdSceneEditorPreview } from './StdSceneEditorPreview'

import type { SupportedLocale } from '@/lib/i18n'
import { createSceneEffectUi } from '@/lib/stdSceneEffectUi'

import { useEffect, useMemo, useState } from 'react'
import { effectTextDesign, effectTextPose, EFFECT_MOTIONS, NEW_EFFECT_TEXT, NEW_POINT_CAPTION, needsBrushOutline, needsInkOutline, type EffectBrushPaths, type EffectText } from '@/lib/stdEffectText'
import { defaultEffectOutline, EFFECT_TEXT_STYLES, effectTextStyle, usesHorizontalOutline } from '@/lib/stdEffectTextStyles'
import TypographyMarks from './StdTypographyMarks'
import StdPointCaptionEditor from './StdPointCaptionEditor'
import { useTypographyFont } from './stdTypographyFont'

function TypographyPreview({ effect, time, paths }: { effect: EffectText; time: number; paths?: EffectBrushPaths }) {
    const design = useMemo(() => effectTextDesign(effect, paths), [effect,paths])
    const pose = effectTextPose(design,time)
    return <svg aria-hidden="true" viewBox="0 0 1920 1080" className="pointer-events-none absolute inset-0 h-full w-full">
        <g opacity={pose.opacity} transform={'translate(' + pose.x + ' ' + pose.y + ') rotate(' + effect.angle + ') scale(' + pose.scale + ')'}>
            <TypographyMarks design={design} />
        </g>
    </svg>
}

function colorForPreset(item: Pick<EffectText, 'preset' | 'color' | 'gradient' | 'fillMode'>, preset: typeof EFFECT_TEXT_STYLES[number]) {
    const followsPreset = !item.gradient && !item.fillMode && item.color === effectTextStyle(item.preset)?.color
    return followsPreset ? preset.color : item.color
}

function TypographyColors({ locale, item, disabled, onChange }: {
    locale?: SupportedLocale; item: EffectText; disabled: boolean; onChange: (change: Partial<EffectText>) => void
}) {
    const ui = createSceneEffectUi(locale)
    const pointCaption = item.kind === 'point_caption'
    const outline = item.outline ?? (pointCaption ? NEW_POINT_CAPTION.outline! : defaultEffectOutline(item.preset, item.color))
    const customized = pointCaption ? item.gradient || item.color !== NEW_POINT_CAPTION.color
        || outline.color !== NEW_POINT_CAPTION.outline!.color || outline.width !== NEW_POINT_CAPTION.outline!.width || !outline.enabled
        : item.gradient || item.fillMode || item.outline || item.color !== effectTextStyle(item.preset)?.color
    const fillMode = item.gradient ? 'gradient' : pointCaption ? 'solid' : item.fillMode ?? 'preset'
    const swatch = 'block h-7 w-14 cursor-pointer rounded border border-white/20 bg-[#171d26] p-0.5 disabled:opacity-40'
    const select = 'block h-7 max-w-full rounded border border-white/15 bg-[#171d26] px-1.5 text-white'
    const group = 'flex min-w-0 flex-wrap items-end gap-x-3 gap-y-1.5'
    return <div className="flex flex-wrap items-end gap-x-6 gap-y-2 rounded border border-white/10 px-2 py-1.5">
        <fieldset disabled={disabled} className={group} aria-label={ui('글자 채우기')}>
            <label>{ui('채우기 방식')}<select className={select} value={fillMode} onChange={event => {
                const mode = event.currentTarget.value
                if (mode === 'gradient') {
                    onChange({ fillMode: undefined, gradient: { endColor: item.color === '#ffffff' ? '#222222' : '#ffffff', direction: 'vertical' } })
                } else {
                    onChange({ fillMode: mode === 'solid' ? 'solid' : undefined, gradient: undefined })
                }
            }}>
                {!pointCaption && <option value="preset">{ui('스타일 기본')}</option>}<option value="solid">{ui('단색')}</option><option value="gradient">{ui('그라데이션')}</option>
            </select></label>
            <label>{ui(item.gradient ? '시작 색' : '글자색')}<input type="color" className={swatch} value={item.color}
                onChange={event => onChange({ color: event.currentTarget.value, fillMode: item.gradient ? undefined : 'solid' })} /></label>
            {item.gradient && <>
                <label>{ui('끝 색')}<input type="color" className={swatch} value={item.gradient.endColor}
                    onChange={event => onChange({ gradient: { ...item.gradient!, endColor: event.currentTarget.value } })} /></label>
                <label>{ui('그라데이션 방향')}<select className={select} value={item.gradient.direction}
                    onChange={event => onChange({ gradient: { ...item.gradient!, direction: event.currentTarget.value as NonNullable<EffectText['gradient']>['direction'] } })}>
                    <option value="horizontal">{ui('왼쪽 → 오른쪽')}</option><option value="vertical">{ui('위 → 아래')}</option><option value="diagonal">{ui('왼쪽 위 → 오른쪽 아래')}</option>
                </select></label>
            </>}
        </fieldset>
        <fieldset disabled={disabled} className={group} aria-label={ui('글자 테두리')}>
            <label className="inline-flex min-h-7 items-center gap-1.5">
                <input type="checkbox" checked={outline.enabled}
                    onChange={event => onChange({ outline: { ...outline, enabled: event.currentTarget.checked } })} />{ui('테두리')}
            </label>
            <label>{ui('테두리 색')}<input type="color" className={swatch} disabled={!outline.enabled} value={outline.color}
                onChange={event => onChange({ outline: { ...outline, color: event.currentTarget.value } })} /></label>
            <label title={ui('효과 글자 원본 크기 기준')}>{ui('두께')} <span className="tabular-nums">{outline.width}px</span>
                <input type="range" aria-label={ui('테두리 두께')} className="block h-7 w-24 disabled:opacity-40" min={1} max={40} step={1}
                    disabled={!outline.enabled} value={outline.width} onChange={event => onChange({ outline: { ...outline, width: Number(event.currentTarget.value) } })} />
            </label>
        </fieldset>
        {customized &&
            <button type="button" disabled={disabled} className="min-h-7 rounded px-1 text-cyan-200 underline disabled:opacity-40"
                onClick={() => onChange(pointCaption
                    ? { color: NEW_POINT_CAPTION.color, outline: NEW_POINT_CAPTION.outline, gradient: undefined, fillMode: 'solid' }
                    : { color: effectTextStyle(item.preset)!.color, outline: undefined, gradient: undefined, fillMode: undefined })}>
                {ui('색과 테두리 초기화')}
            </button>}
    </div>
}

export function newSceneTypographyItem(items: EffectText[], kind: 'effect' | 'point_caption', fps?: number, sceneSeconds?: number, defaults?: Partial<EffectText>): EffectText {
    if (kind === 'effect') return { ...NEW_EFFECT_TEXT }
    const minVisibleSeconds = 3 / (fps === 30 ? 30 : 24)
    const previousEnd = items.reduce((last, item) => item.kind === 'point_caption' ? Math.max(last, item.start + item.duration) : last, 0)
    const nextStart = Math.ceil(previousEnd * 100 - 1e-7) / 100
    const start = !sceneSeconds || sceneSeconds - nextStart >= minVisibleSeconds - 1e-7 ? nextStart : 0
    const duration = sceneSeconds ? Math.min(NEW_POINT_CAPTION.duration,
        Math.max(.13, Math.floor((sceneSeconds - start) * 100 + 1e-7) / 100)) : NEW_POINT_CAPTION.duration
    return { ...NEW_POINT_CAPTION, ...defaults, start, duration }
}

export default function StdSceneTypographyEditor({ locale, items, imageUrl, onChange, disabled, sceneSeconds, aspect, fps, sourceFit, revisionCounts, onCaptionSelect, captionDefaults, hideActions = false, selectedIndex, onSelectionChange }: {
    locale?: SupportedLocale; items: EffectText[]; imageUrl?: string | null; onChange: (items: EffectText[]) => void; disabled: boolean; sceneSeconds?: number; aspect?: string; fps?: number; sourceFit?: 'cover' | 'contain'
    revisionCounts?: Pick<SceneAeRevisionCounts, 'effectText' | 'pointCaption'>
    onCaptionSelect?: (index: number | null) => void; captionDefaults?: Partial<EffectText>
    hideActions?: boolean; selectedIndex?: number; onSelectionChange?: (index: number) => void
}) {
    const ui = createSceneEffectUi(locale)
    const preview = useStdSceneEditorPreview('효과 글자 위치 편집')
    const [localSelection, setLocalSelection] = useState(0)
    const selection = selectedIndex ?? localSelection
    const setSelection = (index: number) => { setLocalSelection(index); onSelectionChange?.(index) }
    const [play, setPlay] = useState(0)
    const [elapsed, setElapsed] = useState<number | null>(null)
    const index = Math.min(selection,items.length-1)
    const selected = items[index]
    const duration = selected?.duration
    const isCaption = selected?.kind === 'point_caption'
    useEffect(() => { if (index < 0 || isCaption) preview.close() }, [index, isCaption, preview.close])
    const text = !isCaption && selected ? selected.text.trim() : ''
    const motion = selected?.motion || 'right'
    const requiresInkFont = !!selected && !isCaption && needsInkOutline({ ...selected, preset: 'ink' })
    const brushFont = useTypographyFont('brush', !!text)
    const inkFont = useTypographyFont('ink', requiresInkFont)
    const brush = useMemo(() => {
        if (!text || !brushFont.source) return {}
        try { return { stacked: brushFont.source.glyphs.brushOutline(brushFont.source.font, text), horizontal: brushFont.source.glyphs.brushOutline(brushFont.source.font, text, true) } }
        catch { return { error: true } }
    }, [text, brushFont.source])
    const ink = useMemo(() => {
        if (!text || !inkFont.source || !requiresInkFont) return {}
        try { return { paths: inkFont.source.glyphs.inkOutline(inkFont.source.font, text) } }
        catch { return { error: true } }
    }, [text, inkFont.source, requiresInkFont])
    const preset = selected?.preset ?? NEW_EFFECT_TEXT.preset
    const color = selected?.color ?? NEW_EFFECT_TEXT.color
    const { gradient, fillMode, outline } = selected ?? NEW_EFFECT_TEXT
    const samples = useMemo(() => isCaption ? [] : EFFECT_TEXT_STYLES.map(style => {
        const item = { ...NEW_EFFECT_TEXT, text, motion, outline, fillMode, gradient, preset: style.id,
            color: colorForPreset({ preset, color, gradient, fillMode }, style) }
        const paths = style.id === 'ink' ? ink.paths : usesHorizontalOutline(style.id) ? brush.horizontal : brush.stacked
        return { ...style, design: (needsBrushOutline(item) || needsInkOutline(item)) && !paths ? null : effectTextDesign(item, paths) }
    }), [isCaption, text, motion, preset, color, gradient, fillMode, outline, brush.horizontal, brush.stacked, ink.paths])
    const selectedPaths = selected && needsInkOutline(selected) ? ink.paths : selected && needsBrushOutline(selected)
        ? usesHorizontalOutline(selected.preset) ? brush.horizontal : brush.stacked : undefined
    const waitingForPaths = !!selected && (needsInkOutline(selected) || needsBrushOutline(selected)) && !selectedPaths
    const glyphError = preset === 'ink' ? ink.error || inkFont.failed : brush.error || brushFont.failed
    useEffect(() => {
        if (!play || duration === undefined) return
        let frame = 0
        const start = performance.now()
        const tick = (now: number) => {
            const time = Math.max(0,(now - start)/1000)
            setElapsed(time)
            if (time < duration) frame = requestAnimationFrame(tick)
            else setPlay(0)
        }
        frame = requestAnimationFrame(tick)
        return () => cancelAnimationFrame(frame)
    }, [play,duration])

    const setEffect = (change: Partial<EffectText>) => {
        setPlay(0)
        onChange(items.map((item,i) => i === index ? { ...item, ...change } : item))
    }
    const add = () => {
        setPlay(0)
        setSelection(items.length)
        onCaptionSelect?.(null)
        onChange([...items, newSceneTypographyItem(items, 'effect')])
    }
    const minVisibleSeconds = 3 / (fps === 30 ? 30 : 24)
    const addCaption = () => {
        setPlay(0)
        setSelection(items.length)
        onCaptionSelect?.(items.length)
        onChange([...items, newSceneTypographyItem(items, 'point_caption', fps, sceneSeconds, captionDefaults)])
    }
    const hasCaptions = items.some(item => item.kind === 'point_caption')
    const field = 'block w-full rounded border border-white/15 bg-[#171d26] p-1.5 text-white disabled:opacity-50'
    const button = 'rounded border border-white/15 px-2 py-1 text-cyan-100 hover:border-cyan-400 disabled:opacity-40'
    return <section onPointerDownCapture={() => { onCaptionSelect?.(isCaption ? index : null); if (!isCaption) preview.activate() }} onFocusCapture={() => { onCaptionSelect?.(isCaption ? index : null); if (!isCaption) preview.activate() }} aria-label={ui('효과 글자')} className="mt-3 space-y-2 rounded-md border border-white/10 bg-[#0f141b] p-2">
        <div className="flex flex-wrap items-center gap-2">
            {!hideActions && <>
                <button type="button" className={button} disabled={disabled || items.length >= 12} onClick={add}>{ui('효과 글자 추가')}<StdSceneAeRevisionDots count={revisionCounts?.effectText} locale={locale} /></button>
                <button type="button" className={button} disabled={disabled || items.length >= 12 || (sceneSeconds != null && sceneSeconds < minVisibleSeconds - 1e-7)}
                    onClick={addCaption}>{ui('포인트 자막 추가')}<StdSceneAeRevisionDots count={revisionCounts?.pointCaption} locale={locale} /></button>
            </>}
            {items.length > 1 && <select aria-label={ui(hasCaptions ? '편집할 글자 또는 자막' : '편집할 효과 글자')} className="min-w-0 max-w-full rounded bg-[#171d26] p-1.5 text-white"
                value={index} onChange={event=>{setSelection(Number(event.currentTarget.value));onCaptionSelect?.(items[Number(event.currentTarget.value)]?.kind === 'point_caption' ? Number(event.currentTarget.value) : null);setPlay(0)}}>
                {items.map((item,i)=><option key={i} value={i}>{hasCaptions && (ui(item.kind === 'point_caption' ? '포인트 자막' : '효과 글자')+' · ')}{item.text.replace(/\n/g,' ') || ui(item.kind === 'point_caption' ? '새 자막' : '효과 글자')} · {item.start}{ui('초')}</option>)}
            </select>}
        </div>
        {isCaption && selected && <StdPointCaptionEditor locale={locale} key={index} items={items} index={index} aspect={aspect} fps={fps}
            sceneSeconds={sceneSeconds} imageUrl={imageUrl} sourceFit={sourceFit} disabled={disabled} onChange={setEffect}
            onRemove={() => { onCaptionSelect?.(null); onChange(items.filter((_,i) => i !== index)) }} />}
        {selected && !isCaption && <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <label>{ui('글자')}<input className={field} value={selected.text} maxLength={12} disabled={disabled}
                    onChange={event=>setEffect({text:event.currentTarget.value})} /></label>
                <label>{ui('등장 방향')}<select className={field} value={selected.motion} disabled={disabled}
                    onChange={event=>setEffect({motion:event.currentTarget.value as EffectText['motion']})}>
                    {EFFECT_MOTIONS.map(([id,label])=><option key={id} value={id}>{id === 'still' && locale === 'th' ? 'อยู่นิ่ง' : ui(label)}</option>)}
                </select></label>
                <label>{ui('크기')} {Math.round(selected.size*100)}%<input className="block w-full" type="range" min="4" max="50" value={Math.round(selected.size*100)}
                    disabled={disabled} onChange={event=>setEffect({size:Number(event.currentTarget.value)/100})} /></label>
                <label>{ui('기울기')} {selected.angle}°<input className="block w-full" type="range" min="-90" max="90" value={selected.angle}
                    disabled={disabled} onChange={event=>setEffect({angle:Number(event.currentTarget.value)})} /></label>
                <label>{ui('씬 시작 후(초)')}<input className={field} type="number" min="0" max="3600" step=".01" value={selected.start} disabled={disabled}
                    onChange={event=>setEffect({start:Number(event.currentTarget.value)})} /></label>
                <label>{ui('표시 시간(초)')}<input className={field} type="number" min=".13" max="6" step=".01" value={selected.duration} disabled={disabled}
                    onChange={event=>setEffect({duration:Number(event.currentTarget.value)})} /></label>
            </div>
            <TypographyColors locale={locale} item={selected} onChange={setEffect} disabled={disabled} />
            <div role="group" aria-label={ui('효과 글자 스타일')} className="flex flex-wrap gap-1.5">
                {samples.map(style => <button key={style.id} type="button" aria-pressed={selected.preset===style.id}
                    aria-label={ui(style.label)} disabled={disabled} onClick={() => setEffect({preset:style.id,
                        color:colorForPreset(selected, style)})}
                    className="grid h-[74px] w-[136px] max-w-full shrink-0 grid-rows-[minmax(0,1fr)_14px_12px] rounded border border-white/10 bg-[#161d28] px-1.5 py-1 text-left text-slate-100 hover:border-cyan-500/70 focus-visible:outline-2 focus-visible:outline-cyan-300 aria-pressed:border-cyan-400 aria-pressed:bg-cyan-950 disabled:opacity-50">
                    <svg aria-hidden="true" viewBox="-450 -370 900 740" className={'block h-full w-full rounded-sm' + (style.id==='ink' ? ' bg-[#dfd6c7]' : '')} data-style-figure={style.id}>
                        {style.design && <TypographyMarks design={style.design} />}
                    </svg>
                    <span className="text-xs leading-[14px] font-semibold">{ui(style.label)}</span>
                    <span className="text-[10px] leading-3 text-slate-300">{ui(style.example)}</span>
                </button>)}
            </div>
            {preview.render(<button type="button" aria-label={ui('원화 위 효과 글자 위치 지정')}
                disabled={disabled} className="std-scene-editor-preview relative mx-auto block aspect-video w-full overflow-hidden rounded border border-white/10 bg-black enabled:cursor-crosshair"
                onClick={event=>{
                    if (!event.detail) return
                    const rect = event.currentTarget.getBoundingClientRect()
                    setEffect({x:(event.clientX-rect.left)/rect.width,y:(event.clientY-rect.top)/rect.height})
                }}
                onKeyDown={event=>{
                    if (!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)) return
                    event.preventDefault()
                    const step=event.shiftKey?.05:.015, clamp=(v:number)=>Math.max(0,Math.min(1,v))
                    setEffect({x:clamp(selected.x+(event.key==='ArrowRight'?step:event.key==='ArrowLeft'?-step:0)),
                        y:clamp(selected.y+(event.key==='ArrowDown'?step:event.key==='ArrowUp'?-step:0))})
                }}>
                {imageUrl && <img src={imageUrl} alt={ui('씬 원화')} className="absolute inset-0 h-full w-full object-contain" />}
                {!waitingForPaths && <TypographyPreview effect={selected} paths={selectedPaths}
                    time={selected.start + (play ? elapsed ?? 0 : selected.duration * .45)} />}
            </button>, disabled)}
            {waitingForPaths && <p role="status" className="text-cyan-100">
                {ui(glyphError ? '이 글자의 모양을 불러오지 못했습니다.' : '효과 글자 모양을 불러오는 중입니다.')}
            </p>}
            <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={button} disabled={disabled || selected.duration < .13 || waitingForPaths}
                    onClick={()=>{setElapsed(0);setPlay(Date.now())}}>{ui('움직임 미리보기')}</button>
                <button type="button" className={button} disabled={disabled}
                    onClick={()=>{setPlay(0);onChange(items.filter((_,i)=>i!==index))}}>{ui('이 효과 글자 제거')}</button>
            </div>
        </>}
    </section>
}
