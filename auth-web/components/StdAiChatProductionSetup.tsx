'use client'

import {useEffect,useRef,useState} from 'react'
import {useChatUi} from './StdAiChatLocale'
import {StdAiChatProductionRuns} from './StdAiChatProductionRuns'
import {scriptDefaults,scriptFields,scriptOptionLabels} from '@/lib/stdAiChatProduction'
import {FULL_PRODUCTION_CONTRACT,productionStageLabels,validatedFullProductionSettings,type FullProductionSettings,type ProductionChannel,type ProductionPlan} from '@/lib/stdAiChatFullProduction'

export function StdAiChatProductionPlans({message,open,onClose,api}:{message:string;open:boolean;onClose:()=>void;api:(path:string,body?:any)=>Promise<any>}) {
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
    const saved=(plan:ProductionPlan)=>{setPlans(old=>[plan,...old.filter(row=>row.id!==plan.id)].slice(0,10));setCopy(null);onClose();setError('')}
    const start=async()=>{
        if(!startPlan||startFlight.current)return
        startFlight.current=true;setStarting(true);setError('')
        try{await api('/production-runs',{plan_id:startPlan.id,expected_hash:startPlan.settings_sha256,confirmed:true});setStartPlan(null);setRefresh(n=>n+1)}
        catch(e){setError(e instanceof Error?e.message:'전체 제작 요청을 확인해 주세요.')}
        finally{startFlight.current=false;setStarting(false)}
    }
    return <>
        {(open||copy)&&<StdAiChatProductionSetup message={copy?.message||message} initial={copy?.settings} api={api} onSaved={saved} onClose={()=>{setCopy(null);onClose()}}/>}
        {startPlan&&<div ref={startDialog} role="dialog" aria-modal="true" aria-labelledby="production-start-title" className="fixed inset-0 z-50 flex flex-col bg-slate-950 p-4" onKeyDown={event=>{
            if(event.key==='Escape'&&!starting){event.preventDefault();setStartPlan(null);setError('')}
            if(event.key==='Tab'){
                const nodes=Array.from(startDialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled)')||[]),first=nodes[0],last=nodes[nodes.length-1]
                if(event.shiftKey&&(document.activeElement===first||document.activeElement===startTitle.current)){event.preventDefault();last?.focus()}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus()}
            }
        }}>
            <header className="flex shrink-0 justify-between"><h2 ref={startTitle} tabIndex={-1} id="production-start-title" className="outline-none">{ui('전체 제작 시작 확인')}</h2><button type="button" disabled={starting} onClick={()=>{setStartPlan(null);setError('')}} aria-label={ui('설정 닫기')}>✕</button></header>
            <div className="mt-3 min-h-0 flex-1 overflow-auto"><p className="mb-3 whitespace-pre-wrap break-words text-xs">{startPlan.message}</p><ProductionPlanSummary settings={startPlan.settings}/><p className="mt-3 rounded border border-blue-300/20 p-2 text-xs text-blue-200">{ui('대본 생성·웹 등록·전체 씬 이미지를 자동으로 제작합니다. 음성·최종 렌더·업로드는 다음 연결 단계로 표시합니다.')}</p>{startPlan.settings.delivery.channel_id&&<p className="mt-2 text-xs">{ui('유튜브 채널')}: {channels.find(channel=>channel.id===startPlan.settings.delivery.channel_id)?.name||startPlan.settings.delivery.channel_id}</p>}</div>
            {error&&<p role="alert" className="mt-2 text-xs text-amber-200">{ui(error)}</p>}
            <button type="button" disabled={starting} onClick={()=>void start()} className="mt-3 shrink-0 rounded bg-blue-600 p-3 text-sm disabled:opacity-40">{ui(starting?'저장 중…':'이 설정으로 제작 시작')}</button>
        </div>}
        <StdAiChatProductionRuns api={api} refresh={refresh} plans={plans}/>
        {error&&<p role="alert" className="text-xs text-amber-200">{ui(error)} <button type="button" onClick={()=>setRefresh(n=>n+1)} className="underline">{ui('다시 불러오기')}</button></p>}
        {plans.length>0&&<details className="rounded-xl border border-blue-400/30 bg-slate-900 p-3 text-xs" data-production-plans>
            <summary>{ui('전체 제작 설정')} · {ui('설정 저장됨')}</summary>
            <div className="mt-3 max-h-[50dvh] space-y-4 overflow-y-auto">{plans.map(plan=><details key={plan.id} className="border-t border-white/15 pt-2" data-production-plan={plan.id}>
                <summary className="break-words">{String(plan.settings.script.title)}</summary>
                <p className="my-2 whitespace-pre-wrap break-words text-slate-300">{plan.message}</p>
                <ProductionPlanSummary settings={plan.settings}/>
                {plan.settings.delivery.channel_id&&<p className="mt-2">{ui('유튜브 채널')}: {channels.find(channel=>channel.id===plan.settings.delivery.channel_id)?.name||plan.settings.delivery.channel_id}</p>}
                <p className="mt-2 text-blue-200">{ui('설정이 저장되었습니다. 제작 시작을 눌러 실행할 수 있습니다.')}</p>
                <button type="button" onClick={()=>{setError('');setStartPlan(plan)}} className="mr-2 mt-2 rounded bg-blue-600 px-2 py-1">{ui('제작 시작')}</button>
                <button type="button" onClick={()=>setCopy(plan)} className="mt-2 rounded border border-blue-400/40 px-2 py-1">{ui('설정 복사·수정')}</button>
            </details>)}</div>
        </details>}
    </>
}

