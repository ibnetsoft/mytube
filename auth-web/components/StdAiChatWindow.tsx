'use client'

import {isFlowAllScenes,flowModeSettings} from '@/lib/stdFlowAllScenes'

import {useCallback,useEffect,useRef,useState} from 'react'
import {StdAiChatDelivery} from '@/components/StdAiChatDelivery'
import {StdSceneDirectorProgress} from '@/components/StdSceneDirectorProgress'
import {StdAiChatProductionPlans} from '@/components/StdAiChatProductionSetup'
import {chatDisplayText} from '@/lib/stdAiChatDisplay'
import {ChatLocaleContext,useChatUi} from '@/components/StdAiChatLocale'
import {CHAT_LOCALE_KEY,chatLocale,chatUiText} from '@/lib/stdAiChatLocale'
import type {SupportedLocale} from '@/lib/i18n'
import styles from './StdAiChatWindow.module.css'
import {supabase} from '@/lib/supabaseClient'
import {startChatRealtime} from '@/lib/stdAiChatRealtime'
import {connectChatRealtime} from '@/lib/stdAiChatRealtimeBrowser'
import {executionConnection} from '@/lib/stdExecutionServer'
import {fetchStdAssetFile} from '@/lib/stdAssetFileFetch'
import {chatCursorHeader,mergeChatSnapshot,trackedChatRequests} from '@/lib/stdAiChatSnapshot'
import {scriptDefaults,scriptFields,scriptOptionLabels,validatedScriptSettings} from '@/lib/stdAiChatProduction'
import type {AiChatContext} from '@/lib/stdAiChatContext'
import {parseSceneCommand, sceneCommandStateLabel, type SceneCommand, type SceneCommandResult} from '@/lib/stdAiChatSceneCommands'

