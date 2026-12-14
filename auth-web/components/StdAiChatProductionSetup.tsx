'use client'

import {isFlowAllScenes,flowModeSettings} from '@/lib/stdFlowAllScenes'

import {useEffect,useRef,useState} from 'react'
import {useChatUi} from './StdAiChatLocale'
import {StdAiChatProductionRuns} from './StdAiChatProductionRuns'
import {scriptDefaults,scriptFields,scriptOptionLabels} from '@/lib/stdAiChatProduction'
import {minuteGenres,minuteStorySettings,type MinuteGenre} from '@/lib/stdMinuteStory'
import {storyAnimationDefaults} from '@/lib/stdStoryAnimation'
import {FULL_PRODUCTION_CONTRACT,productionStageLabels,validatedFullProductionSettings,type FullProductionSettings,type ProductionChannel,type ProductionPlan} from '@/lib/stdAiChatFullProduction'

export function StdAiChatProductionPlans({message,open,onClose,api,story=false,onReveal,onDraftSaved}:{onDraftSaved?:(draft:string)=>void;onReveal?:()=>void;message:string;open:boolean;story?:boolean;onClose:()=>void;api:(path:string,body?:any)=>Promise<any>}) {
    const {ui}=useChatUi()
    const [plans,setPlans]=useState<ProductionPlan[]>([]),[channels,setChannels]=useState<ProductionChannel[]>([]),[error,setError]=useState(''),[copy,setCopy]=useState<ProductionPlan|null>(null),[refresh,setRefresh]=useState(0)
    const [startPlan,setStartPlan]=useState<ProductionPlan|null>(null),[starting,setStarting]=useState(false)
    const startFlight=useRef(false)
    const startDialog=useRef<HTMLDivElement>(null),startTitle=useRef<HTMLHeadingElement>(null)
    useEffect(()=>{if(!startPlan)return;const previous=document.activeElement as HTMLElement|null;startTitle.current?.focus();return()=>previous?.focus()},[startPlan])
    useEffect(()=>{
        let stopped=false
        const load=()=>void api('/production-plans').then(data=>{if(!Array.isArray(data.plans)||!Array.isArray(data.channels))throw Error('전체 제작 설정을 불러오지 못했습니다.');if(!stopped){setPlans(data.plans);setChannels(data.channels);setError('')}}).catch(e=>{if(!stopped)setError(e instanceof Error?e.message:'전체 제작 설정을 불러오지 못했습니다.')})
        load();window.addEventListener('focus',load)
        return()=>{stopped=true;window.removeEventListener('focus',load)}
    },[api,refresh])
    const planList=useRef<HTMLDetailsElement>(null)
    const [reveal,setReveal]=useState<string|null>(null)
    useEffect(()=>{
        if(!reveal||!planList.current)return
        const root=planList.current
        const card=Array.from(root.querySelectorAll<HTMLDetailsElement>('details[data-production-plan]'))
            .find(el=>el.dataset.productionPlan===reveal)
        if(!card)return
        const frame=requestAnimationFrame(()=>{
            root.open=true
            card.open=true
            const button=card.querySelector<HTMLButtonElement>('button[data-start-plan]')
            button?.focus({preventScroll:true})
            button?.scrollIntoView({block:'center',behavior:'instant'})
            setReveal(null)
        })
        return ()=>cancelAnimationFrame(frame)
    },[plans,reveal])
    const saved=(plan:ProductionPlan)=>{if(!copy)onDraftSaved?.(message);onReveal?.();setReveal(plan.id);setPlans(old=>[plan,...old.filter(row=>row.id!==plan.id)].slice(0,10));setCopy(null);onClose();setError('')}
    const start=async()=>{
        if(!startPlan||startFlight.current)return
        startFlight.current=true;setStarting(true);setError('')
        try{await api('/production-runs',{plan_id:startPlan.id,expected_hash:startPlan.settings_sha256,confirmed:true});setStartPlan(null);setRefresh(n=>n+1)}
        catch(e){setError(e instanceof Error?e.message:'전체 제작 요청을 확인해 주세요.')}
        finally{startFlight.current=false;setStarting(false)}
    }
    return <>
        {(open||copy)&&<StdAiChatProductionSetup message={copy?.message||message} initial={copy?.settings} story={story} api={api} onSaved={saved} onClose={()=>{setCopy(null);onClose()}}/>}
        {startPlan&&<div ref={startDialog} role="dialog" aria-modal="true" aria-labelledby="production-start-title" className="fixed inset-0 z-50 flex flex-col bg-slate-950 p-4" onKeyDown={event=>{
            if(event.key==='Escape'&&!starting){event.preventDefault();setStartPlan(null);setError('')}
            if(event.key==='Tab'){
                const nodes=Array.from(startDialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled)')||[]),first=nodes[0],last=nodes[nodes.length-1]
                if(event.shiftKey&&(document.activeElement===first||document.activeElement===startTitle.current)){event.preventDefault();last?.focus()}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus()}
            }
        }}>
            <header className="flex shrink-0 justify-between"><h2 ref={startTitle} tabIndex={-1} id="production-start-title" className="outline-none">{ui('전체 제작 시작 확인')}</h2><button type="button" disabled={starting} onClick={()=>{setStartPlan(null);setError('')}} aria-label={ui('설정 닫기')}>✕</button></header>
            <div className="mt-3 min-h-0 flex-1 overflow-auto"><p className="mb-3 whitespace-pre-wrap break-words text-xs">{startPlan.message}</p><ProductionPlanSummary settings={startPlan.settings}/><p className="mt-3 rounded border border-blue-300/20 p-2 text-xs text-blue-200">{ui(startPlan.settings.voice.strategy==='codex_supervised'?'설정에 따라 Codex가 원화와 실제 음성을 검토하며 최종 영상 저장까지 진행합니다. 유튜브 업로드는 별도입니다.':'대본·이미지·음성 제작부터 최종 렌더까지 진행합니다. 새 성우와 완성 음성은 이 채팅에서 확인하며, 유튜브 업로드는 실행하지 않습니다.')}</p></div>
            {error&&<p role="alert" className="mt-2 text-xs text-amber-200">{ui(error)}</p>}
            <button type="button" disabled={starting} onClick={()=>void start()} className="mt-3 shrink-0 rounded bg-blue-600 p-3 text-sm disabled:opacity-40">{ui(starting?'저장 중…':'이 설정으로 제작 시작')}</button>
        </div>}
        <StdAiChatProductionRuns api={api} refresh={refresh} plans={plans}/>
        {error&&<p role="alert" className="text-xs text-amber-200">{ui(error)} <button type="button" onClick={()=>setRefresh(n=>n+1)} className="underline">{ui('다시 불러오기')}</button></p>}
        {plans.length>0&&<details ref={planList} className="rounded-xl border border-blue-400/30 bg-slate-900 p-3 text-xs" data-production-plans>
            <summary>{ui('전체 제작 설정')} · {ui('설정 저장됨')}</summary>
            <div className="mt-3 max-h-[50dvh] space-y-4 overflow-y-auto">{plans.map(plan=><details key={plan.id} className="border-t border-white/15 pt-2" data-production-plan={plan.id}>
                <summary className="break-words">{String(plan.settings.script.title)}</summary>
                <p className="my-2 whitespace-pre-wrap break-words text-slate-300">{plan.message}</p>
                <ProductionPlanSummary settings={plan.settings}/>
                <p className="mt-2 text-blue-200">{ui('설정이 저장되었습니다. 제작 시작을 눌러 실행할 수 있습니다.')}</p>
                <button type="button" data-start-plan onClick={()=>{setError('');setStartPlan(plan)}} className="mr-2 mt-2 rounded bg-blue-600 px-2 py-1">{ui('제작 시작')}</button>
                <button type="button" onClick={()=>setCopy(plan)} className="mt-2 rounded border border-blue-400/40 px-2 py-1">{ui('설정 복사·수정')}</button>
            </details>)}</div>
        </details>}
    </>
}

