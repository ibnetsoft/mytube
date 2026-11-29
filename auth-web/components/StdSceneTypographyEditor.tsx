'use client'

import { useEffect, useMemo, useState } from 'react'
import { effectTextDesign, effectTextPose, EFFECT_MOTIONS, NEW_EFFECT_TEXT, needsBrushOutline, type EffectBrushPaths, type EffectText } from '@/lib/stdEffectText'

let browserOutline: Promise<(text: string) => EffectBrushPaths> | undefined
function loadBrushOutline() {
    browserOutline ??= import('@/lib/stdBrushGlyphs').then(async ({ BRUSH_FONT_URL, brushOutline, parseBrushFont }) => {
        const response = await fetch(BRUSH_FONT_URL)
        if (!response.ok) throw Error('붓글씨 글꼴을 불러오지 못했습니다.')
        const font = parseBrushFont(await response.arrayBuffer())
        return (text: string) => brushOutline(font,text)
    }).catch(error => { browserOutline=undefined; throw error })
    return browserOutline
}

function TypographyPreview({ effect, time, paths }: { effect: EffectText; time: number; paths?: EffectBrushPaths }) {
    const design = effectTextDesign(effect, paths)
    const pose = effectTextPose(design,time)
    const path = design.paths.map(points => 'M' + points.map(p => p.join(' ')).join('L') + 'Z').join(' ')
    const glow = effect.preset === 'brush_glow'
    return <svg aria-hidden="true" viewBox="0 0 1920 1080" className="pointer-events-none absolute inset-0 h-full w-full">
        <g opacity={pose.opacity} transform={'translate(' + pose.x + ' ' + pose.y + ') rotate(' + effect.angle + ') scale(' + pose.scale + ')'}>
            {design.vector ? <path d={path} fill={effect.color} fillRule="evenodd" stroke="#fff4ed" strokeWidth="6"
                strokeLinejoin="round" style={{ filter: 'drop-shadow(0px 0px 12px #ff3a41) drop-shadow(0px 0px 22px #ff152b)' }} />
                : <text textAnchor="middle" dominantBaseline="central" fill={effect.color} stroke={glow ? '#fff4ed' : '#181219'}
                    strokeWidth={glow ? 8 : 12} strokeLinejoin="round" paintOrder="stroke"
                    fontFamily="Black Han Sans, Malgun Gothic, sans-serif" fontWeight={800}
                    fontSize={Math.min(235,560/Math.max(2,effect.text.length))}
                    style={glow ? { filter: 'drop-shadow(0px 0px 16px #ff3a41)' } : {}}>{effect.text}</text>}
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
    const [outline, setOutline] = useState<((text: string) => EffectBrushPaths) | null>(null)
    const [loadError,setLoadError] = useState(false)
    useEffect(() => {
        if (!showBrush || outline) return
        let active = true
        setLoadError(false)
        loadBrushOutline().then(convert=>{if(active)setOutline(()=>convert)})
            .catch(()=>{if(active)setLoadError(true)})
        return ()=>{active=false}
    }, [showBrush,outline])
    const brush = useMemo(() => {
        if (!showBrush || !outline) return { paths: undefined, error: '' }
        try { return { paths: outline(selected.text), error: '' } }
        catch { return { paths: undefined, error: '붓글씨로 표시할 수 없는 문자가 있습니다.' } }
    }, [showBrush,outline,selected?.text])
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
                <label>스타일<select className={field} value={selected.preset} disabled={disabled}
                    onChange={event=>setEffect({preset:event.currentTarget.value as EffectText['preset']})}>
                    <option value="brush_glow">붓획·발광</option><option value="ink">굵은 먹 글자</option>
                </select></label>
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
                {(!showBrush || brush.paths) && <TypographyPreview effect={selected} paths={brush.paths}
                    time={selected.start + (play ? elapsed ?? 0 : selected.duration * .45)} />}
            </button>
            {showBrush && !brush.paths && <p role="status" className="text-cyan-100">
                {brush.error || (loadError ? '붓글씨 미리보기를 불러오지 못했습니다.' : '붓글씨 모양을 불러오는 중입니다.')}
            </p>}
            <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={button} disabled={disabled || selected.duration < .13 || (showBrush && !brush.paths)}
                    onClick={()=>{setElapsed(0);setPlay(Date.now())}}>움직임 미리보기</button>
                <button type="button" className={button} disabled={disabled}
                    onClick={()=>{setPlay(0);onChange(items.filter((_,i)=>i!==index))}}>이 효과 글자 제거</button>
            </div>
        </>}
    </section>
}