type Task=any
let impersonation=''
const labels:Record<string,string>={queued:'통합워커 수신 대기',checking:'저장 지시 확인 중',working:'작업 중',reviewing:'결과 확인 중',awaiting_result:'응답 도착 · 결과 확인 대기',completed:'완료',failed:'실행 실패',interrupted:'실행 중단',result_failed:'결과 확인 필요',cancelling:'취소 중',cancelled:'취소됨',cancel_pending:'취소 확인 필요'}
const active=['queued','checking','working','reviewing','awaiting_result','cancelling','cancel_pending']
function RunningDots(){return <span className={styles.runningDots} aria-hidden="true" data-running-indicator><span>.</span><span>.</span><span>.</span><span>.</span></span>}
async function api(path='',body?:any,raw=false,signal?:AbortSignal,extraHeaders?:Record<string,string>){
    const scope=impersonation
    const storedToken=localStorage.getItem('std_session_token')||''
    const token=storedToken||(await supabase.auth.getSession()).data.session?.access_token||''
    if(!token)throw Object.assign(Error('로그인 후 AI채팅을 이용해 주세요.'),{status:401})
    const response=await fetch('/api/std/ai-chat'+path,{headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...(scope?{'x-impersonate-email':scope}:{}),...extraHeaders},cache:'no-store',
        ...(body?{method:'POST',body:JSON.stringify(body)}:{}),signal:signal||AbortSignal.timeout(30000)})
    const data=raw&&response.ok?null:await response.json()
    if(scope!==impersonation||storedToken!==(localStorage.getItem('std_session_token')||''))throw Error('사용자 선택이 바뀌었습니다. 현재 대화를 다시 확인해 주세요.')
    if(!storedToken&&(await supabase.auth.getSession()).data.session?.access_token!==token)throw Error('로그인 계정이 바뀌었습니다. 현재 대화를 다시 확인해 주세요.')
    if(!response.ok)throw Object.assign(Error(data.error||'채팅 저장소에 연결하지 못했습니다.'),{status:response.status})
    return raw?response:data
}
function VerifiedVideo({id,version,label}:{id:string;version:'before'|'after';label:string}){
    const {ui}=useChatUi()
    const [url,setUrl]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(false)
    const object=useRef('')
    const controller=useRef<AbortController|null>(null),mounted=useRef(true)
    useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;controller.current?.abort();if(object.current)URL.revokeObjectURL(object.current)}},[])
    const load=async()=>{
        setLoading(true);setError('')
        try{
            const media=await api('/requests/'+id+'/media?version='+version)
            controller.current?.abort();controller.current=new AbortController()
            const mediaUrl=new URL(media.url,location.origin)
            const response=await fetchStdAssetFile(mediaUrl.toString(),{signal:AbortSignal.any([controller.current.signal,AbortSignal.timeout(120000)]),
                ...(mediaUrl.origin===location.origin?{headers:{Authorization:'Bearer '+(localStorage.getItem('std_session_token')||''),...(impersonation?{'x-impersonate-email':impersonation}:{})}}:{})})
            if(!response.ok)throw Error('영상을 불러오지 못했습니다.')
            const blob=await response.blob(),bytes=await blob.arrayBuffer()
            const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(n=>n.toString(16).padStart(2,'0')).join('')
            if(digest!==media.sha256)throw Error('영상 파일의 SHA가 등록 기록과 다릅니다.')
            if(!mounted.current)return
            if(object.current)URL.revokeObjectURL(object.current)
            object.current=URL.createObjectURL(blob);setUrl(object.current)
        }catch(e){setError(e instanceof Error?e.message:'영상 확인 실패')}finally{setLoading(false)}
    }
    return <div className="my-2"><strong className="text-xs text-blue-200">{label}</strong>{url?<video aria-label={label} data-version={version} src={url} controls preload="metadata" muted={version==='before'} className="mt-1 w-full rounded bg-black" onError={()=>setError('영상을 재생하지 못했습니다.')}/>:<button type="button" disabled={loading} onClick={()=>void load()} className="mt-1 block w-full rounded border border-white/20 p-3 text-xs">{loading?ui("영상 검증 중…"):label+ui(" 불러오기")}</button>}{error&&<p role="alert" className="text-xs text-amber-200">{ui(error)} <button onClick={()=>void load()}>{ui("다시 불러오기")}</button></p>}</div>
}
function GeneratedImage({task}:{task:Task}){
    const {ui}=useChatUi()
    const [url,setUrl]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(false)
    const host=useRef<HTMLDivElement>(null)
    useEffect(()=>{let stopped=false,started=false,object='';const controller=new AbortController();setUrl('');setError('');setLoading(false)
      const load=()=>{if(started||stopped)return;started=true;setLoading(true);void(async()=>{try{
        const response=await api('/requests/'+task.id+'/image',undefined,true,controller.signal),blob=await response.blob()
        const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))).map(n=>n.toString(16).padStart(2,'0')).join('')
        if(sha!==task.result.sha256)throw Error('이미지 검증값이 다릅니다.')
        if(!stopped){object=URL.createObjectURL(blob);setUrl(object)}
    }catch(e){if(!stopped)setError(e instanceof Error?e.message:'이미지 확인 실패')}finally{if(!stopped)setLoading(false)}})()}
      const observer=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){observer?.disconnect();load()}},{rootMargin:'200px'})
      if(observer&&host.current)observer.observe(host.current);else load()
      return()=>{stopped=true;observer?.disconnect();controller.abort();if(object)URL.revokeObjectURL(object)}
    },[task.id,task.attempt,task.result.sha256])
    return <div ref={host} className="mt-3 min-h-40">{url?<><img src={url} alt={ui("AI채팅 생성 이미지")} className="w-full rounded"/><a href={url} download={'ai-chat-'+task.id+'.png'} className="mt-2 inline-block text-xs text-blue-200 underline">{ui("이미지 다운로드")}</a></>:<p className="text-xs text-slate-400">{ui(error||(loading?"생성 이미지 검증 중…":"AI채팅 생성 이미지"))}</p>}<p className="mt-1 text-xs text-slate-400">{ui("새 이미지 후보 · 기존 선택 원화는 보존됩니다.")}</p></div>
}
function ScriptSettings({message,onStart,onClose,pending,requestError}:{message:string;onStart:(settings:any)=>void;onClose:()=>void;pending:boolean;requestError:string}){
    const {ui}=useChatUi()
    const [settings,setSettings]=useState<Record<string,string|number>>(()=>({...scriptDefaults(),title:message.slice(0,200)})),[error,setError]=useState('')
    return <div role="dialog" aria-modal="true" aria-labelledby="script-settings-title" className="fixed inset-0 z-50 flex flex-col bg-slate-950 p-4">
        <header className="flex shrink-0 justify-between"><h2 id="script-settings-title">{ui("대본 제작 설정 확인")}</h2><button type="button" onClick={onClose} disabled={pending} aria-label={ui("설정 닫기")}>✕</button></header>
        <form className="mt-3 flex min-h-0 flex-1 flex-col" onSubmit={e=>{e.preventDefault();try{onStart(validatedScriptSettings(settings))}catch(err){setError(err instanceof Error?err.message:'설정을 확인해 주세요.')}}}>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1"><p className="text-xs text-slate-400">{ui("아래 설정과 채팅 요청으로 대본 초안을 생성합니다. 이미지·음성·영상 제작은 각각 별도 요청으로 진행합니다.")}</p><p className="whitespace-pre-wrap rounded bg-slate-800 p-2 text-xs">{chatDisplayText(message)}</p>
        {scriptFields.map(f=><label key={f.key} className="block text-xs">{ui(f.label)}{'options' in f?<select disabled={pending||isFlowAllScenes(settings)&&['parallax_mode','image_layer_mode','character_state_count'].includes(f.key)} value={settings[f.key]} onChange={e=>setSettings(old=>flowModeSettings({...old,[f.key]:typeof f.value==='number'?Number(e.target.value):e.target.value}))} className="mt-1 block w-full rounded border border-white/20 bg-slate-900 p-2">{f.options.map(v=><option key={v} value={v}>{ui(scriptOptionLabels[String(v)]||v)}</option>)}</select>:<input disabled={pending||isFlowAllScenes(settings)&&['required_video_scene_count','image_layer_scene_start','image_layer_scene_end','character_state_scene_start','character_state_scene_end'].includes(f.key)} autoFocus={f.key==='title'} type={typeof f.value==='number'?'number':'text'} min={'min' in f?f.min:undefined} max={'max' in f?f.max:undefined} value={settings[f.key]} required={!['notes','youtube_url'].includes(f.key)} onChange={e=>setSettings(old=>flowModeSettings({...old,[f.key]:typeof f.value==='number'?Number(e.target.value):e.target.value}))} className="mt-1 block w-full rounded border border-white/20 bg-slate-900 p-2"/>}</label>)}</div>
        {(error||requestError)&&<p role="alert" className="py-2 text-xs text-amber-200">{ui(error||requestError)}</p>}<button disabled={pending} className="mt-3 rounded bg-blue-600 p-3 text-sm">{ui("이 설정으로 대본 생성 시작")}</button>
        </form>
    </div>
}
function TaskCard({task,actions,onChange,onSelected}:{task:Task;actions:Task[];onChange:(data:any)=>void;onSelected:(task:Task)=>void}){
    const {locale,ui}=useChatUi()
    const [pending,setPending]=useState(false),[error,setError]=useState(''),[compare,setCompare]=useState(false),[comparison,setComparison]=useState<any>(null),[intent,setIntent]=useState<'before'|'after'|null>(null)
    const section=useRef<HTMLElement>(null),operation=useRef<{key:string;id:string}|null>(null)
    const latest=actions.find(a=>a.parent_request_id===task.id),actionBusy=latest&&active.includes(latest.state)
    const reload=useCallback(async()=>{setComparison(null);setIntent(null);try{setComparison(await api('/requests/'+task.id+'/comparison'))}catch(e){setError(e instanceof Error?e.message:'비교 정보를 확인하지 못했습니다.')}},[task.id])
    useEffect(()=>{if(compare&&latest?.state==='completed'){void reload();onSelected(task)}},[compare,latest?.id,latest?.state,reload,onSelected,task.id])
    const act=async(action:string)=>{setPending(true);setError('');try{onChange(await api('/requests/'+task.id+'/'+action,{expected_attempt:task.attempt}))}catch(e){setError(e instanceof Error?e.message:'요청 실패')}finally{setPending(false)}}
    const select=async()=>{
        if(!intent||!comparison)return
        const key=JSON.stringify([intent,comparison.revision,task.attempt]);if(operation.current?.key!==key)operation.current={key,id:crypto.randomUUID()}
        setPending(true);setError('')
        try{onChange(await api('/requests/'+task.id+'/select-version',{request_id:operation.current.id,expected_attempt:task.attempt,version:intent,expected_revision:comparison.revision}));setIntent(null)}
        catch(e){setComparison(null);setError(e instanceof Error?e.message:'버전 선택 실패')}finally{setPending(false)}
    }
    const playBoth=async()=>{
        const videos=Array.from(section.current?.querySelectorAll('video')||[]),after=videos.find(v=>v.dataset.version==='after'),before=videos.find(v=>v.dataset.version==='before')
        if(!after||!before){setError('수정 전·후 영상을 먼저 불러와 주세요.');return}
        try{before.currentTime=Math.min(after.currentTime,before.duration);before.muted=true;await Promise.all([before.play(),after.play()])}catch{setError('각 영상의 재생 버튼으로 준비한 뒤 다시 시도해 주세요.')}
    }
    return <article className="rounded-xl border border-white/15 bg-slate-800/60 p-3" data-task-id={task.id}>
        <strong className="text-sm">{chatDisplayText(task.context?.project_title||ui("AI채팅"))}{task.context?.scene_number?ui(" · 씬 ")+task.context.scene_number:''}</strong>
        <span className="ml-2 text-xs text-blue-200">{ui(labels[task.state]||task.state)} · {task.attempt}{ui("회차")}</span><p className="my-2 text-xs text-slate-300">{ui(task.detail)}{task.state==='working'&&<RunningDots/>}</p>
        <div className="flex flex-wrap gap-2 text-xs">
            {active.includes(task.state)&&<button disabled={pending||task.state==='cancelling'} onClick={()=>void act('cancel')} className="rounded border border-amber-400/40 px-2 py-1">{task.state==='cancelling'?ui("취소 중…"):ui("작업 취소")}</button>}
            {['failed','interrupted','result_failed'].includes(task.state)&&<button disabled={pending} onClick={()=>void act('retry')} className="rounded border border-white/25 px-2 py-1">{ui("같은 요청 다시 시도")}</button>}
            {task.context?.scene_number&&<a href={'/std?'+new URLSearchParams({tab:'subtitle_vrew',projectId:task.context.project_id,scene:String(task.context.scene_number)})} target="_blank" rel="noopener noreferrer" className="text-blue-300 underline">{ui("씬 편집기 열기")}</a>}
            {task.state==='completed'&&task.mode==='scene_edit'&&<button onClick={()=>{setCompare(!compare);if(!compare)void reload()}} className="rounded border border-blue-400/40 px-2 py-1">{compare?ui("비교 닫기"):ui("수정 전후 비교")}</button>}
        </div>
        <StdSceneDirectorProgress value={task.scene_director}/>
        {task.state==='completed'&&task.mode==='scene_edit'&&!compare&&<VerifiedVideo id={task.id} version="after" label={ui("씬 ")+task.context.scene_number+ui(" 완료 영상")}/>}
        {compare&&<section ref={section} aria-label={ui("수정 전후 영상 비교")} className="mt-3 border-t border-white/15 pt-2" onTimeUpdate={event=>{
            const after=event.target as HTMLVideoElement,before=section.current?.querySelector<HTMLVideoElement>('video[data-version="before"]')
            if(after.dataset?.version==='after'&&before&&!before.paused&&!after.paused&&Math.abs(before.currentTime-after.currentTime)>.2)before.currentTime=Math.min(after.currentTime,before.duration)
        }} onPause={event=>{const v=event.target as HTMLVideoElement;if(v.dataset?.version==='after'){
            const before=section.current?.querySelector<HTMLVideoElement>('video[data-version="before"]')
            if(before){if(v.ended&&Number.isFinite(before.duration))before.currentTime=before.duration;before.pause()}
        }}} onEnded={event=>{const v=event.target as HTMLVideoElement;if(v.dataset?.version==='after'){
            const before=section.current?.querySelector<HTMLVideoElement>('video[data-version="before"]')
            if(before&&Number.isFinite(before.duration)){before.currentTime=before.duration;before.pause()}
        }}}>
            <VerifiedVideo id={task.id} version="before" label={ui("씬 ")+task.context.scene_number+ui(" 수정 전 영상")}/><VerifiedVideo id={task.id} version="after" label={ui("씬 ")+task.context.scene_number+ui(" 수정 후 영상")}/>
            <div className="flex flex-wrap gap-2 text-xs">
                <button onClick={()=>void playBoth()} className="rounded border border-white/20 p-2">{ui("같은 구간 재생")}</button>
                <button disabled={pending||actionBusy||!comparison?.can_restore} onClick={()=>setIntent('before')} className="rounded border border-white/20 p-2">{ui("이전 영상으로 되돌리기")}</button>
                <button disabled={pending||actionBusy||!comparison?.can_reapply} onClick={()=>setIntent('after')} className="rounded border border-white/20 p-2">{ui("수정본 다시 적용")}</button>
                <button onClick={()=>void reload()} className="rounded border border-white/20 p-2">{ui("선택 상태 새로고침")}</button>
            </div>
            <p role="status" className="mt-2 text-xs text-blue-200">{actionBusy?ui("통합워커에서 영상 선택 처리 중 · ")+ui(labels[latest.state]||latest.state):comparison?comparison.selected==='before'?ui("현재 씬: 이전 영상 선택됨"):comparison.selected==='after'?ui("현재 씬: 수정 후 영상 선택됨"):ui("다른 작업의 영상이 선택되어 있습니다."):ui("현재 선택 확인 중")}</p>
            {actionBusy&&<button disabled={latest.state==='cancelling'} className="mt-2 text-xs text-amber-200" onClick={async()=>{try{onChange(await api('/requests/'+latest.id+'/cancel',{expected_attempt:latest.attempt}))}catch(e){setError(String(e))}}}>{ui("버전 선택 작업 취소")}</button>}
            {latest&&['failed','interrupted'].includes(latest.state)&&<p className="text-xs text-amber-200">{ui(latest.detail)} <button onClick={async()=>{try{onChange(await api('/requests/'+latest.id+'/retry',{expected_attempt:latest.attempt}))}catch(e){setError(String(e))}}}>{ui("버전 선택 다시 시도")}</button></p>}
            <p className="mt-2 text-xs text-slate-400">{ui("영상 선택만 변경하며 대본·음성·연출 편집과 두 영상은 보존합니다. 비교 중 소리는 수정 후 영상에서 재생됩니다.")}</p>
            {intent&&<div className="mt-2 rounded border border-blue-300/40 p-2 text-xs"><p>{intent==='before'?ui("이전 영상으로 되돌릴까요?"):ui("수정본을 다시 적용할까요?")}</p><button disabled={pending} onClick={()=>void select()} className="mr-3 mt-2 rounded bg-blue-600 px-3 py-1">{ui("적용")}</button><button onClick={()=>setIntent(null)}>{ui("취소")}</button></div>}
        </section>}
        {(task.reply||task.timeline?.length>0||task.result?.review_notes)&&<details className="mt-3 text-xs"><summary>{ui("진행 기록과 작업 응답")}</summary><ol className="my-2 space-y-1 text-slate-400">{task.timeline?.map((e:any,i:number)=><li key={i}>{new Date(e.at*1000).toLocaleTimeString(locale==='th'?'th-TH':locale==='vi'?'vi-VN':locale==='en'?'en-US':'ko-KR')} · {ui(e.detail)}</li>)}</ol>{task.reply&&<p className="whitespace-pre-wrap break-words">{ui(task.reply)}</p>}{task.result?.review_notes&&<div className="mt-3 border-t border-white/15 pt-2"><strong>{ui("출력 검토 메모")}</strong><p className="mt-1 whitespace-pre-wrap break-words text-slate-300">{chatDisplayText(task.result.review_notes)}</p></div>}</details>}
        {task.state==='completed'&&task.mode==='image_generate'&&task.result?.artifact_id&&<GeneratedImage task={task}/>}
        {task.state==='completed'&&task.result?.script&&<details className="mt-3 text-xs"><summary>{ui("생성된 대본 전체 보기")}</summary><pre className="mt-2 whitespace-pre-wrap break-words font-sans">{chatDisplayText(task.result.script)}</pre></details>}
        <StdAiChatDelivery task={task} api={api} onChange={onChange} onRegistered={delivery=>onSelected({...task,context:{project_id:delivery.project_id,scene_number:delivery.scene_number||1},project_registered:true})}/>
        {error&&<p role="alert" className="mt-2 text-xs text-amber-200">{ui(error)}</p>}
    </article>
}