export function ProductionPlanSummary({settings}:{settings:FullProductionSettings}) {
    const {ui}=useChatUi()
    return <dl className="space-y-2 text-xs">
        {scriptFields.map(field=><div key={field.key}><dt className="text-slate-400">{ui(field.label)}</dt><dd className="whitespace-pre-wrap break-words">{isFlowAllScenes(settings.script)&&field.key==='required_video_scene_count'?ui('전체 씬 자동 적용'):settings.script[field.key]===''?'—':ui(scriptOptionLabels[String(settings.script[field.key])]||String(settings.script[field.key]))}</dd></div>)}
        <div><dt className="text-slate-400">{ui('음성 선택 방식')}</dt><dd>{ui(settings.voice.strategy==='codex_supervised'?'Codex 감독 · 실제 음성 비교·선택·검토':settings.voice.strategy==='audition_select'?'캐릭터별 실제 음성 비교 후 선택':'음성 후보 확인 후 제작')}</dd></div>
        <div><dt className="text-slate-400">{ui('음성 요청')}</dt><dd className="whitespace-pre-wrap break-words">{settings.voice.notes||'—'}</dd></div>
        <div><dt className="text-slate-400">{ui('허용할 제작 단계')}</dt><dd>{settings.allowed_stages.filter(stage=>stage!=='youtube').map(stage=>ui(isFlowAllScenes(settings.script)&&stage==='postproduction'?'Flow 전체 씬 영상·자막·음향':productionStageLabels[stage])).join(' → ')}</dd></div>
        <div><dt className="text-slate-400">{ui('완료 범위')}</dt><dd>{ui('최종 영상 저장까지 · 업로드 제외')}</dd></div>
    </dl>
}