export function ProductionPlanSummary({settings}:{settings:FullProductionSettings}) {
    const {ui}=useChatUi()
    return <dl className="space-y-2 text-xs">
        {scriptFields.map(field=><div key={field.key}><dt className="text-slate-400">{ui(field.label)}</dt><dd className="whitespace-pre-wrap break-words">{settings.script[field.key]===''?'—':ui(scriptOptionLabels[String(settings.script[field.key])]||String(settings.script[field.key]))}</dd></div>)}
        <div><dt className="text-slate-400">{ui('음성 선택 방식')}</dt><dd>{ui(settings.voice.strategy==='audition_select'?'캐릭터별 실제 음성 비교 후 선택':'음성 후보 확인 후 제작')}</dd></div>
        <div><dt className="text-slate-400">{ui('음성 요청')}</dt><dd className="whitespace-pre-wrap break-words">{settings.voice.notes||'—'}</dd></div>
        <div><dt className="text-slate-400">{ui('허용할 제작 단계')}</dt><dd>{settings.allowed_stages.map(stage=>ui(productionStageLabels[stage])).join(' → ')}</dd></div>
        <div><dt className="text-slate-400">{ui('공개 범위')}</dt><dd>{ui(settings.delivery.target==='render'?'영상 저장까지':settings.delivery.visibility==='public'?'유튜브 공개 게시':'유튜브 비공개 업로드')}</dd></div>
    </dl>
}

