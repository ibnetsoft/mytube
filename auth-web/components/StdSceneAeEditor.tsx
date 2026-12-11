
'use client'

import type { SupportedLocale } from '@/lib/i18n'
import { createSceneEffectUi, sceneEffectActivity, sceneEffectNotice } from '@/lib/stdSceneEffectUi'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { startVisiblePolling } from '@/lib/stdVisiblePolling'
import {executeSceneCommand, type SceneCommand} from '@/lib/stdAiChatSceneCommands'
import StdSceneWhipEditor from './StdSceneWhipEditor'
import type { SceneWhip } from '@/lib/stdSceneWhip'
import StdSceneTypographyEditor, { newSceneTypographyItem } from './StdSceneTypographyEditor'
import type { EffectText } from '@/lib/stdEffectText'
import StdSceneBubblePicker, { type BubbleLine } from './StdSceneBubblePicker'
import StdBubbleLayoutEditor from './StdBubbleLayoutEditor'
import { rebindBubbleChoiceText, type BubbleChoice } from '@/lib/stdEditorBubbles'
import type { MotionActivity } from '@/lib/stdMotionJobStatus'
import type { StdSceneEffectDirection } from '@/lib/stdSceneEffectChoice'
import StdFaceExpressionDialog from './StdFaceExpressionDialog'
import StdFaceMotionDialog from './StdFaceMotionDialog'
import { faceMotionLabels, faceMotionSetting, type FaceMotionCue, type FaceMotionId } from '@/lib/stdFaceMotion'
import { FACE_EXPRESSION_DIRECTION, type FaceExpression } from '@/lib/stdFaceExpression'
import type { SceneAeRevisionCounts } from '@/lib/stdSceneAeRevisions'
import StdSceneAeRevisionDots from './StdSceneAeRevisionDots'
import { StdSceneEditorPreviewScope } from './StdSceneEditorPreview'
import StdSceneVideoGenerationDialog from './StdSceneVideoGenerationDialog'
import { sceneDirectionsChanged, sceneWorkOptions, type SceneWork, type SoundWorkState } from '@/lib/stdSceneWorkState'
import type { SceneDirectionState } from '@/lib/stdSceneDirectionSync'
import { appendChatDirection } from '@/lib/stdAiChatContext'

type Status = { id: string; direction: string | null; scene_effect_directions?: StdSceneEffectDirection[]; bubble_choices?: BubbleChoice[]; effect_texts?: EffectText[]; whip_pan?: SceneWhip | null; whip_zoom_end?: number; effect_text_outline_version?: number; state: string; heartbeat: string; activity: MotionActivity | null;
    created_at: string; clip_created_at?: string; clip_panel_revision?:string|null; submitted_panel_revision?:string|null; scene_options?:ReturnType<typeof sceneWorkOptions>|null;
    error: string | null; clip: string | null; effects: string[]; notes: string[]; revision_counts?: SceneAeRevisionCounts }
type Fields = { direction?: string; bubble_choices?: BubbleChoice[]; effect_texts?: EffectText[]; whip_pan?: SceneWhip | null }
type Draft = Fields & { base: string | null; draft_revision: string | null }
type StoredDraft = Fields & { revision: string }