export function StdAiChatWindow(){
    const [productionStory,setProductionStory]=useState(false)
    const [productionOpen,setProductionOpen]=useState(false),[sessionVersion,setSessionVersion]=useState(0)
    const [locale,setLocale]=useState<SupportedLocale>('ko')
    const ui=(key:unknown)=>chatUiText(locale,key)
    useEffect(()=>{setLocale(chatLocale(localStorage.getItem(CHAT_LOCALE_KEY)))},[])
    useEffect(()=>{document.title=chatUiText(locale,'AI채팅 · AIR STUDIO');document.documentElement.lang=locale},[locale])
    const [data,setData]=useState<any>({messages:[],tasks:{},actions:[],state:'idle'}),[context,setContext]=useState<AiChatContext|null>(null),[text,setText]=useState(''),[error,setError]=useState(''),[sending,setSending]=useState(false),[connected,setConnected]=useState(false),[scope,setScope]=useState('')
    const source=useRef<Window|null>(null),bridge=useRef(''),pending=useRef(new Map<string,{resolve:(v:any)=>void;reject:(e:Error)=>void;timer:ReturnType<typeof setTimeout>}>()),operation=useRef<any>(null),mutation=useRef(0),list=useRef<HTMLElement>(null),conversation=useRef<HTMLElement>(null),contextAt=useRef(0)
    const knownTasks=useRef<string[]>([])
    const pollSnapshot=useRef<any>(null)
    const follow=useRef(true),scrollIntentUntil=useRef(0)
    const noteScrollIntent=()=>{scrollIntentUntil.current=performance.now()+1000}
    const [commandResult,setCommandResult]=useState<{target:string;result:SceneCommandResult}|null>(null),[commandBusy,setCommandBusy]=useState(false)
    const commandFlight=useRef(false),commandOperation=useRef<{key:string;id:string}|null>(null),commandTarget=useRef(''),commandMedia=useRef('')
    const clearCommandMedia=()=>{if(commandMedia.current.startsWith('blob:'))URL.revokeObjectURL(commandMedia.current);commandMedia.current=''}
    useEffect(()=>()=>clearCommandMedia(),[])
    useEffect(()=>{if(follow.current&&list.current)list.current.scrollTop=list.current.scrollHeight},[data.messages,data.tasks,data.actions])
    useEffect(()=>{
        if(!conversation.current)return
        const observer=new ResizeObserver(()=>{if(follow.current&&list.current)list.current.scrollTop=list.current.scrollHeight})
        observer.observe(conversation.current)
        if(list.current)observer.observe(list.current)
        return()=>observer.disconnect()
    },[])
    const merge=useCallback((next:any,older=false)=>{
        const merged=mergeChatSnapshot(pollSnapshot.current||{messages:[],tasks:{},actions:[],state:'idle'},next,older)
        pollSnapshot.current=merged;knownTasks.current=trackedChatRequests(merged);setData(merged)
    },[])
    const selected=useCallback((task:Task)=>{if(source.current&&!source.current.closed)source.current.postMessage({type:task.project_registered?'air:chat:project-registered':'air:chat:media-selected',bridge:bridge.current,project_id:task.context?.project_id,scene_number:task.context?.scene_number},location.origin)},[])
    useEffect(()=>{
        bridge.current=new URLSearchParams(location.hash.slice(1)).get('bridge')||''
        setText(localStorage.getItem('std-ai-chat-draft')||'')
        const receive=(event:MessageEvent)=>{
            if(event.origin!==location.origin||event.data?.bridge!==bridge.current||!bridge.current||!event.source||source.current&&event.source!==source.current)return
            if(event.data.type==='air:chat:context'){
                const nextLocale=chatLocale(event.data.locale);setLocale(nextLocale);localStorage.setItem(CHAT_LOCALE_KEY,nextLocale)
                const nextScope=typeof event.data.impersonate_email==='string'?event.data.impersonate_email:''
                const target=JSON.stringify([event.data.context?.project_id,event.data.context?.scene_number,nextScope,localStorage.getItem('std_session_token')])
                if(commandTarget.current!==target){commandTarget.current=target;clearCommandMedia();setCommandResult(null);commandOperation.current=null;for(const [id,request] of pending.current)if(id.startsWith('scene-cmd-')){clearTimeout(request.timer);pending.current.delete(id);request.reject(Error('선택한 사용자·프로젝트·씬이 변경되었습니다. 기존 작업 상태는 해당 씬에서 확인해 주세요.'))}}
                if(nextScope!==impersonation){impersonation=nextScope;setScope(nextScope);setProductionOpen(false);mutation.current++;pollSnapshot.current=null;knownTasks.current=[];setData({messages:[],tasks:{},actions:[],state:'idle'});operation.current=null}
                source.current=event.source as Window;setContext(event.data.context);contextAt.current=Date.now();setConnected(true)
            }
            if(event.data.type==='air:chat:prepared'){const request=pending.current.get(event.data.id);if(!request)return;clearTimeout(request.timer);pending.current.delete(event.data.id);if(event.data.error)request.reject(Error(event.data.error));else request.resolve(event.data.prepared)}
            if(event.data.type==='air:chat:scene-command-result'){const request=pending.current.get(event.data.id);if(!request){if(event.data.result?.videoUrl?.startsWith('blob:'))URL.revokeObjectURL(event.data.result.videoUrl);return}clearTimeout(request.timer);pending.current.delete(event.data.id);if(event.data.error)request.reject(Error(event.data.error));else request.resolve(event.data.result)}
        }
        window.addEventListener('message',receive)
        const sessionChanged=(event:StorageEvent)=>{if(event.key===CHAT_LOCALE_KEY)setLocale(chatLocale(event.newValue));if(event.key==='std_session_token'){setSessionVersion(n=>n+1);setProductionOpen(false);mutation.current++;commandTarget.current='';clearCommandMedia();setCommandResult(null);pollSnapshot.current=null;knownTasks.current=[];setData({messages:[],tasks:{},actions:[],state:'idle'});setConnected(false);setText('');setError('로그인 계정이 바뀌어 대화를 다시 불러옵니다.');operation.current=null}}
        window.addEventListener('storage',sessionChanged)
        const timer=setInterval(()=>{if(source.current?.closed||Date.now()-contextAt.current>15000)setConnected(false)},3000)
        return()=>{window.removeEventListener('message',receive);window.removeEventListener('storage',sessionChanged);clearInterval(timer);for(const request of pending.current.values()){clearTimeout(request.timer);request.reject(Error('채팅 창 연결이 종료됐습니다.'))}pending.current.clear()}
    },[])
    useEffect(()=>{
        let stopped=false
        let workerTimer:ReturnType<typeof setTimeout>|undefined
        const updateWorkers=(hint?:any)=>{
            clearTimeout(workerTimer)
            const snapshot=pollSnapshot.current
            if(!snapshot||stopped)return
            const workers=new Map<string,any>((snapshot.worker_connections||[]).map((w:any)=>[w.id,w]))
            if(hint&&typeof hint.id==='string'&&typeof hint.heartbeat_at==='string'&&Number.isFinite(Date.parse(hint.heartbeat_at)))workers.set(hint.id,{id:hint.id,status:hint.status,heartbeat_at:hint.heartbeat_at})
            const alive=[...workers.values()].filter(w=>w.status!=='stopped'&&Date.parse(w.heartbeat_at)>Date.now()-90000)
            const next={...snapshot,worker_connections:[...workers.values()],...executionConnection([...workers.keys()],alive),server_paired:snapshot.server_paired}
            pollSnapshot.current=next;setData(next)
            if(alive.length)workerTimer=setTimeout(()=>updateWorkers(),Math.max(100,Math.min(...alive.map(w=>Date.parse(w.heartbeat_at)+90000))-Date.now()+50))
        }
        const stop=startChatRealtime({
          credentials:signal=>api('/realtime',undefined,false,signal),connect:connectChatRealtime,
          worker:updateWorkers,error:e=>{if(!stopped)setError(e instanceof Error?e.message:'채팅 연결 실패')},
          read:async signal=>{
            const version=mutation.current
            try{
                const cursor=chatCursorHeader(pollSnapshot.current||{},knownTasks.current)
                const next=await api(knownTasks.current.length?'?requests='+encodeURIComponent(knownTasks.current.join(',')):'',undefined,false,signal,cursor?{'x-std-chat-cursor':cursor}:undefined)
                if(!stopped&&!signal.aborted&&version===mutation.current){merge(next);updateWorkers();window.dispatchEvent(new Event('air:chat:realtime-sync'))}
                return {has_more:next.has_more}
            }catch(e){
                if(!stopped&&!signal.aborted)setError(e instanceof Error?e.message:'채팅 연결 실패')
                throw e
            }
          }
        })
        return()=>{stopped=true;clearTimeout(workerTimer);stop()}
    },[merge,scope,sessionVersion])
    const [scriptSettings,setScriptSettings]=useState(false),[sourceScript,setSourceScript]=useState('auto'),[sourceScene,setSourceScene]=useState(1)
    const scriptTasks=Object.values(data.tasks).filter((t:any)=>t.mode==='script_generate'&&t.state==='completed').sort((a:any,b:any)=>b.created_at-a.created_at) as Task[]
    const imageScript=sourceScript==='auto'?(!context?scriptTasks[0]?.id||'':''):sourceScript
    const busy=data.state==='running'
    const runCommand=async(action:SceneCommand,number?:number)=>{
        if(commandFlight.current||sending||busy)return
        if(!connected||!context?.can_edit||!context.scene_number||!source.current||source.current.closed){setError('씬 편집기에서 대상 씬을 선택하고 AI채팅을 열어 주세요.');return}
        if(number!==undefined&&number!==context.scene_number){setError('지시한 씬과 현재 선택한 씬이 다릅니다. 편집기에서 해당 씬을 먼저 선택해 주세요.');return}
        const target=commandTarget.current,key=JSON.stringify([action,target])
        if(commandOperation.current?.key!==key)commandOperation.current={key,id:'scene-cmd-'+crypto.randomUUID()}
        const op=commandOperation.current
        commandFlight.current=true;setCommandBusy(true);setError('')
        try{
            const result=await new Promise<SceneCommandResult>((resolve,reject)=>{
                pending.current.set(op.id,{resolve,reject,timer:setTimeout(()=>{pending.current.delete(op.id);reject(Error('실행 응답을 확인하지 못했습니다. 상태 확인 후 같은 요청으로 복구해 주세요.'))},120000)})
                source.current!.postMessage({type:'air:chat:scene-command',bridge:bridge.current,id:op.id,action,target:[context.project_id,context.scene_number]},location.origin)
            })
            if(target!==commandTarget.current){if(result.videoUrl?.startsWith('blob:'))URL.revokeObjectURL(result.videoUrl);return}
            clearCommandMedia();commandMedia.current=result.videoUrl||''
            setCommandResult({target:context.project_title+' · 씬 '+context.scene_number,result});commandOperation.current=null
            if(action==='motion_apply')selected({context})
            return !result.missing?.length&&!['failed','preparation_required'].includes(result.state||'')
        }catch(e){if(target===commandTarget.current)setError(e instanceof Error?e.message:'씬 실행 실패')}
        finally{commandFlight.current=false;setCommandBusy(false)}
    }
    const send=async(mode:'chat'|'scene_edit'|'script_generate'|'image_generate',settings?:any)=>{
        if(sending||busy||commandFlight.current||!text.trim())return
        // Both send and the optional shortcut enter the same natural-language
        // dispatcher. The worker binds the message's target, not editor selection.
        if(mode==='scene_edit')mode='chat'
        follow.current=true;scrollIntentUntil.current=0;setSending(true);setError('');mutation.current++
        const key=JSON.stringify([text,mode,context?.project_id,context?.scene_number,settings,mode==='image_generate'?imageScript:null,sourceScene,locale])
        if(operation.current?.key!==key)operation.current={key,id:crypto.randomUUID(),prepared:null}
        const op=operation.current
        try{
            if(!op.prepared){
                if(mode==='chat'){
                    op.prepared={context,receipt:null}
                }else if(connected&&source.current&&!source.current.closed){
                    const prepared=await new Promise((resolve,reject)=>{pending.current.set(op.id,{resolve,reject,timer:setTimeout(()=>{pending.current.delete(op.id);reject(Error('씬 저장 결과를 확인하지 못했습니다. 웹 창을 확인해 주세요.'))},40000)});source.current!.postMessage({type:'air:chat:prepare',bridge:bridge.current,id:op.id,mode:'chat',message:text.trim(),target:[context?.project_id??null,context?.scene_number??null]},location.origin)})
                    op.prepared=prepared
                }else{op.prepared={context:null,receipt:null}}
            }
            if(mode==='script_generate')op.prepared={...op.prepared,receipt:{contract:'ai_chat_script_settings/v1',confirmed:true,settings}}
            if(mode==='image_generate'&&imageScript)op.prepared={...op.prepared,receipt:{source_script_request_id:imageScript,source_scene_number:sourceScene}}
            merge(await api('',{request_id:op.id,message:text.trim(),mode,...op.prepared,locale}));setScriptSettings(false);setText('');localStorage.removeItem('std-ai-chat-draft');operation.current=null
            requestAnimationFrame(()=>list.current?.scrollTo({top:list.current.scrollHeight,behavior:'smooth'}))
        }catch(e){setError((op.prepared?.receipt?.stage==='direction_saved'?'씬 지시는 저장됐습니다. ':'')+(e instanceof Error?e.message:'요청 실패')+' 입력 내용은 보관했습니다.')}finally{setSending(false);mutation.current++}
    }
    // Keep each task beside its request, then show its answer in message order.
    // Older tasks without a loaded request stay above the current conversation.
    const anchors=new Map(data.messages.filter((m:any)=>m.role==='user').map((m:any)=>[m.request_id,m.seq]))
    const timeline:any[]=[
        ...Object.values(data.tasks).filter((t:any)=>!anchors.has(t.id)).sort((a:any,b:any)=>a.created_at-b.created_at).map(task=>({task})),
        ...data.messages.flatMap((message:any)=>[{message},...(message.role==='user'&&anchors.get(message.request_id)===message.seq&&data.tasks[message.request_id]?[{task:data.tasks[message.request_id]}]:[])]),
    ]
    return <ChatLocaleContext.Provider value={locale}><div className="flex h-dvh flex-col bg-slate-950 text-slate-100">
        {scriptSettings&&<ScriptSettings message={text.trim()} onClose={()=>setScriptSettings(false)} onStart={settings=>void send('script_generate',settings)} pending={sending} requestError={ui(error)}/>}
        <header data-chat-header className="flex shrink-0 items-center gap-3 border-b border-white/15 bg-slate-900 px-3 py-3"><h1 className="shrink-0 text-sm font-semibold">{ui("AI채팅")}</h1><div className="flex min-w-0 flex-1 items-center gap-2 whitespace-nowrap text-[10px] text-blue-200">{(data.server_paired?[{kind:"server",online:data.server_online,label:data.server_online?ui("통합워커 연결됨"):ui("통합워커 연결 대기")}]:[
            {kind:'integrated',online:data.worker_online,label:data.worker_online?ui("통합워커 연결됨"):data.worker_paired===false?ui("통합워커 연결 설정 필요"):ui("통합워커 연결 대기")},
            {kind:'script',online:data.script_worker_online,label:data.script_worker_online?ui("대본·이미지 워커 연결됨"):ui("대본·이미지 워커 연결 대기")},
        ]).map(worker=><span key={worker.kind} data-chat-worker={worker.kind} title={worker.label} className="inline-flex min-w-0 flex-1 items-center gap-1"><span className="truncate">{worker.label}</span><span aria-hidden="true" data-online={Boolean(worker.online)} className={'h-1.5 w-1.5 shrink-0 rounded-full '+(worker.online?'bg-[#b7ff3c] shadow-[0_0_5px_#b7ff3c66]':'bg-slate-600')}/></span>)}</div><button className="shrink-0" aria-label={ui("채팅 닫기")} onClick={()=>window.close()}>✕</button></header>
        <section aria-label={ui("현재 프로젝트와 씬")} className="shrink-0 border-b border-white/10 p-3 text-xs"><strong>{connected&&context?chatDisplayText(context.project_title)+(context.scene_number?ui(" · 씬 ")+context.scene_number:''):ui("연결된 프로젝트·씬 없음")}</strong></section>
        {connected&&context?.can_edit&&<section aria-label={ui("현재 씬 기능 실행")} className="shrink-0 border-b border-white/10 p-3 text-xs">
            <p className="mb-2 text-slate-300">{ui("현재 저장된 씬 설정으로 실행합니다. 세부 연출 변경은 아래 ‘씬 수정 요청’을 사용하세요.")}</p>
            <div className="flex flex-wrap gap-2">
                {([['ae_render',ui("AE 제작 요청")],['ae_status',ui("AE 상태")],['ae_play',ui("AE 결과 재생")],...(context.motion_enabled?[['motion_prepare',ui("Motion 준비 확인")],['motion_render',ui("Motion 영상 제작")],['motion_status',ui("Motion 상태")],['motion_cancel',ui("Motion 작업 취소")],['motion_retry',ui("Motion 실패 재시도")],['motion_apply',ui("Motion 결과 적용")],['motion_play',ui("Motion 결과 재생")]]:[])] as [SceneCommand,string][]).map(([action,label])=><button type="button" key={action} disabled={commandBusy||sending||busy} className="rounded border border-blue-400/30 px-2 py-1 disabled:opacity-40" onClick={()=>void runCommand(action)}>{label}</button>)}
            </div>
            {context.motion_enabled&&<p role="status" className="mt-2 text-blue-200">{context.motion_job?.state?ui("Motion 상태: ")+ui(sceneCommandStateLabel(context.motion_job.state)):ui("예: “Motion으로 영상 제작해줘”, “Motion 결과 적용해줘”")}{context.motion_job?.error?' · '+ui(context.motion_job.error):''}</p>}
        </section>}
        <main ref={list} role="log" aria-label={ui("대화")} tabIndex={0} onWheelCapture={noteScrollIntent} onTouchMoveCapture={noteScrollIntent} onPointerDownCapture={noteScrollIntent} onPointerMoveCapture={e=>{if(e.buttons)noteScrollIntent()}} onKeyDownCapture={e=>{if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(e.key))noteScrollIntent()}} onScroll={e=>{if(performance.now()>scrollIntentUntil.current)return;const node=e.currentTarget;follow.current=node.scrollTop+node.clientHeight>=node.scrollHeight-80}} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3 [overflow-anchor:none]">
            {data.older_cursor&&<button onClick={async()=>{try{merge(await api('?before='+data.older_cursor),true)}catch(e){setError(String(e))}}} className="w-full text-xs text-blue-200">{ui("이전 대화 불러오기")}</button>}
            <StdAiChatProductionPlans onDraftSaved={draft=>{
                if(text.trim()!==draft)return
                setText('')
                operation.current=null
                if(localStorage.getItem('std-ai-chat-draft')?.trim()===draft)localStorage.removeItem('std-ai-chat-draft')
            }} onReveal={()=>{follow.current=false;scrollIntentUntil.current=0}} key={scope+':'+sessionVersion} message={text.trim()} open={productionOpen} story={productionStory} onClose={()=>setProductionOpen(false)} api={api}/>
            {!data.messages.length&&<p className="my-10 text-center text-sm text-slate-400">{ui("무엇을 도와드릴까요?")}</p>}
            <section ref={conversation} aria-label={ui("대화와 작업")} className="space-y-4">{timeline.map(({message:m,task})=>task?<TaskCard key={'task-'+task.id} task={task} actions={data.actions} onChange={next=>{mutation.current++;merge(next)}} onSelected={selected}/>:<article key={'message-'+m.seq} data-message-role={m.role} className={m.role==='user'?'ml-auto w-fit max-w-[88%] rounded-2xl rounded-tr-sm bg-[#fee500] p-3 text-[#191919] shadow-sm':'mr-3 rounded-xl bg-slate-800 p-3'}><strong className={'text-xs '+(m.role==='user'?'text-black/60':'text-slate-300')}>{m.role==='user'?ui("나"):'AI'}{m.context?.scene_number?' · '+chatDisplayText(m.context.project_title)+ui(" / 씬 ")+m.context.scene_number:''}</strong><p className="mt-1 whitespace-pre-wrap break-words text-sm [overflow-wrap:anywhere]">{m.role==='assistant'?ui(m.text):chatDisplayText(m.text)}</p></article>)}</section>
        </main>
        {commandResult&&<section aria-label={ui("씬 기능 실행 결과")} className="shrink-0 max-h-[45dvh] overflow-auto border-t border-blue-400/20 p-3 text-xs"><strong>{ui(commandResult.target)}</strong><p role="status" className="mt-1">{ui(commandResult.result.message)}</p>{commandResult.result.missing?.map((item,i)=><p key={i} className="mt-1 text-amber-200">{ui("준비 필요:")}{ui(item.prepare||item.asset)}</p>)}{commandResult.result.videoUrl&&<video aria-label={ui("채팅에서 요청한 씬 결과")} src={commandResult.result.videoUrl} controls preload="metadata" className="mt-2 max-h-64 w-full bg-black"/>}</section>}
        {error&&<p role="alert" className="shrink-0 px-3 py-2 text-xs text-amber-200">{ui(error)}</p>}
        <form className="shrink-0 border-t border-white/15 bg-slate-900 p-3" onSubmit={event=>{event.preventDefault();void send('chat')}}>
            {scriptTasks.length>0&&<div className="mb-2 flex gap-2 text-xs"><label className="min-w-0 flex-1">{ui("이미지 원본 대본")}<select aria-label={ui("이미지 원본 대본")} value={sourceScript} onChange={e=>{setSourceScript(e.target.value);operation.current=null}} className="mt-1 w-full rounded bg-slate-800 p-1"><option value="auto">{context?ui("현재 웹 프로젝트 기준"):ui("최근 생성 대본 기준")}</option><option value="">{ui("독립 이미지")}</option>{scriptTasks.map(t=><option key={t.id} value={t.id}>{chatDisplayText(t.receipt?.settings?.title||t.id.slice(0,8))}</option>)}</select></label>{imageScript&&<label>{ui("대본 씬")}<input aria-label={ui("대본 씬")} type="number" min={1} max={999} value={sourceScene} onChange={e=>{setSourceScene(Number(e.target.value));operation.current=null}} className="mt-1 block w-16 rounded bg-slate-800 p-1"/></label>}</div>}
            <label htmlFor="cloud-chat-message" className="sr-only">{ui("메시지")}</label><textarea id="cloud-chat-message" value={text} onChange={e=>{setText(e.target.value);operation.current=null;localStorage.setItem('std-ai-chat-draft',e.target.value)}} maxLength={12000} rows={3} readOnly={sending||commandBusy} placeholder={ui("메시지를 입력하세요…")} className="w-full resize-y rounded-lg border border-white/20 bg-slate-950 p-2 text-sm focus:outline-blue-400" onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.nativeEvent.keyCode!==229){e.preventDefault();void send('chat')}}}/>
            <div className="mt-2 flex flex-wrap gap-2"><button type="submit" disabled={sending||busy||commandBusy||!text.trim()} className="rounded bg-blue-600 px-3 py-2 text-xs disabled:opacity-40">{commandBusy?ui("씬 실행 중…"):sending?ui("저장 중…"):ui("보내기")}</button><button type="button" disabled={sending||busy||commandBusy||!text.trim()||!connected||!context?.can_edit} onClick={()=>void send('scene_edit')} className="rounded border border-blue-400/40 px-3 py-2 text-xs disabled:opacity-40">{ui("씬 수정 요청")}</button><button type="button" disabled={sending||busy||commandBusy||!text.trim()} onClick={()=>setScriptSettings(true)} className="rounded border border-blue-400/40 px-3 py-2 text-xs disabled:opacity-40">{ui("대본 생성")}</button><button type="button" disabled={sending||busy||commandBusy||!text.trim()} onClick={()=>void send('image_generate')} className="rounded border border-blue-400/40 px-3 py-2 text-xs disabled:opacity-40">{ui("이미지 생성")}</button><button type="button" disabled={sending||commandBusy||!text.trim()} onClick={()=>{setProductionStory(false);setProductionOpen(true)}} className="rounded border border-lime-400/40 px-3 py-2 text-xs disabled:opacity-40">{ui('전체 제작')}</button><button type="button" disabled={sending||commandBusy||!text.trim()} onClick={()=>{setProductionStory(true);setProductionOpen(true)}} className="rounded bg-lime-300 px-3 py-2 text-xs font-semibold text-slate-950 disabled:opacity-40">{ui('2D 이야기 자동 제작')}</button></div>
        </form>
    </div></ChatLocaleContext.Provider>
}
