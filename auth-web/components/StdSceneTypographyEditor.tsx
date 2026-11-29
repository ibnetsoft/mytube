'use client'

import { useEffect, useMemo, useState } from 'react'
import { effectTextDesign, effectTextPose, EFFECT_MOTIONS, NEW_EFFECT_TEXT, needsBrushOutline, type EffectBrushPaths, type EffectText } from '@/lib/stdEffectText'

import { EFFECT_TEXT_STYLES, effectTextStyle, usesHorizontalOutline } from '@/lib/stdEffectTextStyles'

let browserOutline: Promise<(text: string, horizontal?: boolean) => EffectBrushPaths> | undefined
function loadBrushOutline() {
    browserOutline ??= import('@/lib/stdBrushGlyphs').then(async ({ BRUSH_FONT_URL, brushOutline, parseBrushFont }) => {
        const response = await fetch(BRUSH_FONT_URL)
        if (!response.ok) throw Error('붓글씨 글꼴을 불러오지 못했습니다.')
        const font = parseBrushFont(await response.arrayBuffer())
        return (text: string, horizontal?: boolean) => brushOutline(font,text,horizontal)
    }).catch(error => { browserOutline=undefined; throw error })
    return browserOutline
}

type Design = ReturnType<typeof effectTextDesign>
const svgPath = (paths: EffectBrushPaths) => paths.map(points => 'M' + points.map(p => p.join(' ')).join('L') + 'Z').join(' ')

function TypographyMarks({ design }: { design: Design }) {
    if(design.paint) return <>{design.paint.map((paint,i) => <path key={i}
        d={svgPath(paint.paths || design.paths)} fill={paint.fill || 'none'} fillRule="evenodd"
        stroke={paint.stroke} strokeWidth={paint.width} strokeLinejoin="round" opacity={paint.opacity ?? 1}
        transform={paint.offset ? 'translate(' + paint.offset.join(' ') + ')' : undefined}
        style={paint.blur ? { filter: 'blur(' + paint.blur + 'px)' } : undefined} />)}</>
    const glow = design.preset === 'brush_glow'
    return design.vector ? <path d={svgPath(design.paths)} fill={design.color} fillRule="evenodd" stroke="#fff4ed" strokeWidth="6"
        strokeLinejoin="round" style={{ filter: 'drop-shadow(0px 0px 12px #ff3a41) drop-shadow(0px 0px 22px #ff152b)' }} />
        : <text textAnchor="middle" dominantBaseline="central" fill={design.color} stroke={glow ? '#fff4ed' : '#181219'}
            strokeWidth={glow ? 8 : 12} strokeLinejoin="round" paintOrder="stroke"
            fontFamily="Black Han Sans, Malgun Gothic, sans-serif" fontWeight={800}
            fontSize={Math.min(235,560/Math.max(2,design.text.length))}>{design.text}</text>
}

function TypographyPreview({ effect, time, paths }: { effect: EffectText; time: number; paths?: EffectBrushPaths }) {
    const design = useMemo(() => effectTextDesign(effect, paths), [effect,paths])
    const pose = effectTextPose(design,time)
    return <svg aria-hidden="true" viewBox="0 0 1920 1080" className="pointer-events-none absolute inset-0 h-full w-full">
        <g opacity={pose.opacity} transform={'translate(' + pose.x + ' ' + pose.y + ') rotate(' + effect.angle + ') scale(' + pose.scale + ')'}>
            <TypographyMarks design={design} />
        </g>
    </svg>
}