export function useStdSceneAe(projectId: string, headers: Record<string, string>, active: boolean, locale: SupportedLocale = 'ko', onNativeApplied?: (scene:number,asset:any,binding:any)=>void) {
    const endpoint = '/api/std/projects/' + projectId + '/scene-ae'
    const [status, setStatus] = useState<Record<number, Status>>({})
    const [directionState, setDirectionState] = useState<SceneDirectionState | null>(null)
    const directionRevision = useRef('')
    const [drafts, setDrafts] = useState<Record<number, Draft>>({})
    const [captionTarget, setCaptionTarget] = useState<{ scene: number; index: number } | null>(null)
    const selectCaption = useCallback((scene: number, index: number | null) => setCaptionTarget(index === null ? null : { scene, index }), [])
    const [storedDrafts, setStoredDrafts] = useState<Record<number, StoredDraft>>({})
    const [saving, setSaving] = useState(false)
    const [workResults, setWorkResults] = useState<Record<number, { message: string; version: number }>>({})
    const [soundWork, setSoundWork] = useState<Record<number, SoundWorkState>>({})
    const workPosting = useRef(new Map<number, symbol>())
    const [requesting, setRequesting] = useState<ReadonlySet<number>>(new Set())
    const aeWorkTail = useRef(Promise.resolve())
    const [notice, setNotice] = useState('')
    const [loaded, setLoaded] = useState(false)
    const posting = useRef(false)
    const [offline, setOffline] = useState(false)
    const [nativeEnabled, setNativeEnabled] = useState(false)
    const [renderers, setRenderers] = useState<Record<number,'ae'|'air_motion'>>({})
    const [nativeJobs, setNativeJobs] = useState<Record<number,any>>({})
    const nativePosting = useRef(new Set<number>())
    const nativeScope = useRef(0)
    const nativeRevision = useRef(new Map<number,number>())
    const nativeChecks = useRef(new Set<number>())
    const [nativeBusy, setNativeBusy] = useState<ReadonlySet<number>>(new Set())
    const nativeEndpoint='/api/std/projects/'+projectId+'/air-motion'

    const request = useRef(0)
    const project = useRef(projectId)
    project.current = projectId

    useEffect(() => {
        request.current++
        directionRevision.current = ''
        posting.current = false
        workPosting.current.clear()
        aeWorkTail.current = Promise.resolve()
        setRequesting(new Set()); setSoundWork({}); setNativeEnabled(false); setRenderers({}); setNativeJobs({}); nativePosting.current.clear(); setNativeBusy(new Set())
        setCaptionTarget(null); setWorkResults({}); setDrafts({}); setStoredDrafts({}); setStatus({}); setDirectionState(null); setSaving(false); setNotice(''); setLoaded(false); setOffline(false)
    }, [projectId])

    useEffect(()=>{
        nativeScope.current++;nativePosting.current.clear();nativeRevision.current.clear();nativeChecks.current.clear();setNativeBusy(new Set());setNativeEnabled(false);setRenderers({});setNativeJobs({})
    },[projectId,headers])

    const refresh = useCallback(async (signal?: AbortSignal) => {
        const revision = ++request.current
        try {
            const res = await fetch(endpoint + '?sync=1&scene_revision=' + encodeURIComponent(directionRevision.current), { headers, signal, cache: 'no-store' })
            if (!res.ok) throw Error('씬 AE 작업 상태를 불러오지 못했습니다.')
            const { scenes, drafts: saved, sound_work: sounds, direction_state: synced } = await res.json()
            if (!signal?.aborted && revision === request.current) {
                setLoaded(true); setStatus(scenes || {}); setStoredDrafts(saved || {}); setOffline(false)
                setSoundWork(sounds || {})
                if (synced?.project_id === projectId) { directionRevision.current = synced.revision || ''; setDirectionState(synced) }
            }
            return ((Object.values(scenes || {}) as Status[]).some(s => s.state === 'processing' || s.state === 'queued')
                || Object.values(sounds || {}).includes('processing')) ? 3000 : 30000
        } catch (error) {
            if (!signal?.aborted && revision === request.current) setOffline(true)
            throw error
        }
    }, [endpoint, headers, projectId])

    useEffect(() => {
        if (!active || !projectId) return
        const selected = (event: Event) => {
            if ((event as CustomEvent).detail?.projectId === projectId) void refresh().catch(() => {})
        }
        window.addEventListener('std:scene-media-selected', selected)
        return () => window.removeEventListener('std:scene-media-selected', selected)
    }, [active, projectId, refresh])

    const activeJobs = useMemo(() => Object.values(status).some(job => job.state === 'processing' || job.state === 'queued'), [status])
    useEffect(() => {
        if (active && projectId) return startVisiblePolling(refresh, 3000)
    }, [active, projectId, refresh, activeJobs])

    const update = (number: number, change: Partial<Fields>) => {
        setDrafts(previous => {
            const next = { ...previous }
            const base = previous[number] || { base: status[number]?.id ?? null, draft_revision: storedDrafts[number]?.revision ?? null }
            const draft = { ...base, ...change }
            if (draft.direction === undefined && draft.bubble_choices === undefined && draft.effect_texts === undefined && draft.whip_pan === undefined) delete next[number]
            else next[number] = draft
            return next
        })
    }
    const edit = (number: number, direction: string, saved: string) =>
        update(number, { direction: saved.trim() === direction.trim() ? undefined : direction })
    const editBubbles = (number: number, choices: BubbleChoice[]) =>
        update(number, { bubble_choices: JSON.stringify(choices) === JSON.stringify(storedDrafts[number]?.bubble_choices ?? status[number]?.bubble_choices ?? []) ? undefined : choices })
    const rebindBubbleText = (number: number, row: number, previousText: string, text: string) => {
        setDrafts(previous => {
            const saved = storedDrafts[number]?.bubble_choices ?? status[number]?.bubble_choices ?? []
            const current = previous[number]?.bubble_choices ?? saved
            const rebound = rebindBubbleChoiceText(current, row, previousText, text)
            if (rebound === current) return previous
            const base = previous[number] || { base: status[number]?.id ?? null, draft_revision: storedDrafts[number]?.revision ?? null }
            const draft = { ...base, bubble_choices: JSON.stringify(rebound) === JSON.stringify(saved) ? undefined : rebound }
            const next = { ...previous, [number]: draft }
            if (draft.direction === undefined && draft.bubble_choices === undefined && draft.effect_texts === undefined && draft.whip_pan === undefined) delete next[number]
            return next
        })
    }
    const editEffectTexts = (number: number, items: EffectText[]) =>
        update(number, { effect_texts: JSON.stringify(items) === JSON.stringify(storedDrafts[number]?.effect_texts ?? status[number]?.effect_texts ?? []) ? undefined : items })
    const editWhipPan = (number: number, value: SceneWhip | null) =>
        update(number, { whip_pan: JSON.stringify(value) === JSON.stringify(storedDrafts[number]?.whip_pan !== undefined ? storedDrafts[number].whip_pan : status[number]?.whip_pan ?? null) ? undefined : value })
    const save = async (numbers: number[]) => {
        const edits = numbers.map(scene => ({
            scene, ...(drafts[scene] || { base: status[scene]?.id ?? null, draft_revision: storedDrafts[scene]?.revision ?? null }),
        }))
        if (posting.current || !edits.length || numbers.some(number => workPosting.current.has(number))) return
        posting.current = true
        setSaving(true); setNotice('')
        try {
            const res = await fetch(endpoint, { method: 'PUT', headers, body: JSON.stringify({ edits }) })
            const data = await res.json()
            if (project.current !== projectId) return
            if (!res.ok) {
                if (res.status === 409) await refresh().catch(() => {})
                throw Error(data.error || '씬 AE 요청을 처리하지 못했습니다.')
            }
            setDrafts(previous => {
                const next = { ...previous }
                for (const scene of numbers) if (next[scene] === drafts[scene]) delete next[scene]
                return next
            })
            setStoredDrafts(previous => {
                const next = { ...previous }
                for (const scene of numbers) {
                    if (data.drafts?.[scene]) next[scene] = data.drafts[scene]
                    else delete next[scene]
                }
                return next
            })
            setNotice('AE 연출을 저장했습니다. 작업요청을 누르면 실행합니다.')
            await refresh().catch(() => {})
        } catch (error) {
            if (project.current === projectId) setNotice(error instanceof Error ? error.message : 'AE 지침을 저장하지 못했습니다.')
        } finally {
            if (project.current === projectId) { posting.current = false; setSaving(false) }
        }
    }
    const refreshSavedSound = useCallback((number: number, saved: boolean) => {
        setSoundWork(previous => ({ ...previous, [number]: saved ? 'pending' : 'done' }))
        void refresh().catch(() => {})
    }, [refresh])

    useEffect(()=>{
        if(!active||!projectId)return // Server-owned options enforce deployment and Worker authorization.
        const controller=new AbortController()
        void fetch(nativeEndpoint,{headers,signal:controller.signal,cache:'no-store'}).then(async res=>{const data=res.ok?await res.json():null;if(!controller.signal.aborted&&project.current===projectId)setNativeEnabled(data?.enabled===true)}).catch(()=>{})
        return ()=>controller.abort()
    },[active,projectId,nativeEndpoint,headers])
    useEffect(()=>{
        if(!active||!nativeEnabled)return
        return startVisiblePolling(async signal=>{
            for(const number of Object.keys(renderers).map(Number).filter(n=>renderers[n]==='air_motion')){
                if(nativePosting.current.has(number)||nativeChecks.current.has(number))continue
                const revision=nativeRevision.current.get(number)||0,scope=nativeScope.current
                const res=await fetch(nativeEndpoint+'?action=status&scene='+number,{headers,signal,cache:'no-store'}),data=await res.json()
                if(!signal?.aborted&&project.current===projectId&&scope===nativeScope.current&&revision===(nativeRevision.current.get(number)||0)&&!nativePosting.current.has(number)&&!nativeChecks.current.has(number))setNativeJobs(previous=>({...previous,[number]:res.ok?data.job:{state:'failed',error:data.error}}))
            }
            return 2000
        },2000)
    },[active,nativeEnabled,nativeEndpoint,headers,projectId,renderers])
    const nativeAction=async(number:number,action:string)=>{
        if(!nativeEnabled||nativePosting.current.has(number))return
        if(['prepare','render','retry'].includes(action)&&['queued','preparing','rendering','verifying'].includes(nativeJobs[number]?.state))return
        const scope=nativeScope.current
        nativeRevision.current.set(number,(nativeRevision.current.get(number)||0)+1);nativeChecks.current.delete(number)
        nativePosting.current.add(number);setNativeBusy(previous=>new Set(previous).add(number))
        if(['render','prepare','retry'].includes(action))setNativeJobs(previous=>({...previous,[number]:{state:'preparing'}}))
        try{
            const res=await fetch(nativeEndpoint,{method:'POST',headers,body:JSON.stringify({scene:number,action})}),data=await res.json()
            if(project.current!==projectId||scope!==nativeScope.current)return
            // A preparation result is not a Worker job. Preserve its readiness/missing-assets
            // evidence until the next explicit action, rather than replacing it with an older poll.
            if(!res.ok||!data.job)nativeChecks.current.add(number)
            if(res.ok&&action==='apply'&&data.asset)onNativeApplied?.(number,data.asset,data.binding)
            setNativeJobs(previous=>({...previous,[number]:res.ok?(data.job||{state:data.state||'prepared'}):{state:data.state||'failed',error:data.error,missing:data.missing}}))
            return data
        }catch{if(project.current===projectId&&scope===nativeScope.current){const failure={state:'failed',error:'Worker 작업 결과를 확인하지 못했습니다. 상태를 다시 확인해 주세요.'};nativeChecks.current.add(number);setNativeJobs(previous=>({...previous,[number]:failure}));return failure}}
        finally{if(project.current===projectId&&scope===nativeScope.current){nativePosting.current.delete(number);setNativeBusy(previous=>{const next=new Set(previous);next.delete(number);return next})}}
    }
    const nativeClip=async(number:number)=>{
        const scope=nativeScope.current
        const res=await fetch(nativeEndpoint+'?action=result&scene='+number,{headers,cache:'no-store'})
        if(!res.ok)throw Error('검증된 Motion 결과 영상을 읽지 못했습니다.')
        const blob=await res.blob();if(project.current!==projectId||scope!==nativeScope.current)throw Error('사용자 또는 프로젝트가 변경되었습니다.')
        return URL.createObjectURL(blob)
    }
    const requestSavedWork = async (number: number, work: SceneWork, onAsset: (asset: any) => void, onAeAccepted: () => void, explicitAe = false) => {
        if (workPosting.current.has(number) || drafts[number] || (!work.ae && !work.sound)) return
        if(!explicitAe&&renderers[number]==='air_motion'&&work.ae){
            if(work.sound){setWorkResults(previous=>({...previous,[number]:{message:'Motion 시험은 확정 저장 음성을 사용합니다. 효과음 작업은 별도로 요청해 주세요.',version:(previous[number]?.version||0)+1}}));return}
            return nativeAction(number,'render')
        }
        const token = Symbol()
        workPosting.current.set(number, token)
        setRequesting(previous => new Set(previous).add(number))
        const current = () => project.current === projectId && workPosting.current.get(number) === token
        const preceding = aeWorkTail.current
        let release: (() => void) | undefined
        // Send AE requests in click order so the office queue can preserve that order.
        if (work.ae) aeWorkTail.current = new Promise<void>(resolve => { release = resolve })
        try {
            if (work.ae) await preceding
            if (!current()) return
            const res = await fetch('/api/std/projects/' + projectId + '/scene-work?scene=' + number, {
                method: 'POST', headers, body: JSON.stringify({ base: status[number]?.id ?? null,
                    draft_revision: storedDrafts[number]?.revision ?? null, work }),
            })
            const data = await res.json()
            release?.()
            if (!current()) return
            if (data.asset) onAsset(data.asset)
            if (data.ae_accepted) onAeAccepted()
            const message = data.message || data.error || (res.ok ? '작업 접수' : '작업 요청 실패')
            setWorkResults(previous => ({ ...previous, [number]: { message, version: (previous[number]?.version || 0) + 1 } }))
            await refresh().catch(() => {})
            return data
        } catch {
            if (current()) setWorkResults(previous => ({ ...previous, [number]: {
                message: '작업 요청 결과를 확인하지 못했습니다. 다시 확인해 주세요.', version: (previous[number]?.version || 0) + 1,
            } }))
        } finally {
            release?.()
            if (current()) {
                workPosting.current.delete(number)
                setRequesting(previous => {
                    const next = new Set(previous)
                    next.delete(number)
                    return next
                })
            }
        }
    }
    const clipUrl = useCallback(async (id: string, signal?: AbortSignal) => {
        const res = await fetch(endpoint + '?clip=' + encodeURIComponent(id), { headers, signal, cache: 'no-store' })
        if (!res.ok) throw Error('결과 클립을 불러오지 못했습니다. 다시 시도해 주세요.')
        return (await res.json()).url as string
    }, [endpoint, headers])
    const discardLocalDraft = (scene: number) => setDrafts(previous => {
        const next = { ...previous }
        delete next[scene]
        return next
    })
    const captionItems = captionTarget ? drafts[captionTarget.scene]?.effect_texts ?? storedDrafts[captionTarget.scene]?.effect_texts
        ?? status[captionTarget.scene]?.effect_texts ?? [] : []
    const captionItem = captionTarget && captionItems[captionTarget.index]?.kind === 'point_caption' ? captionItems[captionTarget.index] : null
    const editCaption = (change: Partial<EffectText>) => {
        if (captionTarget && captionItem) editEffectTexts(captionTarget.scene, captionItems.map((item, index) => index === captionTarget.index ? { ...item, ...change } : item))
    }
    const saveChatInstruction = async (number: number, instruction: string, previousDirection: string) => {
        if (!active || !loaded || offline || posting.current || workPosting.current.has(number))
            throw Error('씬 편집 상태를 확인 중입니다. 잠시 후 다시 시도해 주세요.')
        const local = drafts[number]
        const direction = appendChatDirection(previousDirection, instruction)
        const edit = { scene: number, ...(local || { base: status[number]?.id ?? null, draft_revision: storedDrafts[number]?.revision ?? null }), direction }
        posting.current = true; setSaving(true)
        try {
            const response = await fetch(endpoint, { method: 'PUT', headers, body: JSON.stringify({ edits: [edit] }), signal: AbortSignal.timeout(20000) })
            const result = await response.json()
            if (!response.ok) throw Error(result.error || '씬 수정 요청을 저장하지 못했습니다.')
            const saved = result.drafts?.[number]
            const readback = await fetch(endpoint, { headers, cache: 'no-store', signal: AbortSignal.timeout(15000) })
            if (!readback.ok) throw Error('저장 결과 재확인에 실패했습니다. 다시 보내기 전에 웹의 씬 지시를 확인해 주세요.')
            const current = (await readback.json()).drafts?.[number]
            if (!saved?.revision || current?.revision !== saved.revision || current.direction !== direction)
                throw Error('저장 후 씬 지시가 변경되었습니다. 현재 웹 지시를 확인해 주세요.')
            if (project.current === projectId) {
                setStoredDrafts(previous => ({ ...previous, [number]: current }))
                setDrafts(previous => { if (previous[number] !== local) return previous; const next = { ...previous }; delete next[number]; return next })
                setNotice('AI채팅 수정 요청을 씬 지시에 저장했습니다.')
                await refresh().catch(() => {})
            }
            return { project_id: projectId, scene_number: number, draft_revision: current.revision, direction, stage: 'direction_saved' }
        } finally {
            if (project.current === projectId) { posting.current = false; setSaving(false) }
        }
    }
    const runChatSceneCommand=async(number:number,action:SceneCommand)=>executeSceneCommand(action,{
        ready:active&&loaded&&!offline&&!posting.current&&!workPosting.current.has(number),dirty:Boolean(drafts[number]),motionEnabled:nativeEnabled,
        native:async command=>{setRenderers(previous=>({...previous,[number]:'air_motion'}));return nativeAction(number,command)},nativePlay:()=>nativeClip(number),
        aeRender:async()=>{setRenderers(previous=>({...previous,[number]:'ae'}));return requestSavedWork(number,{ae:true,sound:false},()=>{},()=>{},true)},
        aeRead:async()=>{const response=await fetch(endpoint,{headers,cache:'no-store'});if(!response.ok)throw Error('AE 상태를 읽지 못했습니다.');const data=await response.json();if(project.current!==projectId)throw Error('프로젝트가 변경되었습니다.');return data.scenes?.[number]},
        aePlay:clipUrl,
    })
    return { native:{enabled:nativeEnabled,renderers,jobs:nativeJobs,busy:nativeBusy,select:(scene:number,renderer:'ae'|'air_motion')=>{nativeChecks.current.delete(scene);nativeRevision.current.set(scene,(nativeRevision.current.get(scene)||0)+1);setRenderers(previous=>({...previous,[scene]:renderer}))},action:nativeAction,clip:nativeClip}, projectId, headers, status, directionState, drafts, storedDrafts, saving, captionTarget, captionItem, selectCaption, editCaption, notice: sceneEffectNotice(locale, notice), locale, loaded, offline, edit, editBubbles, rebindBubbleText, editEffectTexts, editWhipPan, saveChatInstruction,
        workResults, requesting, soundWork, refreshSavedSound, requestSavedWork, runChatSceneCommand, saveScene: (number: number) => save([number]),
        saveDrafts: () => save(Object.keys(drafts).filter(n => !workPosting.current.has(Number(n))).map(Number)), discardLocalDraft, clipUrl }
}

