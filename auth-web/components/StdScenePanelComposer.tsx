'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronRight, PanelsTopLeft, Pause, Play, Plus, X } from 'lucide-react'
import type { StdPanelComposition, StdPanelRect, StdScenePanel } from '@/lib/stdPanelComposition'
import { panelDisplayName } from '@/lib/stdPanelComposition'
import { stdUiText } from '@/lib/stdUiText'
import type { SupportedLocale } from '@/lib/i18n'
import StdScenePanelCanvas from './StdScenePanelCanvas'
import StdPanelStage from './StdPanelStage'

type Props = {
    sceneNumber: number; sceneTitle?: string; imageUrl: string; duration: number; outputAspect?:string; locale?:SupportedLocale
    value: StdPanelComposition | null; staleSource?:boolean; onApply: (value: StdPanelComposition | null) => Promise<void>; onClose: () => void
}
const button = 'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border border-white/15 bg-[#232c39] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-[#313c4e] disabled:opacity-40'
const primary = 'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md bg-violet-300 px-3 py-1.5 text-xs font-bold text-violet-950 hover:bg-violet-200 disabled:opacity-40'
const input = 'mt-1 block w-full min-w-0 rounded border border-white/15 bg-[#101720] px-2 py-1.5 text-sm text-white focus:border-violet-300'
const steps = ['원화 자르기','화면 배치','재생 확인']
const coordinates = [['x','왼쪽'],['y','위쪽'],['w','너비'],['h','높이']] as const
const box = (x:number,y:number,w:number,h:number):StdPanelRect => ({x,y,w,h})
function initial(): StdPanelComposition {
    return { version:1, panels:[{id:'main',name:'기본 패널',crop:box(0,0,1,1),frame:box(0,0,1,1),fit:'contain',start:0}],caption:'',captionStart:0 }
}
const clamp = (n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,n))
function Numeric({ label, value, min, max, step, update }: { label:string; value:number; min:number; max:number; step:number; update:(value:number)=>void }) {
    const [text,setText] = useState(String(value))
    useEffect(()=>setText(String(value)),[value])
    function commit() {
        if (text===String(value)) return
        const parsed = Number(text)
        if (!text.trim() || !Number.isFinite(parsed)) { setText(String(value));return }
        const next=clamp(parsed,min,max)
        update(next);setText(String(next))
    }
    return <label className="block min-w-0 text-xs text-slate-300">{label}
        <input type="number" inputMode="decimal" min={min} max={max} step={step} className={input}
            value={text} onChange={e=>setText(e.target.value)} onBlur={commit}
            onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur()}}}/>
    </label>
}
function Thumb({ image, crop }: { image:HTMLImageElement | null; crop:StdPanelRect }) {
    const ref=useRef<HTMLCanvasElement>(null)
    useEffect(()=>{
        const ctx=ref.current?.getContext('2d')
        if(!ctx||!image)return
        const sw=crop.w*image.naturalWidth,sh=crop.h*image.naturalHeight
        const scale=Math.max(90/sw,64/sh),cw=90/scale,ch=64/scale
        ctx.clearRect(0,0,90,64)
        ctx.drawImage(image,crop.x*image.naturalWidth+(sw-cw)/2,crop.y*image.naturalHeight+(sh-ch)/2,cw,ch,0,0,90,64)
    },[image,crop])
    return <canvas aria-hidden ref={ref} width={90} height={64} className="h-8 w-[45px] shrink-0 rounded object-cover"/>
}
function Heading({ title, detail }: { title:string; detail?:string }) {
    return <div className="mb-2 flex items-baseline justify-between gap-2"><h3 className="text-sm font-semibold text-white">{title}</h3>
        {detail&&<span className="text-xs tabular-nums text-slate-400">{detail}</span>}</div>
}