export function StdAiChatProductionSetup({message,initial,api,onSaved,onClose}:{message:string;initial?:FullProductionSettings;api:(path:string,body?:any)=>Promise<any>;onSaved:(plan:ProductionPlan)=>void;onClose:()=>void}) {
    const {locale,ui}=useChatUi()
    const [script,setScript]=useState<Record<string,string|number>>(()=>({...scriptDefaults(),title:message.slice(0,200),...initial?.script}))
    const [voice,setVoice]=useState<FullProductionSettings['voice']>(()=>initial?.voice||{strategy:'audition_select',notes:''})
    const [delivery,setDelivery]=useState<FullProductionSettings['delivery']>(()=>initial?.delivery||{target:'render',channel_id:null,visibility:'private'})
    const [channels,setChannels]=useState<ProductionChannel[]>([]),[loading,setLoading]=useState(true),[loadError,setLoadError]=useState(''),[error,setError]=useState(''),[saving,setSaving]=useState(false),[review,setReview]=useState(false),[confirmed,setConfirmed]=useState(false),[publicConfirmed,setPublicConfirmed]=useState(false)
    const [retry,setRetry]=useState(0)
    const root=useRef<HTMLDivElement>(null),scroll=useRef<HTMLDivElement>(null),title=useRef<HTMLHeadingElement>(null),saveId=useRef(crypto.randomUUID()),flight=useRef(false)
    const settings:FullProductionSettings={script,voice,delivery,allowed_stages:['script','images','voice','postproduction','render',...(delivery.target==='youtube'?['youtube']:[])]}
    useEffect(()=>{let stopped=false;setLoading(true);setLoadError('');void api('/production-plans').then(data=>{if(!Array.isArray(data.channels))throw Error('Invalid channel response');if(!stopped)setChannels(data.channels)}).catch(()=>{if(!stopped)setLoadError('유튜브 채널 목록을 불러오지 못했습니다.')}).finally(()=>{if(!stopped)setLoading(false)});return()=>{stopped=true}},[api,retry])
    useEffect(()=>{const previous=document.activeElement as HTMLElement|null;return()=>previous?.focus()},[])
    useEffect(()=>{if(review){if(scroll.current)scroll.current.scrollTop=0;title.current?.focus()}},[review])
    const channel=channels.find(item=>item.id===delivery.channel_id)
    const save=async()=>{
        if(flight.current||!confirmed||delivery.visibility==='public'&&!publicConfirmed)return
        flight.current=true;setSaving(true);setError('')
        try {
            const result=await api('/production-plans',{id:saveId.current,contract:FULL_PRODUCTION_CONTRACT,message,locale,settings:validatedFullProductionSettings(settings),confirmed:true,public_confirmed:publicConfirmed})
            onSaved(result.plan)
        }catch(e){setError(e instanceof Error?e.message:'전체 제작 설정을 저장하지 못했습니다.')}
        finally{flight.current=false;setSaving(false)}
    }
    const edit=()=>{setReview(false);setConfirmed(false);setPublicConfirmed(false);setError('');saveId.current=crypto.randomUUID()}
    return <div ref={root} role="dialog" aria-modal="true" aria-labelledby="production-setup-title" className="fixed inset-0 z-50 flex flex-col bg-slate-950 p-4" onKeyDown={event=>{
        if(event.key==='Escape'&&!saving){event.preventDefault();onClose()}
        if(event.key==='Tab'){
            const nodes=Array.from(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')||[]),first=nodes[0],last=nodes[nodes.length-1]
            if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus()}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus()}
        }
    }}>
        <header className="flex shrink-0 items-center justify-between gap-3"><h2 ref={title} tabIndex={-1} id="production-setup-title" className="font-semibold outline-none">{ui(review?'전체 제작 설정 최종 확인':'전체 제작 설정')}</h2><button type="button" disabled={saving} onClick={onClose} aria-label={ui('설정 닫기')}>✕</button></header>
        <p className="mt-2 shrink-0 text-xs text-blue-200">{ui('새 프로젝트로 제작합니다. 현재 프로젝트의 편집은 보존합니다.')}</p>
        <form className="mt-3 flex min-h-0 flex-1 flex-col" onSubmit={event=>{event.preventDefault();if(review){void save();return}try{validatedFullProductionSettings(settings);if(delivery.target==='youtube'&&!channel)throw Error('현재 선택 가능한 유튜브 채널을 확인해 주세요.');setError('');setReview(true)}catch(e){setError(e instanceof Error?e.message:'전체 제작 설정을 확인해 주세요.')}}}>
            <div ref={scroll} className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
                <p className="whitespace-pre-wrap break-words rounded bg-slate-800 p-2 text-xs">{message}</p>
                {review?<>
                    <ProductionPlanSummary settings={settings}/>
                    {channel&&<p className="text-xs">{ui('유튜브 채널')}: {channel.name} {channel.handle}</p>}
                    <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={saving} onChange={e=>setConfirmed(e.target.checked)}/>{ui('위 설정과 허용할 제작 단계를 확인했습니다.')}</label>
                    {delivery.visibility==='public'&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={publicConfirmed} disabled={saving} onChange={e=>setPublicConfirmed(e.target.checked)}/>{ui('선택한 채널에 유튜브 공개 게시까지 허용합니다.')}</label>}
                </>:<>
                    <fieldset disabled={saving} className="space-y-3"><legend className="mb-2 text-sm font-semibold">{ui('대본·이미지 제작 설정')}</legend>
                        {scriptFields.map(field=><label key={field.key} className="block text-xs">{ui(field.label)}{'options' in field?<select value={script[field.key]} onChange={e=>setScript(old=>({...old,[field.key]:typeof field.value==='number'?Number(e.target.value):e.target.value}))} className="mt-1 block w-full rounded border border-white/20 bg-slate-900 p-2">{field.options.map(value=><option key={value} value={value}>{ui(scriptOptionLabels[String(value)]||value)}</option>)}</select>:<input autoFocus={field.key==='title'} type={typeof field.value==='number'?'number':'text'} min={'min' in field?field.min:undefined} max={'max' in field?field.max:undefined} maxLength={field.key==='notes'?4000:field.key==='youtube_url'?2048:200} value={script[field.key]} required={!['notes','youtube_url'].includes(field.key)} onChange={e=>setScript(old=>({...old,[field.key]:typeof field.value==='number'?Number(e.target.value):e.target.value}))} className="mt-1 block w-full rounded border border-white/20 bg-slate-900 p-2"/>}</label>)}
                    </fieldset>
                    <fieldset disabled={saving} className="space-y-3 border-t border-white/15 pt-3"><legend className="text-sm font-semibold">{ui('음성 제작')}</legend>
                        <label className="block text-xs">{ui('음성 선택 방식')}<select value={voice.strategy} onChange={e=>setVoice(old=>({...old,strategy:e.target.value as typeof voice.strategy}))} className="mt-1 block w-full rounded bg-slate-900 p-2"><option value="audition_select">{ui('캐릭터별 실제 음성 비교 후 선택')}</option><option value="confirm_cast">{ui('음성 후보 확인 후 제작')}</option></select></label>
                        <label className="block text-xs">{ui('음성 요청')}<textarea value={voice.notes} maxLength={2000} rows={2} onChange={e=>setVoice(old=>({...old,notes:e.target.value}))} placeholder={ui('선호하는 목소리·기존 성우·발음 요청(선택)')} className="mt-1 block w-full rounded bg-slate-900 p-2"/></label>
                    </fieldset>
                    <fieldset disabled={saving} className="space-y-3 border-t border-white/15 pt-3"><legend className="text-sm font-semibold">{ui('완료 범위')}</legend>
                        <label className="block text-xs">{ui('최종 결과')}<select value={delivery.target} onChange={e=>setDelivery({target:e.target.value as 'render'|'youtube',channel_id:null,visibility:'private'})} className="mt-1 block w-full rounded bg-slate-900 p-2"><option value="render">{ui('영상 저장까지')}</option><option value="youtube">{ui('유튜브 업로드까지')}</option></select></label>
                        {delivery.target==='youtube'&&<>
                            {loadError?<p role="alert" className="text-xs text-amber-200">{ui(loadError)} <button type="button" onClick={()=>setRetry(n=>n+1)} className="underline">{ui('다시 불러오기')}</button></p>:<label className="block text-xs">{ui('유튜브 채널')}<select required disabled={loading} value={delivery.channel_id||''} onChange={e=>setDelivery(old=>({...old,channel_id:e.target.value?Number(e.target.value):null}))} className="mt-1 block w-full rounded bg-slate-900 p-2"><option value="">{ui(loading?'불러오는 중…':channels.length?'채널 선택':'등록된 유튜브 채널 없음')}</option>{channels.map(item=><option key={item.id} value={item.id}>{item.name} {item.handle}</option>)}</select></label>}
                            <label className="block text-xs">{ui('공개 범위')}<select value={delivery.visibility} onChange={e=>setDelivery(old=>({...old,visibility:e.target.value as 'private'|'public'}))} className="mt-1 block w-full rounded bg-slate-900 p-2"><option value="private">{ui('유튜브 비공개 업로드')}</option><option value="public">{ui('유튜브 공개 게시')}</option></select></label>
                        </>}
                        <div className="text-xs"><p className="text-slate-400">{ui('허용할 제작 단계')}</p><p className="mt-1 leading-6">{settings.allowed_stages.map(stage=>ui(productionStageLabels[stage])).join(' → ')}</p></div>
                    </fieldset>
                </>}
                <p className="rounded border border-amber-300/20 p-2 text-xs text-amber-200">{ui('설정 저장 후 제작 시작을 눌러야 실행됩니다. 저장만으로 제작이나 업로드를 시작하지 않습니다.')}</p>
            </div>
            {error&&<p role="alert" className="shrink-0 py-2 text-xs text-amber-200">{ui(error)}</p>}
            <footer className="mt-3 flex shrink-0 gap-2">{review&&<button type="button" disabled={saving} onClick={edit} className="rounded border border-white/25 px-3 py-2 text-sm">{ui('설정 수정')}</button>}<button type="submit" disabled={saving||review&&(!confirmed||delivery.visibility==='public'&&!publicConfirmed)} className="min-w-0 flex-1 rounded bg-blue-600 p-3 text-sm disabled:opacity-40">{ui(saving?'저장 중…':review?'설정 확정·저장':'전체 설정 검토')}</button></footer>
        </form>
    </div>
}