/** The thumbnail column owns renderer selection; the main editor keeps its work controls. */
export function StdSceneRendererChoice({scene,editor}:{scene:number;editor:ReturnType<typeof useStdSceneAe>}) {
    const native=editor.native
    if(!native?.enabled)return null
    const working=['queued','preparing','rendering','verifying'].includes(native.jobs[scene]?.state)
    return <fieldset aria-label={`씬 ${scene} 제작 방식`} disabled={native.busy.has(scene)||working}
        className="mt-2 min-w-0 space-y-1 rounded border border-cyan-500/30 bg-[#101923] px-1.5 pb-1.5 text-[10px] leading-4 text-slate-100 sm:text-[11px]"
        onClick={event=>event.stopPropagation()}>
        <legend className="px-0.5 text-[10px] font-semibold text-cyan-200">제작 방식</legend>
        {([['ae','기존 After Effects'],['air_motion','AIR Motion Engine']] as const).map(([value,label])=><label key={value}
            className="flex min-w-0 cursor-pointer items-start gap-1.5 rounded py-0.5 has-[:disabled]:cursor-default has-[:disabled]:opacity-50">
            <input type="radio" name={`scene-renderer-${editor.projectId}-${scene}`} value={value}
                checked={(native.renderers[scene]||'ae')===value} onChange={()=>native.select(scene,value)}
                className="mt-0.5 h-3 w-3 shrink-0 accent-cyan-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300" />
            <span className="min-w-0 break-words">{label}</span>
        </label>)}
    </fieldset>
}