export default function StdScenePanelComposer({ sceneNumber,sceneTitle,imageUrl,duration,value,staleSource,outputAspect='16:9',locale='ko',onApply,onClose }:Props) {
    const ui=(key:string,values?:Record<string,string|number>)=>stdUiText(locale,key,values)
    const sceneLabel=ui('씬 {scene}',{scene:sceneNumber})
    const title=useId(),dialog=useRef<HTMLDialogElement>(null),committing=useRef(false)
    const [draft,setDraft]=useState<StdPanelComposition>(()=>value??initial())
    const [selectedId,setSelectedId]=useState(draft.panels[0].id)
    const [step,setStep]=useState(1),[drawing,setDrawing]=useState(false)
    const [art,setArt]=useState<HTMLImageElement|null>(null),[imageError,setImageError]=useState(false)
    const [busy,setBusy]=useState(false),[error,setError]=useState('')
    const [playAt,setPlayAt]=useState<number|null>(null),[time,setTime]=useState(0)
    const selected=draft.panels.find(p=>p.id===selectedId)??draft.panels[0]
    const selectedName=panelDisplayName(selected,ui)
    const seconds=Number.isFinite(duration)&&duration>0?duration:0
    const maxStart=Math.max(0,Math.ceil(seconds*100)-1)/100
    const outOfRange=draft.panels.some(p=>p.start>=seconds)||(Boolean(draft.caption.trim())&&draft.captionStart>=seconds)
    const sourceReady=Boolean(art)&&!imageError
    useEffect(()=>{
        const el=dialog.current
        if(el&&!el.open)el.showModal()
        return ()=>el?.close()
    },[])
    useEffect(()=>{
        setArt(null);setImageError(false)
        if(!imageUrl){setImageError(true);return}
        const image=new Image()
        image.onload=()=>{if(image.naturalWidth&&image.naturalHeight)setArt(image);else setImageError(true)}
        image.onerror=()=>setImageError(true)
        image.src=imageUrl
        return ()=>{image.onload=null;image.onerror=null}
    },[imageUrl])
    useEffect(()=>{
        if(playAt===null)return
        const origin=performance.now()-playAt*1000
        let raf=0
        function tick(now:number){
            const t=clamp((now-origin)/1000,0,seconds)
            setTime(t)
            if(t>=seconds)setPlayAt(null)
            else raf=requestAnimationFrame(tick)
        }
        raf=requestAnimationFrame(tick)
        return ()=>cancelAnimationFrame(raf)
    },[playAt,seconds])
    function changeStep(n:number) {
        setPlayAt(null);setTime(0);setDrawing(false);setStep(n);setError('')
    }
    function changePanel(id:string,patch:Partial<StdScenePanel>) {
        setDraft(prev=>({...prev,panels:prev.panels.map(p=>p.id===id?{...p,...patch}:p)}))
    }
    function addPanel(){
        if(draft.panels.length>=6)return
        const n=draft.panels.length
        let serial=2
        while(draft.panels.some(p=>p.id==='panel-'+serial))serial++
        const id='panel-'+serial
        const panel:StdScenePanel={id,name:'패널 '+serial,crop:box(.3,.25,.4,.45),frame:box(Math.min(.55,.12+n*.07),.2,.39,.42),
            fit:'contain',start:Math.min(maxStart,Math.round(n*.35*100)/100)}
        setDraft(prev=>({...prev,panels:[...prev.panels,panel]}));setSelectedId(id)
        changeStep(1);setDrawing(true)
    }
    function removePanel(){
        if(draft.panels.length<=1)return
        const remaining=draft.panels.filter(p=>p.id!==selected.id)
        setDraft(prev=>({...prev,panels:remaining}));setSelectedId(remaining.at(-1)!.id);setDrawing(false);setPlayAt(null)
    }
    async function save(next:StdPanelComposition|null) {
        if(committing.current || (next&&(!sourceReady||!seconds||outOfRange)))return
        committing.current=true;setBusy(true);setPlayAt(null);setError('')
        try{await onApply(next);onClose()}
        catch(e){setError(e instanceof Error?e.message:'씬 패널 구성을 저장하지 못했습니다. 다시 시도해 주세요.')}
        finally{committing.current=false;setBusy(false)}
    }
    const canvas=<StdScenePanelCanvas locale={locale} src={imageUrl} composition={draft} time={step===3?time:null} outputAspect={step===3?outputAspect:'16:9'}/>
    const select=(id:string)=>setSelectedId(id)
    const pickTab=(id:string)=>{select(id);setDrawing(false);setPlayAt(null)}
    const timeline=[...draft.panels.map(p=>({id:p.id,name:panelDisplayName(p,ui),start:p.start})),
        ...(draft.caption.trim()?[{id:'caption-line',name:ui('포인트 자막'),start:draft.captionStart}]:[])]
    return <dialog ref={dialog} aria-labelledby={title} onCancel={e=>{e.preventDefault();if(!committing.current)onClose()}}
        onClick={e=>e.stopPropagation()}
        className="m-auto max-h-[94dvh] w-[min(96vw,1010px)] overflow-y-auto rounded-2xl border border-[#414c5f] bg-[#181e29] p-0 text-slate-100 shadow-2xl backdrop:bg-black/75">
        <header className="flex items-center gap-3 border-b border-white/10 bg-[#1e2531] px-4 py-4 sm:px-5">
            <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-violet-300/30 bg-violet-300/10 text-violet-200"><PanelsTopLeft size={21}/></span>
            <div className="min-w-0"><p className="truncate text-xs text-slate-400">{sceneLabel}{sceneTitle?' · '+sceneTitle:''}</p><h2 id={title} className="text-lg font-bold">{ui('웹툰 패널 구성')}</h2></div>
            <button type="button" disabled={busy} onClick={onClose} aria-label={ui('패널 구성 닫기')} className="ml-auto rounded p-2 text-slate-300 hover:bg-white/10"><X size={18}/></button>
        </header>
        <fieldset disabled={busy} className="m-0 min-w-0 border-0 p-0">
            <nav aria-label={ui('패널 구성 단계')} className="flex flex-wrap items-center gap-1 border-b border-white/10 bg-[#171d27] px-3 py-2 sm:gap-2 sm:px-5">
                {steps.map((s,i)=><div key={s} className="flex items-center gap-1 sm:gap-2">
                    {i>0&&<ChevronRight aria-hidden size={13} className="text-slate-500"/>}
                    <button type="button" aria-current={step===i+1?'step':undefined} onClick={()=>changeStep(i+1)}
                        className={'flex items-center gap-1.5 py-1.5 text-xs font-medium '+(step===i+1?'text-violet-100':'text-slate-400')}>
                        <span className={'grid h-5 w-5 place-items-center rounded-full '+(step===i+1?'bg-violet-300 text-violet-950':'bg-white/10')}>{i+1}</span>{ui(s)}
                    </button></div>)}
                <span className="ml-auto hidden text-xs tabular-nums text-slate-400 sm:inline">{ui('씬 길이 {seconds}초',{seconds:seconds.toFixed(2)})}</span>
            </nav>
            {staleSource&&<p className="px-4 pt-4 text-sm text-amber-200" role="status">{ui('원화가 바뀌었습니다. 현재 원화에서 패널 영역을 다시 지정해 주세요.')}</p>}
            {!sourceReady&&<p className="px-4 pt-4 text-sm text-amber-200" role={imageError?'alert':'status'}>{ui(imageError?'원화를 불러올 수 없습니다. 씬의 원화를 확인해 주세요.':'씬 원화를 불러오는 중…')}</p>}
            <main className={'grid min-w-0 gap-4 p-4 sm:p-5 '+(step===1?'md:grid-cols-[1.12fr_1fr]':'md:grid-cols-[minmax(0,1.72fr)_minmax(195px,.78fr)]')}>
                {step===1?<><section className="min-w-0"><Heading title={ui('원화')} detail={sceneLabel}/>
                    {art&&<StdPanelStage key="crop" locale={locale} kind="crop" panels={draft.panels} selectedId={selected.id} ratio={art.naturalWidth/art.naturalHeight} drawing={drawing}
                        onSelect={select} onRect={(id,crop)=>changePanel(id,{crop})} onDrawn={()=>setDrawing(false)} disabled={busy}>
                        <img alt={ui('씬 {scene} 전체 원화',{scene:sceneNumber})} draggable={false} src={imageUrl} className="pointer-events-none absolute inset-0 h-full w-full"/>
                    </StdPanelStage>}
                    <div className="mt-2 flex flex-wrap items-center gap-2"><button type="button" className={button} aria-pressed={drawing} disabled={!sourceReady}
                        onClick={()=>setDrawing(!drawing)}>{ui(drawing?'다시 그리기 취소':'영역 다시 그리기')}</button>
                        <span className="text-xs text-slate-400">{ui(drawing?'원화 위를 드래그해 새 영역을 지정하세요.':'선택 영역이나 모서리를 끌어 조절하세요.')}</span></div>
                </section><section className="min-w-0"><Heading title={ui('합성 미리보기')} detail="16:9"/><div className="overflow-hidden rounded bg-white">{canvas}</div></section></>:
                step===2?<><section className="min-w-0"><Heading title={ui('화면 배치')} detail="16:9"/>
                    <StdPanelStage key="frame" locale={locale} kind="frame" ratio={16/9} panels={draft.panels} selectedId={selected.id} onSelect={select}
                        onRect={(id,frame)=>changePanel(id,{frame})} disabled={!sourceReady||busy}>{canvas}</StdPanelStage>
                    <p className="mt-2 text-xs text-slate-400">{ui('패널을 끌어 이동하고, 모서리로 크기를 조절하세요.')}</p>
                </section><section className="min-w-0"><Heading title={ui('위치와 크기')} detail={ui('화면 기준')}/>
                    <div className="rounded-lg border border-white/10 bg-[#101720] p-3"><h4 className="mb-2 text-sm font-semibold text-violet-200">{selectedName}</h4>
                        <label className="mb-2 block text-xs text-slate-300">{ui('패널 이름')}<input type="text" maxLength={64} className={input}
                            value={selectedName} onChange={e=>changePanel(selected.id,{name:e.target.value,nameMode:'custom'})}
                            onBlur={e=>{
                                if(selected.nameMode!=='custom')return
                                const name=e.target.value.trim()
                                if(name)changePanel(selected.id,{name})
                                else changePanel(selected.id,{name:selected.id==='main'?'기본 패널':'패널 '+(selected.id.match(/^panel-(\d+)$/)?.[1]??draft.panels.indexOf(selected)+1),nameMode:undefined})
                            }}/></label>
                        <div className="grid grid-cols-2 gap-2">
                            {coordinates.map(([key,label])=>{
                                const max=({x:1-selected.frame.w,y:1-selected.frame.h,w:1-selected.frame.x,h:1-selected.frame.y})[key]
                                return <Numeric key={selected.id+key} label={ui(label)+' (%)'} value={Math.round(selected.frame[key]*1000)/10} step={.1}
                                    max={max*100} min={key==='w'||key==='h'?6:0} update={v=>changePanel(selected.id,{frame:{...selected.frame,[key]:v/100}})}/>
                            })}
                        </div>
                        <label className="mt-2 block text-xs text-slate-300">{ui('프레임 맞춤')}<select aria-label={ui('프레임 맞춤')} value={selected.fit} className={input}
                            onChange={e=>changePanel(selected.id,{fit:e.target.value==='cover'?'cover':'contain'})}>
                            <option value="contain">{ui('잘라낸 영역 전체 보기')}</option><option value="cover">{ui('프레임 가득 채우기')}</option></select></label>
                    </div></section></>:
                <><section className="min-w-0"><Heading title={ui('씬 미리보기')} detail={outputAspect==='9:16'?ui('9:16 출력 · 중앙 배치'):'16:9'}/><div className="overflow-hidden rounded bg-white">{canvas}</div>
                    <div className="mt-2 flex flex-wrap items-center gap-2"><button type="button" className={button} disabled={!sourceReady||!seconds} onClick={()=>{
                        if(playAt!==null)setPlayAt(null);else{const start=time>=seconds?0:time;setTime(start);setPlayAt(start)}
                    }}>{playAt===null?<Play size={13}/>:<Pause size={13}/>} {ui(playAt===null?'재생':'일시정지')}</button>
                        <input aria-label={ui('패널 구성 재생 위치')} className="min-w-12 flex-1 accent-violet-300" type="range" min={0} max={seconds} step=".01" value={time}
                            onChange={e=>{setPlayAt(null);setTime(Number(e.target.value))}}/>
                        <span className="text-xs tabular-nums text-slate-400">{ui('{time} / {duration}초',{time:time.toFixed(2),duration:seconds.toFixed(2)})}</span></div>
                    <div className="mt-3 space-y-1.5" aria-label={ui('패널 및 자막 등장 시간')}>{timeline.map((item,i)=>
                        <div key={item.id} className="flex items-center gap-2 text-xs text-slate-300"><span className="w-24 truncate">{item.name}</span>
                            <span aria-label={ui('{seconds}초 등장',{seconds:item.start.toFixed(2)})} className="relative h-2 flex-1 overflow-hidden rounded-sm bg-white/10">
                                <span className={'absolute inset-y-0 right-0 rounded-sm '+(item.id==='caption-line'?'bg-amber-200/65':i===0?'bg-teal-300/65':'bg-violet-300/70')}
                                    style={{left:clamp(seconds?item.start/seconds*100:0,0,100)+'%'}}/></span></div>)}</div>
                </section><section className="min-w-0"><Heading title={ui('등장 시간')} detail={ui('씬 시작 기준')}/>
                    <div className="rounded-lg border border-white/10 bg-[#101720] p-3"><h4 className="mb-2 text-sm font-semibold text-violet-200">{selectedName}</h4>
                        <Numeric key={selected.id} label={ui('패널 등장 (초)')} value={selected.start} min={0} max={maxStart} step={.01} update={start=>changePanel(selected.id,{start})}/></div>
                    <div className="mt-3 rounded-lg border border-white/10 bg-[#101720] p-3"><h4 className="mb-2 text-sm font-semibold text-violet-200">{ui('포인트 자막')}</h4>
                        <label className="mb-2 block text-xs text-slate-300">{ui('문구')}<input type="text" maxLength={48} className={input} value={draft.caption}
                            onChange={e=>setDraft({...draft,caption:e.target.value})}/></label>
                        <Numeric label={ui('자막 등장 (초)')} value={draft.captionStart} min={0} max={maxStart} step={.01} update={captionStart=>setDraft(prev=>({...prev,captionStart}))}/></div>
                </section></>}
            </main>
            <section className="border-t border-white/10 bg-[#171e29] px-4 py-3 sm:px-5">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{ui('패널 {count}개',{count:draft.panels.length})}</h3>
                    <div className="flex gap-2"><button type="button" className={button} disabled={draft.panels.length>=6||!sourceReady} onClick={addPanel}><Plus size={14}/>{ui('패널 추가')}</button>
                        <button type="button" className={button} disabled={draft.panels.length<=1} onClick={removePanel}>{ui('선택 삭제')}</button></div></div>
                <div className="flex flex-wrap gap-2">{draft.panels.map(p=><button type="button" key={p.id} onClick={()=>pickTab(p.id)} aria-pressed={selected.id===p.id}
                    className={'flex items-center gap-2 rounded-md border p-1 pr-3 text-left text-xs '+(selected.id===p.id?'border-violet-300 bg-violet-300/10 text-violet-100':'border-white/15 bg-white/5')}>
                    <Thumb crop={p.crop} image={art}/><span>{panelDisplayName(p,ui)}<small className="block tabular-nums text-slate-400">{ui('{seconds}초 등장',{seconds:p.start.toFixed(2)})}</small></span></button>)}</div>
            </section>
        </fieldset>
        {(error||(!seconds&&sourceReady)||outOfRange&&seconds>0)&&<p role="alert" className="px-4 py-2 text-xs text-amber-200">{ui(error||(!seconds?'씬 길이를 확인할 수 없습니다.':'씬 끝보다 앞선 등장 시간을 지정해 주세요.'))}</p>}
        <footer className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#151b25] px-4 py-3 sm:px-5">
            {value||staleSource?<button type="button" disabled={busy} onClick={()=>void save(null)} className={button}>{ui('패널 해제 · 원화로 복원')}</button>:<span className="text-xs text-slate-400">{sceneLabel}</span>}
            <div className="ml-auto flex gap-2"><button type="button" disabled={busy} className={button} onClick={()=>step===1?onClose():changeStep(step-1)}>
                {step>1&&<ArrowLeft size={13}/>} {ui(step===1?'취소':'이전')}</button>
                {step===3?<button type="button" disabled={busy||!sourceReady||!seconds||outOfRange} className={primary} onClick={()=>void save(draft)}><Check size={14}/>{busy?ui('저장 중…'):ui('씬 {scene}에 적용',{scene:sceneNumber})}</button>:
                    <button type="button" disabled={busy||!sourceReady} className={primary} onClick={()=>changeStep(step+1)}>{ui('다음 · {step}',{step:ui(steps[step])})} <ArrowRight size={13}/></button>}
            </div></footer>
    </dialog>
}