export default function StdSceneTypographyEditor({ items, imageUrl, onChange, disabled }: {
    items: EffectText[]; imageUrl?: string | null; onChange: (items: EffectText[]) => void; disabled: boolean
}) {
    const [selection, setSelection] = useState(0)
    const [play, setPlay] = useState(0)
    const [elapsed, setElapsed] = useState<number | null>(null)
    const index = Math.min(selection,items.length-1)
    const selected = items[index]
    const duration = selected?.duration
    const showBrush = !!selected && needsBrushOutline(selected)
    const text = selected?.text.trim() || ''
    const motion = selected?.motion || 'right'
    const [outline, setOutline] = useState<((text: string, horizontal?: boolean) => EffectBrushPaths) | null>(null)
    const [loadError,setLoadError] = useState(false)
    useEffect(() => {
        if (!text || outline) return
        let active = true
        setLoadError(false)
        loadBrushOutline().then(convert=>{if(active)setOutline(()=>convert)})
            .catch(()=>{if(active)setLoadError(true)})
        return ()=>{active=false}
    }, [text,outline])
    const brush = useMemo(() => {
        if (!text || !outline) return { stacked: undefined, horizontal: undefined, error: '' }
        try { return { stacked: outline(text), horizontal: outline(text,true), error: '' } }
        catch { return { stacked: undefined, horizontal: undefined, error: '이 문자를 벡터 스타일로 표시할 수 없습니다.' } }
    }, [text,outline])
    const selectedPaths = selected && showBrush ? usesHorizontalOutline(selected.preset) ? brush.horizontal : brush.stacked : undefined
    const samples = useMemo(() => EFFECT_TEXT_STYLES.map(style => {
        const item = { ...NEW_EFFECT_TEXT, text, preset: style.id, color: style.color, motion }
        const paths = needsBrushOutline(item) ? usesHorizontalOutline(style.id) ? brush.horizontal : brush.stacked : undefined
        return { ...style, design: needsBrushOutline(item) && !paths ? null : effectTextDesign(item,paths) }
    }), [text,motion,brush.horizontal,brush.stacked])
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
        onChange([...items,{ ...NEW_EFFECT_TEXT }])
    }
    const field = 'block w-full rounded border border-white/15 bg-[#171d26] p-1.5 text-white disabled:opacity-50'
    const button = 'rounded border border-white/15 px-2 py-1 text-cyan-100 hover:border-cyan-400 disabled:opacity-40'
    return <section aria-label="효과 글자" className="mt-3 space-y-2 rounded-md border border-white/10 bg-[#0f141b] p-2">
        <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={button} disabled={disabled || items.length >= 12} onClick={add}>효과 글자 추가</button>
            {items.length > 1 && <select aria-label="편집할 효과 글자" className="rounded bg-[#171d26] p-1.5 text-white"
                value={index} onChange={event=>{setSelection(Number(event.currentTarget.value));setPlay(0)}}>
                {items.map((item,i)=><option key={i} value={i}>{item.text || '효과 글자'} · {item.start}초</option>)}
            </select>}
        </div>
        {selected && <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <label>글자<input className={field} value={selected.text} maxLength={12} disabled={disabled}
                    onChange={event=>setEffect({text:event.currentTarget.value})} /></label>
                <label>글자색<input className={field} type="color" value={selected.color} disabled={disabled}
                    onChange={event=>setEffect({color:event.currentTarget.value})} /></label>
                <label>등장 방향<select className={field} value={selected.motion} disabled={disabled}
                    onChange={event=>setEffect({motion:event.currentTarget.value as EffectText['motion']})}>
                    {EFFECT_MOTIONS.map(([id,label])=><option key={id} value={id}>{label}</option>)}
                </select></label>
                <label>크기 {Math.round(selected.size*100)}%<input className="block w-full" type="range" min="4" max="50" value={Math.round(selected.size*100)}
                    disabled={disabled} onChange={event=>setEffect({size:Number(event.currentTarget.value)/100})} /></label>
                <label>기울기 {selected.angle}°<input className="block w-full" type="range" min="-90" max="90" value={selected.angle}
                    disabled={disabled} onChange={event=>setEffect({angle:Number(event.currentTarget.value)})} /></label>
                <label>씬 시작 후(초)<input className={field} type="number" min="0" max="3600" step=".01" value={selected.start} disabled={disabled}
                    onChange={event=>setEffect({start:Number(event.currentTarget.value)})} /></label>
                <label>표시 시간(초)<input className={field} type="number" min=".13" max="6" step=".01" value={selected.duration} disabled={disabled}
                    onChange={event=>setEffect({duration:Number(event.currentTarget.value)})} /></label>
            </div>
            <div role="group" aria-label="효과 글자 스타일" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {samples.map(style => <button key={style.id} type="button" aria-pressed={selected.preset===style.id}
                    aria-label={style.label} disabled={disabled} onClick={() => setEffect({preset:style.id,
                        color:selected.color === effectTextStyle(selected.preset)?.color ? style.color : selected.color})}
                    className="min-w-0 rounded border border-white/10 bg-[#161d28] px-2 pb-2 text-left text-slate-100 hover:border-cyan-500/70 aria-pressed:border-cyan-400 aria-pressed:bg-cyan-950 disabled:opacity-50">
                    <svg aria-hidden="true" viewBox="-450 -370 900 740" className={'mx-auto my-1 block h-[76px] w-full rounded' + (style.id==='ink' ? ' bg-[#dfd6c7]' : '')} data-style-figure={style.id}>
                        {style.design && <TypographyMarks design={style.design} />}
                    </svg>
                    <span className="block font-semibold">{style.label}</span>
                    <span className="block text-[10px] text-slate-300">{style.example}</span>
                </button>)}
            </div>
            <button type="button" aria-label="원화 위 효과 글자 위치 지정"
                disabled={disabled} className="relative block aspect-video w-full overflow-hidden rounded border border-white/10 bg-black enabled:cursor-crosshair"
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
                {imageUrl && <img src={imageUrl} alt="씬 원화" className="absolute inset-0 h-full w-full object-contain" />}
                {(!showBrush || selectedPaths) && <TypographyPreview effect={selected} paths={selectedPaths}
                    time={selected.start + (play ? elapsed ?? 0 : selected.duration * .45)} />}
            </button>
            {showBrush && !selectedPaths && <p role="status" className="text-cyan-100">
                {brush.error || (loadError ? '효과 글자 미리보기를 불러오지 못했습니다.' : '효과 글자 모양을 불러오는 중입니다.')}
            </p>}
            <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={button} disabled={disabled || selected.duration < .13 || (showBrush && !selectedPaths)}
                    onClick={()=>{setElapsed(0);setPlay(Date.now())}}>움직임 미리보기</button>
                <button type="button" className={button} disabled={disabled}
                    onClick={()=>{setPlay(0);onChange(items.filter((_,i)=>i!==index))}}>이 효과 글자 제거</button>
            </div>
        </>}
    </section>
}
