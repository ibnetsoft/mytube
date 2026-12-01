'use client'

import StdSceneAeRevisionDots from './StdSceneAeRevisionDots'

import type { SupportedLocale } from '@/lib/i18n'
import { createSceneEffectUi } from '@/lib/stdSceneEffectUi'

import { useEffect, useState } from 'react'
import { NEW_SCENE_WHIP, SCENE_WHIP_DURATIONS, WHIP_DIRECTIONS, whipFraming, type SceneWhip } from '@/lib/stdSceneWhip'

type Size = [number,number]
function Shot({ url, size, view, pan, at, zoomEnd }: { url:string; size:Size|null; view:Size; pan:SceneWhip; at:number; zoomEnd:number }) {
    const crop = size && whipFraming(size[0],size[1],view[0],view[1],pan.direction,at,zoomEnd)
    return <div className="relative overflow-hidden rounded bg-black ring-1 ring-inset ring-white/10" style={{aspectRatio:view[0]+'/'+view[1]}}>
        <img src={url} alt="" draggable={false}
            className={crop ? 'absolute left-0 top-0 max-w-none' : 'absolute inset-0 h-full w-full object-cover'}
            style={crop ? {width:crop.width*100+'%',height:crop.height*100+'%',
                transform:`translate3d(${crop.left/crop.width*100}%, ${crop.top/crop.height*100}%, 0)`} : undefined} />
    </div>
}

export default function StdSceneWhipEditor({ locale, imageUrl, value, onChange, disabled, aspect, fps, revisionCount, zoomEnd }: {
    locale?: SupportedLocale; imageUrl?:string|null; value:SceneWhip|null; onChange:(value:SceneWhip|null)=>void; disabled:boolean; aspect?:string; fps?:number; revisionCount?:number; zoomEnd:number
}) {
    const ui = createSceneEffectUi(locale)
    const [media,setMedia] = useState<{url:string;size:Size}|null>(null)
    const [playing,setPlaying] = useState(false)
    const [progress,setProgress] = useState(0)
    const view:Size = aspect==='9:16' ? [1080,1920] : [1920,1080]
    const rate = fps===30 ? 30 : 24
    const frames = value ? Math.max(2,Math.round(value.seconds*rate)) : 4
    const startFrames = value ? Math.max(1,Math.round(value.start*rate)) : 1

    useEffect(()=>{
        if(!playing || !value) return
        let frame=0
        const origin=performance.now()
        const lead=Math.min(startFrames,rate*2)
        const tick=(now:number)=>{
            const clock=Math.floor((now-origin)*rate/1000)
            setProgress(Math.max(0,Math.min(1,(clock-lead)/frames)))
            if(clock < lead+frames+rate*.45) frame=requestAnimationFrame(tick)
            else setPlaying(false)
        }
        frame=requestAnimationFrame(tick)
        return ()=>cancelAnimationFrame(frame)
    },[playing,value,frames,rate,startFrames])

    if(!imageUrl && !value) return null
    const size = media && media.url===imageUrl ? media.size : null
    const durations: readonly number[] = SCENE_WHIP_DURATIONS
    const update=(next:SceneWhip|null)=>{
        setPlaying(false)
        setProgress(0)
        onChange(next)
    }
    const button='rounded border border-white/15 px-2 py-1.5 text-cyan-100 hover:border-cyan-400 aria-pressed:border-cyan-300 aria-pressed:bg-cyan-950 disabled:opacity-45'
    const input='mt-1 block w-full rounded border border-white/15 bg-[#171d26] px-2 py-1.5 text-white'
    return <section aria-label={ui('빠른 화면 이동')} className="mt-3 space-y-2 rounded-md border border-white/10 bg-[#0f141b] p-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-semibold text-cyan-100">{ui('빠른 화면 이동')}<StdSceneAeRevisionDots count={revisionCount} locale={locale} /></h4>
            {value && <button type="button" className={button} disabled={disabled} onClick={()=>update(null)}>{ui('빠른 이동 끄기')}</button>}
        </div>
        <div role="group" aria-label={ui('빠른 이동 방향')} className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {WHIP_DIRECTIONS.map(direction=><button type="button" key={direction.id} aria-pressed={value?.direction===direction.id}
                className={button} disabled={disabled || !imageUrl}
                onClick={()=>update({...NEW_SCENE_WHIP,...value,direction:direction.id})}>{ui(direction.label)}</button>)}
        </div>
        {value && <>
            {zoomEnd > 1 && <p className="text-cyan-200">{ui('이동 중 확대')}</p>}
            <div className="grid grid-cols-2 gap-2">
                <label>{ui('이동 시작(초)')}<input type="number" step=".01" min=".04" max="3599"
                    value={value.start} className={input} disabled={disabled}
                    onChange={e=>update({...value,start:e.currentTarget.valueAsNumber||.04})}/></label>
                <label>{ui('이동 시간')}<select value={value.seconds} className={input} disabled={disabled}
                    onChange={e=>update({...value,seconds:Number(e.currentTarget.value)})}>
                    {!durations.includes(value.seconds) && <option value={value.seconds}>{value.seconds}{ui('초')}</option>}
                    {durations.map(seconds=><option key={seconds} value={seconds}>{seconds.toFixed(2)}{ui('초')}</option>)}
                </select></label>
            </div>
            {imageUrl && <>
                <img key={imageUrl} src={imageUrl} alt="" className="sr-only"
                    onLoad={e=>setMedia({url:imageUrl,size:[e.currentTarget.naturalWidth,e.currentTarget.naturalHeight]})}/>
                <div className="grid grid-cols-2 gap-2">
                    <figure aria-label={ui('시작 구도')}><Shot url={imageUrl} size={size} view={view} pan={value} at={0} zoomEnd={zoomEnd}/>
                        <figcaption className="mt-1 text-slate-300">{ui('시작 구도')}</figcaption></figure>
                    <figure aria-label={ui('도착 구도')}><Shot url={imageUrl} size={size} view={view} pan={value} at={1} zoomEnd={zoomEnd}/>
                        <figcaption className="mt-1 text-slate-300">{ui('도착 구도')}</figcaption></figure>
                </div>
                <button type="button" className={button} disabled={!size || playing} onClick={()=>{setProgress(0);setPlaying(true)}}>{ui('빠른 이동 미리보기')}</button>
                {(playing || progress===1) && <div aria-label={ui('빠른 이동 미리보기 화면')}>
                    <Shot url={imageUrl} size={size} view={view} pan={value} at={progress} zoomEnd={zoomEnd}/></div>}
            </>}
        </>}
    </section>
}