export function StdAiChatProductionSetup({message:original,initial,api,onSaved,onClose,story=false}:{message:string;initial?:FullProductionSettings;story?:boolean;api:(path:string,body?:any)=>Promise<any>;onSaved:(plan:ProductionPlan)=>void;onClose:()=>void}) {
    const {locale,ui}=useChatUi()
    const [request,setRequest]=useState<string|null>(null)
    const [offerMinute,setOfferMinute]=useState(!initial)
    const [script,setScript]=useState<Record<string,string|number>>(()=>({...story?storyAnimationDefaults(original).script:{...scriptDefaults(),title:original.slice(0,200)},...initial?.script}))
    // A short topic doubles as the request until the user edits it separately.
    // Never replace a longer brief with the 200-character title preview.
    const linked=(initial?.script.title??original.slice(0,200))===original
    const message=(request??(linked?String(script.title):original)).trim()
    const [voice,setVoice]=useState<FullProductionSettings['voice']>(()=>initial?.voice||(story?storyAnimationDefaults(message).voice:{strategy:'audition_select',notes:''}))
    const delivery:FullProductionSettings['delivery']={target:'render',channel_id:null,visibility:'private'}
    const [error,setError]=useState(''),[saving,setSaving]=useState(false),[review,setReview]=useState(false),[confirmed,setConfirmed]=useState(false)
    const root=useRef<HTMLDivElement>(null),scroll=useRef<HTMLDivElement>(null),title=useRef<HTMLHeadingElement>(null),saveId=useRef(crypto.randomUUID()),flight=useRef(false)
    const settings:FullProductionSettings={script,voice,delivery,allowed_stages:['script','images','voice','postproduction','render']}
    useEffect(()=>{const previous=document.activeElement as HTMLElement|null;return()=>previous?.focus()},[])
    useEffect(()=>{if(review){if(scroll.current)scroll.current.scrollTop=0;title.current?.focus()}},[review])
    const save=async()=>{
        if(flight.current||!confirmed)return
        flight.current=true;setSaving(true);setError('')
        try {
            const result=await api('/production-plans',{id:saveId.current,contract:FULL_PRODUCTION_CONTRACT,message,locale,settings:validatedFullProductionSettings(settings),confirmed:true,public_confirmed:false})
            onSaved(result.plan)
        }catch(e){setError(e instanceof Error?e.message:'전체 제작 설정을 저장하지 못했습니다.')}
        finally{flight.current=false;setSaving(false)}
    }
    const previewMinute=(genre:MinuteGenre)=>{
        try {
            const proposed=minuteStorySettings(message,genre)
            setScript(proposed.script)
            setVoice(proposed.voice)
            setOfferMinute(false)
            setError('')
            setConfirmed(false)
            setReview(true)
        } catch(e) {
            setError(e instanceof Error?e.message:ui('전체 제작 설정을 확인해 주세요.'))
        }
    }
    const edit=()=>{setReview(false);setConfirmed(false);setError('');saveId.current=crypto.randomUUID()}
    return <div ref={root} role="dialog" aria-modal="true" aria-labelledby="production-setup-title" className="fixed inset-0 z-50 flex flex-col bg-slate-950 p-4" onKeyDown={event=>{
        if(event.key==='Escape'&&!saving){event.preventDefault();onClose()}
        if(event.key==='Tab'){
            const nodes=Array.from(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')||[]),first=nodes[0],last=nodes[nodes.length-1]
            if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus()}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus()}
        }
    }}>
        <header className="flex shrink-0 items-center justify-between gap-3"><h2 ref={title} tabIndex={-1} id="production-setup-title" className="font-semibold outline-none">{ui(review?'전체 제작 설정 최종 확인':'전체 제작 설정')}</h2><button type="button" disabled={saving} onClick={onClose} aria-label={ui('설정 닫기')}>✕</button></header>
        <p className="mt-2 shrink-0 text-xs text-blue-200">{ui('새 프로젝트로 제작합니다. 현재 프로젝트의 편집은 보존합니다.')}</p>
        <form className="mt-3 flex min-h-0 flex-1 flex-col" onSubmit={event=>{event.preventDefault();if(review){void save();return}try{if(!message)throw Error(ui('제작 요청문을 입력해 주세요.'));validatedFullProductionSettings(settings);setError('');setReview(true)}catch(e){setError(e instanceof Error?e.message:'전체 제작 설정을 확인해 주세요.')}}}>
            <div ref={scroll} className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
                {review?<p className="whitespace-pre-wrap break-words rounded bg-slate-800 p-2 text-xs">{message}</p>:<div className="space-y-1 text-xs">
                    <label className="block">{ui('제작 요청문')}<textarea required maxLength={12000} rows={3} value={request??(linked?String(script.title):original)} onChange={e=>setRequest(e.target.value)} className="mt-1 block w-full rounded border border-white/20 bg-slate-900 p-2"/></label>
                    {request===null&&linked&&<p className="text-slate-300">{ui('제목을 바꾸면 요청문도 바뀝니다. 요청문을 직접 편집하면 따로 저장됩니다.')}</p>}
                    {message!==original&&<button type="button" onClick={()=>setRequest(original)} className="text-blue-200 underline">{ui('원래 요청문 복원')}</button>}
                </div>}
                {review?<>
                    <ProductionPlanSummary settings={settings}/>
                    <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={saving} onChange={e=>setConfirmed(e.target.checked)}/>{ui('위 설정과 허용할 제작 단계를 확인했습니다.')}</label>
                </>:<>
                    {offerMinute&&<section className="rounded-xl border border-sky-400/30 bg-sky-400/5 p-3" data-minute-story>
                        <h3 className="text-sm font-semibold text-sky-100">{ui('1분 2D 이야기')}</h3>
                        <p className="my-2 text-xs leading-5 text-slate-300">{ui('장르를 고르면 위 주제로 1분 제작 설정을 보여 줍니다. 검토 후 수정할 수 있습니다.')}</p>
                        <div className="flex flex-wrap gap-2">
                            {(Object.keys(minuteGenres) as MinuteGenre[]).map(key=><button key={key} type="button"
                                className="min-h-10 rounded-lg border border-sky-300/30 bg-slate-900 px-3 text-sm hover:bg-sky-900 focus-visible:outline-sky-300"
                                onClick={()=>previewMinute(key)}>{ui(minuteGenres[key].label)}</button>)}
                        </div>
                    </section>}
                    {script.script_style==='story_animation_2d'&&<p className="rounded-xl border border-lime-300/25 bg-lime-300/5 p-3 text-sm">주제 → 대본 → 인물·포즈 원화 → 성우 비교·선택 → 장면 연기·음향 → 최종 영상. 설정을 확인하고 시작하면 중간 선택은 Codex가 감독합니다.</p>}
                    {isFlowAllScenes(script)&&<p className="rounded border border-blue-400/30 p-2 text-xs">{ui('모든 씬을 Flow 영상클립으로 제작합니다. 확정 음성에 맞춘 5초·8초 클립을 순서대로 생성하고 검증 후 최종 조립합니다. 로그인된 Flow 작업 컴퓨터가 필요합니다.')}</p>}
                    <fieldset onChange={()=>setOfferMinute(false)} disabled={saving} className="space-y-3"><legend className="mb-2 text-sm font-semibold">{ui('대본·이미지 제작 설정')}</legend>
                        {scriptFields.map(field=><label key={field.key} className="block text-xs">{ui(field.label)}{'options' in field?<select disabled={isFlowAllScenes(script)&&['parallax_mode','image_layer_mode','character_state_count'].includes(field.key)} value={script[field.key]} onChange={e=>setScript(old=>flowModeSettings({...old,[field.key]:typeof field.value==='number'?Number(e.target.value):e.target.value}))} className="mt-1 block w-full rounded border border-white/20 bg-slate-900 p-2">{field.options.map(value=><option key={value} value={value}>{ui(scriptOptionLabels[String(value)]||value)}</option>)}</select>:<input disabled={isFlowAllScenes(script)&&['required_video_scene_count','image_layer_scene_start','image_layer_scene_end','character_state_scene_start','character_state_scene_end'].includes(field.key)} autoFocus={field.key==='title'} type={typeof field.value==='number'?'number':'text'} min={'min' in field?field.min:undefined} max={'max' in field?field.max:undefined} maxLength={field.key==='notes'?4000:field.key==='youtube_url'?2048:200} value={script[field.key]} required={!['notes','youtube_url'].includes(field.key)} onChange={e=>setScript(old=>flowModeSettings({...old,[field.key]:typeof field.value==='number'?Number(e.target.value):e.target.value}))} className="mt-1 block w-full rounded border border-white/20 bg-slate-900 p-2"/>}</label>)}
                    </fieldset>
                    <fieldset onChange={()=>setOfferMinute(false)} disabled={saving} className="space-y-3 border-t border-white/15 pt-3"><legend className="text-sm font-semibold">{ui('음성 제작')}</legend>
                        <label className="block text-xs">{ui('음성 선택 방식')}<select value={voice.strategy} onChange={e=>setVoice(old=>({...old,strategy:e.target.value as typeof voice.strategy}))} className="mt-1 block w-full rounded bg-slate-900 p-2"><option value="codex_supervised">{ui('Codex 감독 · 자동 비교·선택·검토')}</option><option value="audition_select">{ui('캐릭터별 실제 음성 비교 후 선택')}</option><option value="confirm_cast">{ui('음성 후보 확인 후 제작')}</option></select></label>
                        <label className="block text-xs">{ui('음성 요청')}<textarea value={voice.notes} maxLength={2000} rows={2} onChange={e=>setVoice(old=>({...old,notes:e.target.value}))} placeholder={ui('선호하는 목소리·기존 성우·발음 요청(선택)')} className="mt-1 block w-full rounded bg-slate-900 p-2"/></label>
                    </fieldset>
                    <section className="border-t border-white/15 pt-3 text-xs"><strong>{ui('완료 범위')}</strong><p className="mt-2">{ui('최종 영상 저장까지 · 업로드 제외')}</p><p className="mt-2 text-slate-300">{settings.allowed_stages.map(stage=>ui(isFlowAllScenes(settings.script)&&stage==='postproduction'?'Flow 전체 씬 영상·자막·음향':productionStageLabels[stage])).join(' → ')}</p></section>
                </>}
                <p className="rounded border border-amber-300/20 p-2 text-xs text-amber-200">{ui('설정 저장 후 제작 시작을 눌러야 실행됩니다. 저장만으로 제작이나 업로드를 시작하지 않습니다.')}</p>
            </div>
            {error&&<p role="alert" className="shrink-0 py-2 text-xs text-amber-200">{ui(error)}</p>}
            <footer className="mt-3 flex shrink-0 gap-2">{review&&<button type="button" disabled={saving} onClick={edit} className="rounded border border-white/25 px-3 py-2 text-sm">{ui('설정 수정')}</button>}<button type="submit" disabled={saving||review&&(!confirmed)} className="min-w-0 flex-1 rounded bg-blue-600 p-3 text-sm disabled:opacity-40">{ui(saving?'저장 중…':review?'설정 확정·저장':'전체 설정 검토')}</button></footer>
        </form>
    </div>
}