export function StdSceneAeEditor({ scene, baseline, editor, lines = [], imageUrl, videoPrompt, aspect, fps, sceneSeconds, sourceFit, panelRevision, effectDirections = [], whipZoom, cameraSaving, saveFace, saveFaceMotion, captionDefaults, productionNotes }: {
    productionNotes?: {transition_text?:string;timing_text?:string;source_text?:string}
    panelRevision?:string|null
    captionDefaults?: Partial<EffectText>
    scene: number; baseline: string; editor: ReturnType<typeof useStdSceneAe>; lines?: BubbleLine[]; imageUrl?: string | null; videoPrompt?: string; aspect?: string; fps?: number; sceneSeconds?: number; sourceFit?: 'cover' | 'contain'; effectDirections?: StdSceneEffectDirection[]
    whipZoom: number; cameraSaving: boolean; saveFace: (scene: number, value: FaceExpression[]) => Promise<void>
    saveFaceMotion: (scene: number, mode: FaceMotionId, value: FaceMotionCue[]) => Promise<void>
}) {
    const ui = createSceneEffectUi(editor.locale)
    const job = editor.status[scene]
    const counts = job?.revision_counts
    const stored = editor.storedDrafts[scene]
    const typographyItems = editor.drafts[scene]?.effect_texts ?? stored?.effect_texts ?? job?.effect_texts ?? []
    const saved = stored?.direction ?? job?.direction ?? baseline
    const draft = editor.drafts[scene]
    const conflicting = draft && (draft.base !== (job?.id ?? null) || draft.draft_revision !== (stored?.revision ?? null))
    const selectedChanged = (panelRevision || null) !== (job?.submitted_panel_revision || null)
        || sceneDirectionsChanged(effectDirections, job?.scene_effect_directions)
    const whip = draft?.whip_pan !== undefined ? draft.whip_pan : stored?.whip_pan !== undefined ? stored.whip_pan : job?.whip_pan ?? null
    const zoomChanged = Boolean(whip && whipZoom !== (job?.whip_zoom_end ?? 1))
    const pendingChanges = Boolean(draft || stored || selectedChanged || zoomChanged)
    const running = !editor.offline && job?.state === 'processing' && Date.now() - Date.parse(job.heartbeat) < 60000
    const activity = job?.activity
    const activityAction = activity ? sceneEffectActivity(editor.locale,activity.action) : ''
    // During interpretation the worker shows the editor's original note as the current item.
    const activityEffects = activity?.action === 'AE 지침에서 효과와 위치 지정'
        ? activity.effects : activity?.effects.map(effect => sceneEffectActivity(editor.locale,effect)) ?? []
    const [expanded, setExpanded] = useState(false)
    const [panel, setPanel] = useState<'whip' | 'bubble' | 'typography' | null>(null)
    const [typographySelection, setTypographySelection] = useState(0)
    const fieldsDisabled = !editor.loaded || editor.saving
    const panelId = 'scene-ae-' + scene + '-'
    const toolButton = 'rounded border border-violet-400/45 bg-violet-950/30 px-2 py-1 text-xs font-semibold text-violet-200 hover:bg-violet-900/45 aria-expanded:border-cyan-300 aria-expanded:bg-cyan-950 disabled:opacity-40'
    const showPanel = (next: typeof panel) => {
        setPanel(next)
        if (next !== 'typography' && editor.captionTarget?.scene === scene) editor.selectCaption(scene, null)
    }
    const selectTypography = (index: number) => {
        setTypographySelection(index)
        showPanel('typography')
        editor.selectCaption(scene, typographyItems[index]?.kind === 'point_caption' ? index : null)
    }
    const addTypography = (kind: 'effect' | 'point_caption') => {
        setTypographySelection(typographyItems.length)
        showPanel('typography')
        editor.selectCaption(scene, kind === 'point_caption' ? typographyItems.length : null)
        editor.editEffectTexts(scene, [...typographyItems, newSceneTypographyItem(typographyItems, kind, fps, sceneSeconds, captionDefaults)])
    }
    const [faceOpen, setFaceOpen] = useState(false)
    const [bubbleLayoutOpen, setBubbleLayoutOpen] = useState(false)
    const [videoOpen, setVideoOpen] = useState(false)
    const [motionOpen, setMotionOpen] = useState<FaceMotionId | null>(null)
    const motionCues = motionOpen ? effectDirections.find(direction => direction.id === motionOpen)?.face_motion || [] : []
    const face = effectDirections.find(direction => direction.id === FACE_EXPRESSION_DIRECTION)
    const cues = face?.face_expressions ?? (face?.face_expression ? [face.face_expression] : [])
    const [player, setPlayer] = useState<{ clip: string; url: string } | null>(null)
    useEffect(()=>setPlayer(null),[editor.projectId,editor.headers])
    useEffect(()=>{if(player?.clip.startsWith('native:'))return()=>URL.revokeObjectURL(player.url)},[player])
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const nativeWorking=['queued','preparing','rendering','verifying'].includes(editor.native?.jobs[scene]?.state)
    const open = async () => {
        if (!job?.clip) return
        if (player?.clip === job.clip) { setPlayer(null); return }
        setBusy(true); setError('')
        try { setPlayer({ clip: job.clip, url: await editor.clipUrl(job.clip) }) }
        catch (issue) { setError((issue as Error).message) }
        finally { setBusy(false) }
    }
    return <StdSceneEditorPreviewScope scene={scene}>
    {bubbleLayoutOpen && <StdBubbleLayoutEditor key={editor.projectId + ':' + scene} projectId={editor.projectId} scene={scene} headers={editor.headers} onClose={() => setBubbleLayoutOpen(false)} />}
    <div role="group" aria-label={ui('씬 {scene} 연출 도구', {scene})} className="my-1 flex flex-wrap items-center gap-1" onClick={event => event.stopPropagation()}>
    {editor.native?.enabled&&editor.native.renderers[scene]==='air_motion'&&<div className="flex w-full flex-wrap items-center gap-2 rounded border border-cyan-500/30 p-2" aria-label="Motion 제작 도구">
            <span>기존 씬의 저장된 효과·원화·확정 음성을 사용합니다.</span>
            <button type="button" disabled={!!draft||cameraSaving||editor.saving||editor.native.busy.has(scene)||nativeWorking} onClick={()=>void editor.native.action(scene,'prepare')}>준비 자산 확인</button>
            <button type="button" disabled={!!draft||cameraSaving||editor.saving||editor.native.busy.has(scene)||nativeWorking} onClick={()=>void editor.native.action(scene,'render')}>Motion 영상 제작</button>
            {['queued','preparing','rendering','verifying'].includes(editor.native.jobs[scene]?.state)&&<button type="button" disabled={editor.native.busy.has(scene)} onClick={()=>void editor.native.action(scene,'cancel')}>Motion 작업 취소</button>}
            {['failed','canceled'].includes(editor.native.jobs[scene]?.state)&&<button type="button" disabled={editor.native.busy.has(scene)} onClick={()=>void editor.native.action(scene,'retry')}>실패·취소 재시도</button>}
            {editor.native.jobs[scene]?.output&&<><button type="button" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{setPlayer({clip:'native:'+scene,url:await editor.native.clip(scene)})}catch(e){setError(String(e))}finally{setBusy(false)}}}>Motion 결과 재생</button><button type="button" disabled={editor.native.busy.has(scene)} onClick={()=>void editor.native.action(scene,'apply')}>이 씬에 결과 적용</button></>}
            <span role="status">{({preparing:'준비 자산 확인',prepared:'준비 완료',queued:'작업 대기',rendering:'렌더링',verifying:'영상 검증',complete:'완료',failed:'실패',canceled:'취소',preparation_required:'준비 필요'} as Record<string,string>)[editor.native.jobs[scene]?.state]||''}</span>
            {editor.native.jobs[scene]?.error&&<span role="alert">{editor.native.jobs[scene].error}</span>}
            {editor.native.jobs[scene]?.missing?.map((m:any,i:number)=><span key={i}>{m.asset}: {m.prepare||m.reason}</span>)}
    </div>}
    <button type="button" aria-haspopup="dialog" aria-label={ui('씬 {scene} 영상 생성', {scene})}
        className="my-1 mr-1 rounded border border-violet-400/45 bg-violet-950/30 px-2 py-1 text-xs font-semibold text-violet-200 hover:bg-violet-900/45 disabled:opacity-40"
        disabled={!imageUrl} onClick={event => { event.stopPropagation(); setVideoOpen(true) }}>{ui('영상 생성')}</button>
    {videoOpen && <StdSceneVideoGenerationDialog key={editor.projectId + ':' + scene} projectId={editor.projectId} scene={scene}
        imageUrl={imageUrl} prompt={videoPrompt} sceneSeconds={sceneSeconds} aspect={aspect} headers={editor.headers} locale={editor.locale}
        onClose={() => setVideoOpen(false)} />}
    <button type="button" aria-haspopup="dialog" aria-label={ui('씬 {scene} 얼굴 표정', {scene})}
        className="my-1 rounded border border-violet-400/45 bg-violet-950/30 px-2 py-1 text-xs font-semibold text-violet-200 hover:bg-violet-900/45 disabled:opacity-40"
        disabled={!editor.loaded || editor.saving || !sceneSeconds || !imageUrl} onClick={event => { event.stopPropagation(); setFaceOpen(true) }}>
        {ui('얼굴 표정')}{cues.length > 0 && ' · ' + ui('표정 {count}개', { count: cues.length })}
        <StdSceneAeRevisionDots count={counts?.face} locale={editor.locale} />
    </button>
    {(Object.keys(faceMotionLabels) as FaceMotionId[]).map(mode => {
        const count = effectDirections.find(direction => direction.id === mode)?.face_motion?.length || 0
        return <button type="button" key={mode} aria-haspopup="dialog" aria-label={ui('씬 {scene} {effect}', { scene, effect: ui(faceMotionLabels[mode]) })}
            className="my-1 ml-1 rounded border border-violet-400/45 bg-violet-950/30 px-2 py-1 text-xs font-semibold text-violet-200 hover:bg-violet-900/45 disabled:opacity-40"
            disabled={!editor.loaded || editor.saving || !sceneSeconds || !imageUrl} onClick={event => { event.stopPropagation(); setMotionOpen(mode) }}>
            {ui(faceMotionLabels[mode])}{count > 0 && ' · ' + ui('구간 {count}개', { count })}
            <StdSceneAeRevisionDots count={counts?.presets[mode]} locale={editor.locale} />
        </button>
    })}
    <button type="button" className={toolButton} disabled={fieldsDisabled || typographyItems.length >= 12}
        aria-controls={panelId + 'typography'} onClick={() => addTypography('effect')}>
        {ui('효과 글자 추가')}<StdSceneAeRevisionDots count={counts?.effectText} locale={editor.locale} /></button>
    <button type="button" className={toolButton} disabled={fieldsDisabled || typographyItems.length >= 12 || (sceneSeconds != null && sceneSeconds < 3 / (fps === 30 ? 30 : 24) - 1e-7)}
        aria-controls={panelId + 'typography'} onClick={() => addTypography('point_caption')}>
        {ui('포인트 자막 추가')}<StdSceneAeRevisionDots count={counts?.pointCaption} locale={editor.locale} /></button>
    <button type="button" className={toolButton} aria-expanded={panel === 'whip'} aria-controls={panelId + 'whip'}
        disabled={fieldsDisabled || !imageUrl} onClick={() => showPanel(panel === 'whip' ? null : 'whip')}>
        {ui('빠른 화면 이동')}<StdSceneAeRevisionDots count={counts?.whip} locale={editor.locale} /></button>
    <button type="button" className={toolButton} aria-expanded={panel === 'bubble'} aria-controls={panelId + 'bubble'}
        disabled={fieldsDisabled || !lines.length} onClick={() => showPanel(panel === 'bubble' ? null : 'bubble')}>
        {ui('말풍선 · 대사 선택')}<StdSceneAeRevisionDots count={counts?.bubble} locale={editor.locale} /></button>
    <button type="button" className={toolButton} aria-haspopup="dialog" disabled={fieldsDisabled || !lines.length} onClick={() => setBubbleLayoutOpen(true)}>{ui('말풍선 이동·크기')}</button>
    {typographyItems.length > 0 && panel !== 'typography' && <select aria-label={ui('저장된 글자·자막 편집')}
        className="max-w-48 rounded border border-white/15 bg-[#171d26] px-1 py-1 text-xs text-white" value="" disabled={fieldsDisabled}
        onChange={event => selectTypography(Number(event.currentTarget.value))}>
        <option value="">{ui('글자·자막 {count}개', {count:typographyItems.length})}</option>
        {typographyItems.map((item,index) => <option key={index} value={index}>{ui(item.kind === 'point_caption' ? '포인트 자막' : '효과 글자')} · {item.text || ui('새 자막')}</option>)}
    </select>}
    </div>
    {motionOpen && sceneSeconds && <StdFaceMotionDialog key={motionOpen} mode={motionOpen} project={editor.projectId} headers={editor.headers} scene={scene}
        seconds={sceneSeconds} locale={editor.locale} lines={lines} value={motionCues}
        onSave={value => faceMotionSetting(value) === faceMotionSetting(motionCues) ? Promise.resolve() : saveFaceMotion(scene, motionOpen, value)}
        onClose={() => setMotionOpen(null)} />}
    {faceOpen && sceneSeconds && <StdFaceExpressionDialog project={editor.projectId} headers={editor.headers} scene={scene}
        seconds={sceneSeconds} fps={fps === 30 ? 30 : 24} locale={editor.locale} value={cues}
        speakers={[...new Set(lines.map(line => line.speaker.trim()).filter(Boolean))]}
        onSave={value => JSON.stringify(value) === JSON.stringify(cues) ? Promise.resolve() : saveFace(scene, value)}
        onClose={() => setFaceOpen(false)} />}
    <details className="my-1 rounded-md border border-cyan-500/30 bg-[#111923] px-2 py-1.5 text-xs text-slate-200"
        onClick={event => event.stopPropagation()} onToggle={event => setExpanded(event.currentTarget.open)}>
        <summary className="cursor-pointer text-cyan-200">
            {ui('AE 연출 지침')}<StdSceneAeRevisionDots count={counts?.total} locale={editor.locale} />
            {draft ? ' · ' + ui('저장 전') : stored || selectedChanged || zoomChanged ? ' · ' + ui('작업 요청 전') : ''}
            {job?.state === 'queued' ? ' · ' + ui('작업 대기') : running ? ' · ' + ui('작업 중') :
                job?.state === 'processing' ? ' · ' + ui('워커 응답 대기') : job?.state === 'failed' ? ' · ' + ui('작업 오류') : job?.state === 'ready' && !pendingChanges ? ' · ' + ui('재생 가능') : ''}
            {running && activity && ' · ' + (activityEffects[0] || activityAction)}
        </summary>
        <label className="mt-2 block text-slate-300">{ui('씬 {scene} AE 지침', {scene})}
            <StdSceneAeRevisionDots count={counts?.direction} locale={editor.locale} />
            <textarea className="mt-1 block w-full rounded border border-white/15 bg-[#10131a] p-2 text-white"
                rows={3} maxLength={3000} disabled={!editor.loaded || editor.saving}
                placeholder={ui('효과 종류, 적용 위치, 시작 시점과 지속시간을 적어 주세요.')}
                value={draft?.direction ?? saved} onChange={event => editor.edit(scene, event.target.value, saved)} />
        </label>
        {productionNotes?.transition_text&&<label className="mt-2 block text-slate-300">화면전환·카메라 적용값
            <textarea aria-label={`씬 ${scene} 화면전환·카메라 적용값`} readOnly rows={4} value={productionNotes.transition_text} className="mt-1 block w-full rounded border border-white/15 bg-[#10131a] p-2 text-white"/>
        </label>}
        {productionNotes?.timing_text&&<label className="mt-2 block text-slate-300">대사·성우·시간표
            <textarea aria-label={`씬 ${scene} 대사·성우·시간표`} readOnly rows={6} value={productionNotes.timing_text} className="mt-1 block w-full rounded border border-white/15 bg-[#10131a] p-2 text-white"/>
        </label>}
        {productionNotes?.source_text&&<label className="mt-2 block text-slate-300">적용 소스·검수 메모
            <textarea aria-label={`씬 ${scene} 적용 소스·검수 메모`} readOnly rows={4} value={productionNotes.source_text} className="mt-1 block w-full rounded border border-white/15 bg-[#10131a] p-2 text-white"/>
        </label>}
    </details>
    <div className="text-xs text-slate-200" onClick={event => event.stopPropagation()}>
        {panel === 'whip' && <div id={panelId + 'whip'}><StdSceneWhipEditor key={whipZoom} locale={editor.locale} imageUrl={imageUrl} aspect={aspect} fps={fps} revisionCount={counts?.whip}
            value={whip} zoomEnd={whipZoom}
            disabled={fieldsDisabled} onChange={value => editor.editWhipPan(scene,value)} /></div>}
        {panel === 'bubble' && lines.length > 0 && <div id={panelId + 'bubble'}><StdSceneBubblePicker locale={editor.locale} lines={lines} imageUrl={imageUrl} revisionCount={counts?.bubble}
            choices={draft?.bubble_choices ?? stored?.bubble_choices ?? job?.bubble_choices ?? []} disabled={!editor.loaded || editor.saving}
            onChange={choices => editor.editBubbles(scene, choices)} /></div>}
        {panel === 'typography' && <div id={panelId + 'typography'}><StdSceneTypographyEditor locale={editor.locale} imageUrl={imageUrl} aspect={aspect} fps={fps} sceneSeconds={sceneSeconds} sourceFit={sourceFit} revisionCounts={counts}
            items={typographyItems} disabled={!editor.loaded || editor.saving}
            hideActions selectedIndex={typographySelection} onSelectionChange={setTypographySelection}
            onChange={items => editor.editEffectTexts(scene,items)} captionDefaults={captionDefaults}
            onCaptionSelect={index => editor.selectCaption(scene,index)} /></div>}
        {running && activity && <p role="status" className="my-1 text-cyan-100">
            {ui('씬 {scene}', {scene})} · {activityAction}{activityEffects.length > 0 && ' · ' + activityEffects.join(' · ')}
            <span aria-hidden="true" className="ml-1 inline-flex gap-1">{[0, 1, 2].map(i => <span key={i} className="size-1 rounded-full bg-cyan-300 motion-safe:animate-bounce" style={{ animationDelay: (i * 150) + 'ms' }} />)}</span>
        </p>}
        {editor.offline && <p role="status" className="mt-1 text-amber-200">{ui('작업 상태 연결을 다시 시도하고 있습니다.')}</p>}
        {conflicting && <p role="alert" className="mt-1 text-amber-200">{ui('다른 편집에서 이 씬을 변경했습니다.')} <button type="button" className="underline" onClick={() => editor.discardLocalDraft(scene)}>{ui('이 씬의 입력을 취소하고 최신 지침 열기')}</button></p>}
        {(expanded || panel || pendingChanges || job) && <div className="mt-2 flex flex-wrap items-center gap-2">
            {panel && <button type="button" className="rounded border border-white/15 px-2 py-1" onClick={() => showPanel(null)}>{ui('편집 영역 닫기')}</button>}
            <button type="button" className="rounded bg-cyan-800 px-2 py-1 text-white disabled:opacity-40"
                disabled={!draft || conflicting || !editor.loaded || editor.offline || editor.saving || editor.requesting.has(scene) || cameraSaving} onClick={() => void editor.saveScene(scene)}>{ui('작업저장')}</button>
            {job?.clip && <button type="button" className="rounded bg-slate-700 px-2 py-1" disabled={busy}
                onClick={() => void open()}>{ui(player?.clip === job.clip ? '클립 닫기' : job.clip === job.id && !pendingChanges ? 'AE 결과 재생' : '이전 결과 재생')}</button>}
        </div>}
        {job?.error && <p className="mt-2 text-amber-200">{sceneEffectNotice(editor.locale,job.error)}</p>}
        {job?.state === 'ready' && job.effects.length > 0 && <p className="mt-2 text-cyan-100">{job.effects.map(effect => sceneEffectActivity(editor.locale,effect)).join(' · ')}</p>}
        {job?.state === 'ready' && job.notes.map(note => <p key={note} className="mt-1 text-amber-200">{note === '이전 제작에서 사용이 허용된 동일 원화입니다. 기존 판정은 기록에 보존합니다.' ? ui(note) : note}</p>)}
        {error && <p role="alert" className="mt-2 text-amber-200">{sceneEffectNotice(editor.locale,error)}</p>}
        {player && (player.clip === job?.clip || player.clip === 'native:'+scene) && <video key={player.clip} className={`mt-2 ${aspect === '9:16' ? 'aspect-[9/16] max-h-[70vh] w-auto max-w-full' : 'aspect-video w-full max-w-xl'} rounded bg-black`}
            controls autoPlay playsInline src={player.url} aria-label={player.clip.startsWith('native:')?'씬 Motion 결과 영상':ui('{scene}씬 AE 결과 영상', {scene})} />}
    </div></StdSceneEditorPreviewScope>
}
