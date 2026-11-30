'use client'

import type { SupportedLocale } from '@/lib/i18n'
import { createSceneEffectUi, sceneEffectNotice } from '@/lib/stdSceneEffectUi'

import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { ArrowLeft, Camera, Check, ChevronRight, Clapperboard, Crosshair, Layers, Play, Sparkles, X } from 'lucide-react'
import { sceneMotionStyle, SCENE_MOTIONS } from '@/lib/stdSceneMotion'
import { splitWuxiaMotion, WUXIA_MOTIONS, wuxiaMotionFrame } from '@/lib/stdWuxiaMotion'
import { wuxiaTransitionFrame } from '@/lib/stdWuxiaTransition'
import type { StdSceneEffectChoice, StdSceneEffectDirection } from '@/lib/stdSceneEffectChoice'
import { SCENE_DIRECTION_GROUPS as directions } from '@/lib/stdSceneEffectCatalog'
import { DEFAULT_IMPACT_SHAKE_SECONDS, MIN_EFFECT_DURATION_SECONDS, effectDurationFits, effectDurationWindow, isEffectDurationSeconds, isOutgoingEffectDirection } from '@/lib/stdEffectDuration'

export type { StdSceneEffectChoice } from '@/lib/stdSceneEffectChoice'

export type SceneEffectPreviewSource = {
    number: number
    title?: string
    imageUrl?: string | null
    videoUrl?: string | null
    previousImageUrl?: string | null
    duration?: number
    recordedDuration?: number
    displayedFrames?: number
    motion?: string
    speed?: number
    transition?: string
    cameraLocked?: boolean
    videoStart?: number
    videoEnd?: number
    videoOffset?: number
}

type Option = { id: string; label: string }
type Family = 'visual' | 'movement' | 'camera' | 'transition'
type Preset = Option & { kind: StdSceneEffectChoice['kind'] }
type DurationMode = 'auto' | 'seconds' | 'legacyShake'
type Props = {
    locale?: SupportedLocale
    scenes: readonly SceneEffectPreviewSource[]
    transitions: readonly Option[]
    wuxia: boolean
    fps: 24 | 30
    previewTransitionStyle?: (id: string, exiting: boolean) => CSSProperties
    mediaHeaders?: Record<string, string>
    initialDirection?: StdSceneEffectDirection | null
    onClose: () => void
    onApply: (choice: StdSceneEffectChoice) => Promise<void>
}

const families = [
    { id:'visual', title:'시각 효과', description:'빛·기운, 충격, 날씨, 말풍선·글자', icon:Sparkles, color:'bg-amber-500/10 text-amber-300' },
    { id:'movement', title:'화면 안 움직임', description:'인물·소품, 패럴럭스, 클로즈업 패널', icon:Layers, color:'bg-teal-500/10 text-teal-300' },
    { id:'camera', title:'카메라 이동', description:'고정, 줌, 상하좌우 팬', icon:Camera, color:'bg-violet-500/15 text-violet-300' },
    { id:'transition', title:'화면 전환', description:'씬 경계의 컷, 디졸브, 슬라이드', icon:Clapperboard, color:'bg-sky-500/10 text-sky-300' },
] as const


function presetGroups(family: Family, { wuxia, transitions }: Props): {label: string; items: Preset[]}[] {
    const planned = directions[family].map(({ label, entries }) => ({
        label, items: entries.map(([id, label]): Preset => ({ id, label, kind:'direction' })),
    }))
    if (family === 'camera') {
        const choices = wuxia ? WUXIA_MOTIONS : SCENE_MOTIONS
        const options = choices.map(({ id, label }): Preset => ({ id, label, kind:'camera' }))
        return [{ label:'카메라', items:options.filter(o => !o.id.includes('_zoom_')) },
            ...(wuxia ? [{ label:'팬 + 줌', items:options.filter(o => o.id.includes('_zoom_')) }] : []), ...planned]
    }
    if (family === 'transition') return [
        { label:'화면 전환', items:transitions.map(o => ({ ...o, kind:'transition' })) }, ...planned,
    ]
    return planned
}

const durationOf = (s: SceneEffectPreviewSource) => Number.isFinite(s.duration) && Number(s.duration) > 0 ? Number(s.duration) : 3
const isCameraLocked = (s: SceneEffectPreviewSource) => Boolean(s.videoUrl || s.cameraLocked)
const fieldStyle = 'mt-1.5 w-full rounded-md border border-white/15 bg-[#11151d] px-2.5 py-2 text-sm text-white'
const buttonStyle = 'rounded-md border border-white/15 px-3 py-2 text-xs text-slate-200 hover:bg-white/10 disabled:opacity-40'

type Point = { x: number; y:number }
type PreviewProps = {
    locale?: SupportedLocale
    scene: SceneEffectPreviewSource; choice: Preset | null; speed?: number; wuxia: boolean
    point: Point; onPoint: (point: Point) => void; at: number; transitionStyle?: Props['previewTransitionStyle']
}
function EffectPreview({ locale, scene, choice, speed, wuxia, point, onPoint, at, transitionStyle }: PreviewProps) {
    const ui = createSceneEffectUi(locale)
    const [seconds,setSeconds] = useState<number | null>(null)
    const [playing,setPlaying] = useState(false)
    const [imageRatio,setImageRatio] = useState(16/9)
    const [videoRatio,setVideoRatio] = useState(16/9)
    const [mediaDuration,setMediaDuration] = useState<number>()
    const [sourceError,setSourceError] = useState(false)
    const frame = useRef(0)
    const video = useRef<HTMLVideoElement>(null)
    const duration = durationOf(scene)
    const boundary = choice?.kind === 'transition' && choice.id !== 'fade_out'
    const lead = boundary && scene.previousImageUrl ? .25 : 0
    const selectable = choice?.kind === 'direction'
    const hasMedia = Boolean(scene.imageUrl || scene.videoUrl)
    const sourceIn=Math.max(0,scene.videoStart ?? 0)
    const sourceOut=Math.min(scene.videoEnd ?? Infinity,mediaDuration ?? Infinity)
    const offset=Math.max(0,scene.videoOffset ?? 0)
    const idleTime=selectable ? at/100*duration : 0
    const sourceTime=(t:number)=>sourceIn+t-offset
    const clipActive=(t:number)=>Boolean(scene.videoUrl)&&t>=offset&&sourceTime(t)<sourceOut
    const displayedTime=Math.max(0,seconds ?? idleTime)
    const visibleVideo=clipActive(displayedTime)
    const ratio=visibleVideo ? videoRatio : imageRatio
    useEffect(()=>{
        const el=video.current
        if(el && seconds===null && el.readyState>=1) {
            const desired=Math.max(sourceIn,Math.min(sourceIn+idleTime-offset,sourceOut))
            if(Number.isFinite(desired)&&Math.abs(el.currentTime-desired)>.02)el.currentTime=desired
        }
    },[idleTime,offset,sourceIn,sourceOut,seconds])
    useEffect(() => () => cancelAnimationFrame(frame.current), [])
    function replay() {
        cancelAnimationFrame(frame.current)
        const started = performance.now()
        const media = video.current
        if (media) { media.pause(); if(media.readyState>=1)media.currentTime=sourceIn }
        let startedVideo = false
        function tick(now: number) {
            const t=(now-started)/1000-lead
            if(media && !startedVideo && clipActive(t) && media.readyState>=2) {
                startedVideo=true;media.currentTime=sourceTime(t);void media.play().catch(()=>{})
            }
            if(media && startedVideo && !clipActive(t))media.pause()
            setSeconds(Math.min(t,duration))
            if (t<duration) frame.current=requestAnimationFrame(tick)
            else { setPlaying(false); media?.pause() }
        }
        setPlaying(true)
        frame.current=requestAnimationFrame(tick)
    }
    const t = Math.max(0,seconds ?? 0)
    let imageStyle: CSSProperties = {}
    let outgoing: CSSProperties | undefined
    let flash = 0
    if (seconds != null && choice?.kind === 'camera' && !isCameraLocked(scene)) {
        const rate=speed ?? scene.speed ?? (wuxia ? 1 : choice.id.startsWith('zoom_') ? 1.5 : 1)
        if (wuxia) {
            const motion=wuxiaMotionFrame({}, { image_effect:choice.id,motion_speed:rate },{},scene.number,t,0,duration)
            imageStyle.transform='translate('+motion.dx*100+'%, '+motion.dy*100+'%) scale('+motion.scale+')'
        } else imageStyle=sceneMotionStyle(choice.id,t,0,duration,rate)
    }
    if (seconds != null && choice?.kind === 'transition') {
        if (wuxia) {
            const effect=wuxiaTransitionFrame({}, { transition_effect:choice.id },scene.number,t,0,duration)
            imageStyle={transform:'translate('+effect.dx*100+'%, '+effect.dy*100+'%) scale('+effect.scale+')',opacity:seconds<0?0:effect.opacity}
            flash=seconds<0?0:effect.flash
        } else if (boundary && lead && (seconds<0 || (choice.id!=='none' && seconds<.55))) {
            outgoing=transitionStyle?.(choice.id,seconds>=0) ?? { opacity:seconds<0?1:0,transition:'opacity 520ms ease-out' }
        }
    }
    const pad=ratio>16/9 ? {width:'100%',height:(16/9)/ratio*100+'%'} : {width:ratio/(16/9)*100+'%',height:'100%'}
    const showBackdrop=wuxia && choice?.kind==='transition' && seconds!=null && (seconds<0 || choice.id.startsWith('wipe_') || choice.id==='dissolve')
    const note = selectable?'대상 위치':choice?'동작 미리보기':'선택한 소스'
    return <section aria-label={ui('선택한 씬 미리보기')} className="min-w-0">
        <p className="mb-2 flex justify-between gap-2 text-xs text-slate-400"><span>{ui('씬 {scene}', {scene:scene.number})}</span><span>{ui(note)}</span></p>
        {scene.title && <h3 className="mb-2 break-words text-sm font-bold">{scene.title}</h3>}
        <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-lg bg-black">
            {showBackdrop && scene.previousImageUrl && <img alt="" src={scene.previousImageUrl} className="absolute inset-0 h-full w-full object-contain"/>}
            <div className="relative shrink-0" style={pad}>
                <div className="absolute inset-0" style={imageStyle}>
                    {scene.imageUrl && <img src={scene.imageUrl} alt={ui('씬 {scene} 원화', {scene:scene.number})} className="absolute inset-0 h-full w-full object-contain"
                        onLoad={e=>{const image=e.currentTarget;setImageRatio(image.naturalWidth/image.naturalHeight)}} onError={()=>setSourceError(true)}/>}
                    {scene.videoUrl && <video ref={video} src={scene.videoUrl} playsInline muted preload="auto" controls={!choice && !scene.videoEnd && !scene.videoOffset}
                        onLoadedMetadata={e=>{const v=e.currentTarget;if(v.videoWidth&&v.videoHeight)setVideoRatio(v.videoWidth/v.videoHeight);setMediaDuration(v.duration);v.currentTime=Math.min(v.duration,Math.max(sourceIn,sourceTime(idleTime)))}} onError={()=>setSourceError(true)}
                        aria-label={ui('씬 {scene} 영상', {scene:scene.number})} style={{visibility:visibleVideo?'visible':'hidden'}} className="absolute inset-0 h-full w-full bg-black object-contain"/>}
                </div>
                {selectable && hasMedia && !sourceError && <>
                    <button type="button" aria-label={ui('연출 대상 위치 지정, 방향키로 조정하거나 Enter로 중앙 선택')} className="absolute inset-0 cursor-crosshair"
                        onKeyDown={e=>{
                            if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return
                            e.preventDefault()
                            const dx=Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft')
                            const dy=Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp')
                            onPoint({x:Math.max(0,Math.min(100,point.x+dx)),y:Math.max(0,Math.min(100,point.y+dy))})
                        }}
                        onClick={e=>{
                            if(!e.detail){onPoint({x:50,y:50});return}
                            const r=e.currentTarget.getBoundingClientRect()
                            onPoint({x:Math.round(100*(e.clientX-r.left)/r.width),y:Math.round(100*(e.clientY-r.top)/r.height)})
                        }}/>
                    <span className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/50 p-1 text-violet-200" style={{left:point.x+'%',top:point.y+'%'}}><Crosshair size={22}/></span>
                </>}
            </div>
            {outgoing && scene.previousImageUrl && <img src={scene.previousImageUrl} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-contain" style={outgoing}/>}
            {flash>0&&<div className="absolute inset-0 bg-white" style={{opacity:flash}}/>}
            {(!hasMedia||sourceError) && <span className="absolute rounded bg-black/80 px-2 py-1 text-xs text-slate-300">{ui(sourceError?'소스를 불러오지 못했습니다':'표시할 소스가 없습니다')}</span>}
        </div>
        {choice && !selectable && <div className="mt-2 flex items-center justify-between gap-2">
            <button type="button" disabled={!hasMedia||sourceError} className={buttonStyle+' inline-flex items-center gap-1'} onClick={replay}><Play size={13}/>{ui(playing?'처음부터 재생':'미리보기 재생')}</button>
            <span className="text-xs tabular-nums text-slate-400">{t.toFixed(2)} / {duration.toFixed(2)}{ui('초')}</span>
        </div>}
        {selectable && hasMedia && <p className="mt-2 text-xs leading-relaxed text-violet-200">{ui('미리보기에서 연출을 적용할 위치를 선택하세요.')}</p>}
    </section>
}

function usePreviewAsset(source: string | null | undefined, headers: Props['mediaHeaders'], video = false) {
    const [resolved,setResolved] = useState<{ key:string; url:string; failed:boolean } | null>(null)
    const serializedHeaders=JSON.stringify(headers || {})
    let internal: URL | null = null
    if (source && typeof window!=='undefined') {
        try { const url = new URL(source,window.location.href)
            const projectAsset=/^\/api\/std\/projects\/[^/]+\/assets\/file\/?$/.test(url.pathname)
            const gcsImage=!video && url.pathname==='/api/std/assets/gcs-file'
            if(url.origin===window.location.origin && (projectAsset || gcsImage)) {
                if(gcsImage)url.searchParams.set('preview','960')
                internal=url
            }
        } catch { /* The media element will report a malformed external source. */ }
    }
    const href=internal?.href
    const key=href ? href+' '+serializedHeaders : ''
    useEffect(()=>{
        if(!href)return
        const controller=new AbortController()
        let objectUrl=''
        async function resolve() {
            const url=new URL(href!)
            if(video)url.searchParams.set('delivery','url')
            const res=await fetch(url,{headers:JSON.parse(serializedHeaders),signal:controller.signal,redirect:'error'})
            if(!res.ok)throw Error('소스 조회 실패')
            let media=''
            if(video && res.headers.get('content-type')?.includes('application/json')) {
                const payload=await res.json()
                if(typeof payload.url!=='string'||!/^https:\/\//i.test(payload.url))throw Error('영상 주소 오류')
                media=payload.url
            } else {
                const blob=await res.blob()
                if(controller.signal.aborted)return
                objectUrl=URL.createObjectURL(blob)
                media=objectUrl
            }
            if(!controller.signal.aborted)setResolved({key,url:media,failed:false})
        }
        void resolve().catch(()=>{if(!controller.signal.aborted)setResolved({key,url:'',failed:true})})
        return ()=>{controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl)}
    },[href,key,serializedHeaders,video])
    return internal ? (resolved?.key===key ? resolved : {url:'',failed:false}) : {url:source || '',failed:false}
}

function SourcePreview(props: PreviewProps & { mediaHeaders:Props['mediaHeaders'] }) {
    const { scene,choice,mediaHeaders }=props
    const ui = createSceneEffectUi(props.locale)
    const image=usePreviewAsset(scene.imageUrl,mediaHeaders)
    const video=usePreviewAsset(scene.videoUrl,mediaHeaders,true)
    const previous=usePreviewAsset(choice?.kind==='transition'?scene.previousImageUrl:null,mediaHeaders)
    const failed=image.failed||video.failed||previous.failed
    const loading=Boolean((scene.imageUrl&&!image.url&&!image.failed)||(scene.videoUrl&&!video.url&&!video.failed))
    return <div>
        <EffectPreview key={[scene.number, image.url, video.url, previous.url,choice?.id, props.speed].join(':')}
            {...props} scene={{...scene,imageUrl:image.url,videoUrl:video.url,previousImageUrl:previous.url}}/>
        {(failed || loading) && <p role="status" className="mt-2 text-xs text-slate-300">{ui(failed?'미리보기 소스를 불러오지 못했습니다.':'미리보기를 불러오는 중…')}</p>}
    </div>
}

const progressLabels=['종류','연출 선택','설정·적용']
function readInitialDirection(direction?: StdSceneEffectDirection | null) {
    if (!direction) return null
    for (const family of families) {
        for (const group of directions[family.id]) {
            const entry=group.entries.find(([id])=>id===direction.id)
            if(entry)return {family:family.id,group:group.label, preset:{kind:'direction' as const,id:entry[0],label:entry[1]}}
        }
    }
    return null
}

export default function StdSceneEffectPicker(props: Props) {
    const { scenes,initialDirection,wuxia,onApply,onClose }=props
    const ui = createSceneEffectUi(props.locale)
    const initial=readInitialDirection(initialDirection)
    const [step,setStep]=useState(initial?3:1)
    const [family,setFamily]=useState<Family>(initial?.family || 'visual')
    const [groupLabel,setGroupLabel]=useState(initial?.group || '')
    const [choice,setChoice]=useState<Preset|null>(initial?.preset || null)
    const [index,setIndex]=useState(0)
    const [speed,setSpeed]=useState<number>()
    const [point,setPoint]=useState<Point>({x:Math.round((initialDirection?.x ?? .5)*100),y:Math.round((initialDirection?.y ?? .5)*100)})
    const [at,setAt]=useState((initialDirection?.at ?? 0)*100)
    const savedSeconds=initialDirection?.duration_seconds
    const savedShake=initialDirection?.id==='impact_shake'
    const [durationInput,setDurationInput]=useState(String(savedSeconds ?? (savedShake ? DEFAULT_IMPACT_SHAKE_SECONDS : '')))
    const [durationMode,setDurationMode]=useState<DurationMode>(savedSeconds!==undefined ? 'seconds' : savedShake ? 'legacyShake' : 'auto')
    const [note,setNote]=useState(initialDirection?.note || '')
    const [busy,setBusy]=useState(false)
    const [error,setError]=useState('')
    const committing=useRef(false)
    const dialog=useRef<HTMLDialogElement>(null)
    const title=useId()
    const durationHelp=useId()
    const stepHeading=useRef<HTMLHeadingElement>(null)
    const previousStep=useRef(step)
    useEffect(()=>{
        const el=dialog.current
        const trigger=document.activeElement instanceof HTMLElement?document.activeElement:null
        if(el&&!el.open)el.showModal()
        return ()=>{el?.close();trigger?.focus({preventScroll:true})}
    },[])
    useEffect(()=>{
        if(step!==previousStep.current){stepHeading.current?.focus({preventScroll:true});previousStep.current=step}
    },[step])

    const scene=scenes[index] || scenes[0]
    if(!scene)return null
    const group=presetGroups(family,props)
    const section=group.find(g=>g.label===groupLabel) || group[0]
    const activeFamily=families.find(c=>c.id===family)!
    const cameraBlocked=choice?.kind==='camera' && scenes.some(isCameraLocked)
    const direction=choice?.kind==='direction' ? choice : null
    const impact=direction?.id==='impact_shake'
    const endsAtBoundary=direction && durationMode==='seconds' && isOutgoingEffectDirection(direction.id)
    const seconds=Number(durationInput)
    const anchor=at/100
    const fps=props.fps
    const sceneSeconds=direction ? scene.recordedDuration ?? scene.duration : scene.duration
    const startSeconds=sceneSeconds===undefined ? null : sceneSeconds*anchor
    let durationError=''
    let durationReadout=''
    let previewAt=at
    let maxSeconds: number | undefined
    if(direction && durationMode==='seconds') {
        let limitingScene: {number:number; seconds:number; maxSeconds:number; displayedFrames?:number} | undefined
        for(const target of scenes) {
            const length=target.recordedDuration ?? target.duration
            if(length===undefined)continue
            const window=effectDurationWindow(direction.id,length,fps,anchor,seconds,target.displayedFrames)
            if(!limitingScene || window.maxSeconds<limitingScene.maxSeconds) {
                limitingScene={number:target.number,seconds:length,maxSeconds:window.maxSeconds,displayedFrames:target.displayedFrames}
            }
        }
        maxSeconds=limitingScene?.maxSeconds
        if(!isEffectDurationSeconds(seconds))durationError=ui('지속시간을 0.10초 이상의 숫자로 입력해 주세요.')
        else if(limitingScene && !effectDurationFits(direction.id,seconds,limitingScene.seconds,fps,anchor,limitingScene.displayedFrames)) {
            if(limitingScene.maxSeconds<MIN_EFFECT_DURATION_SECONDS) {
                durationError=endsAtBoundary ? ui('{scene}번 씬의 길이가 너무 짧아 전환 시간을 지정할 수 없습니다.', {scene:limitingScene.number})
                    : ui('{scene}번 씬에서 연출을 적용할 시간이 부족합니다. 시작 지점을 앞당겨 주세요.', {scene:limitingScene.number})
            } else {
                const correction=endsAtBoundary ? '지속시간을 줄여 주세요.' : '시작 지점을 앞당기거나 지속시간을 줄여 주세요.'
                durationError=ui('{scene}번 씬에서 최대 {seconds}초까지 가능합니다. {correction}', {scene:limitingScene.number,seconds:limitingScene.maxSeconds.toFixed(2),correction:ui(correction)})
            }
        } else if(sceneSeconds!==undefined) {
            const {startFrame}=effectDurationWindow(direction.id,sceneSeconds,fps,anchor,seconds,scene.displayedFrames)
            const span=Math.round(seconds*fps)
            if(endsAtBoundary)previewAt=100*startFrame/(fps*sceneSeconds)
            durationReadout=ui('{range} {start}초 ~ {end}초 · {frames}프레임 ({fps}fps)', {range:ui(scene.recordedDuration===undefined?'예상 구간':'적용 구간'), start:(startFrame/fps).toFixed(2), end:((startFrame+span)/fps).toFixed(2), frames:span, fps})
        }
    }
    const saved=(p: Preset)=>scenes.every(s=>p.kind==='camera'?splitWuxiaMotion(s.motion ?? 'none').id===p.id:p.kind==='transition'?s.transition===p.id:false)
    const native=choice && choice.kind!=='direction'
    const boundary=choice?.kind==='transition' ? choice.id==='fade_out'?ui('씬 {scene} 끝',{scene:scene.number}):scene.number===1?ui('첫 씬 시작'):ui('씬 {scene}',{scene:scene.number-1})+' → '+scene.number : null
    function choose(p: Preset) {
        setChoice(p);setStep(3);setError('');setSpeed(undefined)
        setDurationInput(p.id==='impact_shake' ? String(DEFAULT_IMPACT_SHAKE_SECONDS) : '')
        setDurationMode(p.id==='impact_shake' ? 'seconds' : 'auto')
        setNote('');setAt(0);setPoint({x:50,y:50})
    }
    async function apply() {
        if(!choice||committing.current||cameraBlocked||durationError)return
        committing.current=true;setBusy(true);setError('')
        const value: StdSceneEffectChoice=choice.kind==='direction' ? {
            kind:'direction',id:choice.id,label:choice.label,note:note.trim(),x:point.x/100,y:point.y/100,at:at/100,
            ...(durationMode==='seconds' && {duration_seconds:seconds}),
        } : choice.kind==='camera' ? {kind:'camera',id:choice.id,...(speed===undefined?{}:{speed})} : {kind:'transition',id:choice.id}
        try{await onApply(value);onClose()}
        catch(e){setError(e instanceof Error?e.message:'씬 연출을 저장하지 못했습니다. 다시 시도해 주세요.')}
        finally{committing.current=false;setBusy(false)}
    }
    function back() {
        if(busy)return
        setError('');if(step===1)onClose();else setStep(step-1)
    }
    return <dialog ref={dialog} aria-labelledby={title} onCancel={e=>{e.preventDefault();if(!committing.current)onClose()}}
        onClick={e=>{e.stopPropagation();if(e.target===e.currentTarget&&!committing.current){const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientY<r.top||e.clientX>r.right||e.clientY>r.bottom)onClose()}}}
        className="m-auto max-h-[92dvh] w-[min(94vw,740px)] overflow-y-auto rounded-2xl border border-white/15 bg-[#151820] p-0 text-white shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-[1px]">
        <header className="flex items-center justify-between gap-4 px-5 pb-3 pt-4">
            <h2 id={title} className="text-lg font-bold">{ui('씬 연출')}</h2>
            <button type="button" disabled={busy} onClick={onClose} aria-label={ui('연출 팝업 닫기')} className="rounded-full p-2 text-slate-300 hover:bg-white/10"><X size={18}/></button>
        </header>
        <ol aria-label={ui('씬 연출 단계')} className="flex flex-wrap items-center gap-2 border-b border-white/10 px-5 pb-3">
            {progressLabels.map((label,i)=><li key={label} aria-current={step===i+1?'step':undefined} className={'flex items-center gap-1.5 text-xs '+(step===i+1?'text-violet-200':'text-slate-400')}>
                {i>0&&<ChevronRight aria-hidden size={12}/>}<span className={'grid h-5 w-5 place-items-center rounded-full '+(step===i+1?'bg-violet-300 font-bold text-violet-950':'bg-white/10')}>{i+1}</span>{ui(label)}</li>)}
        </ol>
        <div className="grid min-w-0 sm:grid-cols-[.98fr_1.02fr]">
            <div className="min-w-0 bg-[#10131a] p-4 sm:border-r sm:border-white/10">
                {scenes.length>1&&<label className="mb-3 block text-xs text-slate-300">{ui('미리 볼 씬')}
                    <select className={fieldStyle} disabled={busy} value={index} onChange={e=>setIndex(Number(e.target.value))}>
                        {scenes.map((item,i)=><option key={item.number} value={i}>{ui('씬 {scene}',{scene:item.number})}{item.title?' · '+item.title:''}</option>)}
                    </select></label>}
                <SourcePreview locale={props.locale} scene={direction && scene.recordedDuration!==undefined ? {...scene,duration:scene.recordedDuration} : scene} choice={step===3?choice:null} wuxia={wuxia} point={point} at={previewAt} onPoint={setPoint}
                    speed={speed} transitionStyle={props.previewTransitionStyle} mediaHeaders={props.mediaHeaders}/>
                {step===3 && boundary && <p className="mt-3 border-t border-white/10 pt-2 text-xs text-sky-200">{boundary}</p>}
            </div>
            <main className="min-w-0 p-4">
                <h3 ref={stepHeading} tabIndex={-1} className="mb-3 text-base font-semibold focus:outline-none">{ui(step===1?'어떤 연출을 넣을까요?':step===2?activeFamily.title:choice?.label || '')}</h3>
                {step===1 && <div className="grid gap-2">{families.map(f=>{
                    const Icon=f.icon
                    return <button key={f.id} type="button" onClick={()=>{setFamily(f.id);setGroupLabel('');setStep(2)}}
                        className="flex items-center gap-3 rounded-lg border border-white/10 bg-[#20242d] p-3 text-left hover:border-violet-400/60">
                        <span className={'grid size-9 shrink-0 place-items-center rounded-lg '+f.color}><Icon size={19}/></span>
                        <span className="min-w-0 flex-1"><b className="block text-sm">{ui(f.title)}</b><span className="mt-1 block text-xs text-slate-400">{ui(f.description)}</span></span><ChevronRight size={15} className="text-slate-400"/>
                    </button>
                })}</div>}
                {step===2 && <><div className="mb-3 flex flex-wrap gap-1.5">{group.map(g=><button type="button" key={g.label} aria-pressed={section.label===g.label}
                    className={'rounded-full border px-2.5 py-1 text-xs '+(section.label===g.label?'border-violet-400/60 bg-violet-500/15 text-violet-200':'border-white/15 text-slate-300')}
                    onClick={()=>setGroupLabel(g.label)}>{ui(g.label)}</button>)}</div>
                    <div className="grid grid-cols-2 gap-2">{section.items.map(p=><button type="button" key={p.id} onClick={()=>choose(p)}
                        className="rounded-lg border border-white/10 bg-[#20242d] p-2.5 text-left hover:border-violet-400/60">
                        <span className="block break-keep text-sm font-medium">{ui(p.label)}</span>
                        <span className="mt-1 block text-[11px] text-slate-400">{ui(p.kind==='direction'?'AE 작업 지시':saved(p)?'현재 설정':'씬 설정')}</span>
                    </button>)}</div>
                </>}
                {step===3 && choice && <div className="space-y-3 text-xs text-slate-300">
                    {choice.kind==='camera'&&<><p>{ui('씬의 첫 프레임부터 마지막 프레임까지 적용합니다.')}</p>
                        {choice.id!=='none'&&<label className="block">{ui('이동 속도')}<select value={speed??''} disabled={busy} onChange={e=>setSpeed(e.target.value?Number(e.target.value):undefined)} className={fieldStyle}>
                            <option value="">{ui('각 씬의 기존 속도 유지')}</option>{[.5,1,1.5,2,3].map(v=><option key={v} value={v}>{v}×</option>)}
                        </select></label>}</>}
                    {cameraBlocked&&<p role="status" className="rounded border border-amber-400/30 bg-amber-300/10 p-2 text-amber-200">{ui('선택한 씬에 원본 움직임을 유지하는 소스가 있습니다. 카메라 이동은 스틸 이미지 씬에서 선택할 수 있습니다.')}</p>}
                    {choice.kind==='transition'&&<p className="leading-relaxed">{ui(choice.id==='fade_out'?'선택한 씬의 끝에 페이드아웃을 적용합니다.':'선택한 씬으로 들어오는 경계에 적용합니다.')}</p>}
                    {native&&<p>{ui('이 씬에 저장된 {setting} 설정을 교체합니다.',{setting:ui(choice.kind==='camera'?'카메라':'전환')})}</p>}
                    {choice.kind==='direction'&&<>
                        <fieldset disabled={busy} className="grid grid-cols-2 gap-2">
                            <legend className="mb-2 font-medium text-slate-200">{ui('대상 위치')}</legend>
                            {(['x','y'] as const).map(axis=><label key={axis} className="block">{ui(axis==='x'?'가로':'세로')} {point[axis]}%
                                <input type="range" min={0} max={100} value={point[axis]} onChange={e=>setPoint({...point,[axis]:Number(e.target.value)})}
                                    className="mt-2 block w-full accent-violet-300"/></label>)}
                        </fieldset>
                        {endsAtBoundary ? <p className="text-slate-200">{ui('전환 종료 지점 · 씬 끝')}</p> : <label className="block">{ui('시작 지점')} {Number(at.toFixed(2))}%{startSeconds!==null && (' · '+ui('이 씬 {seconds}초',{seconds:startSeconds.toFixed(2)}))}
                            <input type="range" min={0} max={99} value={at} disabled={busy} onChange={e=>{setAt(Number(e.target.value));if(impact)setDurationMode('seconds')}} className="mt-2 block w-full accent-violet-300"/></label>}
                        <fieldset disabled={busy}>
                            <legend className="font-medium text-slate-200">{ui('지속시간 (초)')}</legend>
                            {!impact && <div className="mt-2 flex gap-4">
                                <label className="inline-flex items-center gap-1.5">
                                    <input type="radio" name={durationHelp} className="accent-violet-300" checked={durationMode==='auto'} onChange={()=>setDurationMode('auto')}/>{ui('자동')}
                                </label>
                                <label className="inline-flex items-center gap-1.5">
                                    <input type="radio" name={durationHelp} className="accent-violet-300" checked={durationMode==='seconds'} onChange={()=>setDurationMode('seconds')}/>{ui('직접 입력')}
                                </label>
                            </div>}
                            {durationMode!=='auto' && <>
                                <input type="number" inputMode="decimal" aria-label={ui('지속시간 (초)')} min={MIN_EFFECT_DURATION_SECONDS} max={maxSeconds} step={0.01}
                                    value={durationInput} aria-invalid={Boolean(durationError)} aria-describedby={durationHelp}
                                    onChange={e=>{setDurationInput(e.target.value);setDurationMode('seconds')}} className={fieldStyle+' tabular-nums'}/>
                                <p id={durationHelp} aria-live="polite" className={'mt-1.5 '+(durationError?'text-amber-200':'text-slate-400')}>
                                    {durationError || (durationMode==='legacyShake'?ui('기존 기본값 0.25초 · 시간을 수정하면 새 구간을 적용합니다.'):durationReadout || ui('확정 음성의 씬 구간을 기준으로 적용합니다.'))}
                                </p>
                            </>}
                        </fieldset>
                        <label className="block">{ui('세부 지시')}<textarea rows={3} maxLength={600} value={note} disabled={busy} onChange={e=>setNote(e.target.value)}
                            placeholder={ui('대상, 움직임 또는 표시할 문구')} className={fieldStyle}/></label>
                        {scenes.length>1&&<p className="text-violet-200">{ui(endsAtBoundary?'선택한 각 씬의 끝에 같은 길이의 전환을 적용합니다.':durationMode==='seconds'?'선택한 모든 씬에 같은 시작 비율과 지속시간을 적용합니다.':'선택한 모든 씬에 같은 위치·시점 비율을 저장합니다.')}</p>}
                    </>}
                </div>}
                {error&&<p role="alert" className="mt-3 rounded border border-red-400/30 p-2 text-xs text-red-200">{sceneEffectNotice(props.locale,error)}</p>}
            </main>
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#1b1f28] px-4 py-3">
            <span className="text-xs text-violet-200">{scenes.length===1?ui('씬 {scene} 선택됨',{scene:scene.number}):ui('씬 {count}개 선택됨',{count:scenes.length})}</span>
            <div className="flex items-center gap-2">
                <button type="button" className={buttonStyle} disabled={busy} onClick={back}>{step===1?ui('닫기'):<span className="inline-flex items-center gap-1"><ArrowLeft size={13}/>{ui('이전')}</span>}</button>
                {step===3&&<button type="button" disabled={busy||cameraBlocked||Boolean(durationError)} onClick={()=>void apply()}
                    className="inline-flex items-center gap-1.5 rounded-md bg-violet-300 px-3 py-2 text-xs font-bold text-violet-950 hover:bg-violet-200 disabled:opacity-40">
                    <Check size={15}/>{busy?ui('저장 중…'):choice?.kind==='direction'?ui('작업 지시 저장'):scenes.length>1?ui('{count}개 씬에 적용',{count:scenes.length}):ui('이 씬에 적용')}
                </button>}
            </div>
        </footer>
    </dialog>
}
