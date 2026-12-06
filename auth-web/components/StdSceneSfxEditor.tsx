'use client'

import type { SupportedLocale } from '@/lib/i18n'
import { stdUiText } from '@/lib/stdUiText'
import { useEffect, useMemo, useRef, useState } from 'react'
import { generatedSfxForScene } from '@/lib/stdGeneratedSfxDisplay'
import { storedProductionSounds, productionSoundSelection } from '@/lib/stdSceneProductionFields'
import { productionAssetUrl } from '@/lib/stdProductionArchive'

type SfxResult = {
    asset_id: string; prompt: string; url: string; duration_seconds: number; requested_duration_seconds: number
    file_name: string; asset: { id: string; project_id: string }; created_at: string
}
type SceneSfx = {
    scene: number; can_generate: boolean; result: SfxResult | null
    request: { state: 'processing' | 'failed'; prompt: string; duration_seconds: number; retryable?: boolean
        can_regenerate?: boolean; retry_id?: string; error?: string } | null
}

function withPlayingResult(previous: SceneSfx | null, next: SceneSfx) {
    return previous?.result && previous.result.asset_id === next.result?.asset_id ? { ...next, result: previous.result } : next
}

export default function StdSceneSfxEditor({ project, scene, number, sceneSeconds, existingAssets, headers, onRegistered, grouped = false, workVersion = 0, onUnsaved, onWorkSaved, requesting = false, locale='ko' }: {
    project: { id: string }; scene: unknown; number: number; sceneSeconds?: number
    existingAssets?: ReadonlySet<string>; grouped?: boolean; workVersion?: number; onUnsaved?: (number: number, value: boolean) => void; locale?: SupportedLocale
    headers: Record<string, string>; onRegistered: (asset: SfxResult['asset']) => void
    onWorkSaved?: (number: number, saved: boolean) => void; requesting?: boolean
}) {
    const ui = stdUiText.bind(null, locale)
    const endpoint = '/api/std/projects/' + encodeURIComponent(project.id) + '/scene-sfx?scene=' + number
    const workEndpoint = '/api/std/projects/' + encodeURIComponent(project.id) + '/scene-work?scene=' + number
    const [draft, setDraft] = useState<{ revision: string; prompt: string; duration_seconds: number } | null>(null)
    const [open, setOpen] = useState(false)
    const [state, setState] = useState<SceneSfx | null>(null)
    const [promptInput, setPromptInput] = useState<string | null>(null)
    const [lengthInput, setLengthInput] = useState<string | null>(null)
    const [sourceIndex,setSourceIndex]=useState(0)
    const savedSources=useMemo(()=>storedProductionSounds(scene),[scene])
    const selectedSource=productionSoundSelection(savedSources,sourceIndex)
    const [badLength, setBadLength] = useState(false)
    const [posting, setPosting] = useState(false)
    const post = useRef<AbortController | null>(null)
    const [readError, setReadError] = useState('')
    const [postError, setPostError] = useState('')
    const [audioError, setAudioError] = useState(false)
    const [readVersion, setReadVersion] = useState(0)
    const renewAudio = useRef(true)
    const added = useRef('')
    const lastResult = state?.result
    const pending = state?.request?.state === 'processing'
    const suggestion = useMemo<string>(() => {
        if (!open) return ''
        const cues = generatedSfxForScene(project, scene, number)
        return cues.length === 1 ? cues[0].prompt : ''
    }, [open, project, scene, number])
    const maxSeconds = sceneSeconds && Number.isFinite(sceneSeconds) && sceneSeconds > 0
        ? Math.min(30, Math.max(.01, Math.floor(sceneSeconds * 100 + 1e-7) / 100)) : 30
    const defaultSeconds = Math.min(3, maxSeconds)
    const saved = draft ?? state?.request ?? lastResult
    const prompt = promptInput ?? draft?.prompt ?? selectedSource?.prompt ?? saved?.prompt ?? suggestion
    const duration = lengthInput ?? String(draft?.duration_seconds ?? (selectedSource?.duration_seconds?Math.min(maxSeconds,selectedSource.duration_seconds):undefined) ?? state?.request?.duration_seconds ?? lastResult?.requested_duration_seconds ?? defaultSeconds)
    const normalized = prompt.trim().normalize('NFC')
    const seconds = duration.trim() ? Number(duration) : defaultSeconds
    const validSeconds = !badLength && Number.isFinite(seconds) && seconds >= .01 && seconds <= maxSeconds
    const sameResult = Boolean(lastResult && lastResult.prompt === normalized && lastResult.requested_duration_seconds === seconds)
    const sameFailure = state?.request?.state === 'failed' && state.request.prompt === normalized && state.request.duration_seconds === seconds
    const retryId = sameFailure && state.request?.can_regenerate ? state.request.retry_id : undefined
    const blockedRetry = sameFailure && state?.request?.retryable === false && !retryId
    const working = posting || pending || requesting
    const canGenerate = state?.can_generate && !working && !readError && normalized && validSeconds && !sameResult && !blockedRetry

    const unsaved = grouped && (posting || (promptInput !== null || lengthInput !== null)
        && (normalized !== saved?.prompt || seconds !== (draft?.duration_seconds ?? state?.request?.duration_seconds ?? lastResult?.requested_duration_seconds)))
    useEffect(() => {
        if (unsaved) onUnsaved?.(number, true)
        return () => { if (unsaved) onUnsaved?.(number, false) }
    }, [number, onUnsaved, unsaved])

    useEffect(() => () => post.current?.abort(), [endpoint])
    useEffect(() => {
        if (!lastResult?.asset || existingAssets?.has(lastResult.asset.id) || added.current === lastResult.asset.id) return
        added.current = lastResult.asset.id
        onRegistered(lastResult.asset)
    }, [lastResult, existingAssets, onRegistered])
    useEffect(() => {
        if (!open || posting) return
        const controller = new AbortController()
        let timer: ReturnType<typeof setTimeout>
        let polling = false
        const read = async () => {
            try {
                const response = await fetch(endpoint, { headers, cache: 'no-store', signal: controller.signal })
                const data = await response.json()
                if (!response.ok || data.scene !== number || typeof data.can_generate !== 'boolean') throw Error(data.error || '효과음 상태를 불러오지 못했습니다.')
                if (controller.signal.aborted) return
                if (grouped) {
                    const savedResponse = await fetch(workEndpoint, { headers, cache: 'no-store', signal: controller.signal })
                    const savedWork = await savedResponse.json()
                    if (!savedResponse.ok) throw Error(savedWork.error || '저장한 효과음을 읽지 못했습니다.')
                    if (controller.signal.aborted) return
                    setDraft(savedWork.draft)
                }
                const next = data as SceneSfx
                // Polling a new request must not restart an earlier recording that is playing.
                const refreshUrl = renewAudio.current
                renewAudio.current = false
                setState(previous => refreshUrl ? next : withPlayingResult(previous, next))
                setReadError('')
                if (next.request?.state === 'processing') {
                    polling = true
                    timer = setTimeout(() => void read(), 2500)
                }
            } catch (error) {
                if (controller.signal.aborted) return
                setReadError(error instanceof Error ? error.message : '효과음 상태를 불러오지 못했습니다.')
                if (polling) timer = setTimeout(() => void read(), 5000)
            }
        }
        void read()
        return () => { controller.abort(); clearTimeout(timer) }
    }, [open, posting, endpoint, number, headers, readVersion, grouped, workEndpoint, workVersion])

    const generate = async () => {
        if (post.current || !canGenerate) return
        const controller = new AbortController()
        post.current = controller
        setPosting(true); setPostError(''); setReadError('')
        try {
            const response = await fetch(endpoint, { method: 'POST', headers, signal: controller.signal,
                body: JSON.stringify({ prompt: normalized, duration_seconds: seconds, ...(retryId && { retry_id: retryId }) }) })
            const data = await response.json()
            if (controller.signal.aborted) return
            if (data.scene === number && typeof data.can_generate === 'boolean') setState(previous => withPlayingResult(previous, data))
            if (!response.ok) throw Error(data.request?.error || data.error || '효과음을 생성하지 못했습니다.')
            if (data.result?.prompt === normalized && data.result.requested_duration_seconds === seconds) {
                setPromptInput(null); setLengthInput(null)
            }
            setAudioError(false)
        } catch (error) {
            if (!controller.signal.aborted) setPostError(error instanceof Error ? error.message : '생성 요청을 확인하지 못했습니다.')
        } finally {
            if (!controller.signal.aborted) { post.current = null; setPosting(false) }
        }
    }
    const saveDraft = async (clear = false) => {
        if (post.current || !state?.can_generate || readError || (!clear && (!normalized || !validSeconds))) return
        const controller = new AbortController()
        post.current = controller
        setPosting(true); setPostError('')
        try {
            const response = await fetch(workEndpoint, { method: 'PUT', headers, signal: controller.signal,
                body: JSON.stringify({ base: draft?.revision ?? null, clear, prompt: normalized,
                    duration_seconds: seconds, ...(retryId && { retry_id: retryId }) }) })
            const data = await response.json()
            if (!response.ok) throw Error(data.error || '효과음 작업을 저장하지 못했습니다.')
            setDraft(data.draft); setPromptInput(null); setLengthInput(null)
            onWorkSaved?.(number, Boolean(data.draft))
        } catch (error) {
            if (!controller.signal.aborted) setPostError(error instanceof Error ? error.message : '효과음 작업 저장 실패')
        } finally {
            if (!controller.signal.aborted) { post.current = null; setPosting(false) }
        }
    }
    const reload = () => { renewAudio.current = true; setAudioError(false); setReadVersion(version => version + 1) }
    const actionError = postError || (state?.request?.state === 'failed' ? state.request.error || '효과음을 생성하지 못했습니다.' : '')
    return <details onToggle={event => {
        if (event.currentTarget.open) renewAudio.current = true
        setOpen(event.currentTarget.open)
    }} onClick={event => event.stopPropagation()}
        className="my-1 rounded-md border border-violet-500/30 bg-[#151723] px-2 py-1.5 text-xs text-slate-200">
        <summary aria-label={ui('씬 {n} 효과음 생성',{n:number})} className="cursor-pointer text-violet-200">
            {ui('효과음 생성')}{grouped && draft && ' · ' + ui('작업저장 완료')}{working ? ' · '+ui(grouped && posting ? '저장 중' : '생성 중') : state?.request?.state === 'failed' ? ' · '+ui('생성 실패') : lastResult || (!state && existingAssets?.size) ? ' · '+ui('재생 가능') : ''}
        </summary>
        {open && <div className="mt-2 space-y-2">
            {savedSources.length>0&&<>
                <label className="block">저장된 효과음 소스
                    <select aria-label={`씬 ${number} 저장된 효과음 소스`} value={sourceIndex} onChange={event=>{
                        const index=Number(event.target.value),source=productionSoundSelection(savedSources,index)
                        setSourceIndex(index);setPromptInput(source?.prompt??'');setPostError('')
                        if(source?.duration_seconds)setLengthInput(String(Math.min(maxSeconds,source.duration_seconds)))
                    }} className="mt-1 block w-full rounded border border-white/15 bg-[#10131a] p-2 text-white">
                        {savedSources.map((source,index)=><option key={index} value={index}>{source.status} · {source.name}</option>)}
                    </select>
                </label>
                <label className="block">생성 모델·설정·적용 시간·음량
                    <textarea aria-label={`씬 ${number} 효과음 생성·배치 설정`} readOnly rows={4} value={[selectedSource?.model,selectedSource?.settings_text].filter(Boolean).join('\n')} className="mt-1 block w-full rounded border border-white/15 bg-[#10131a] p-2 text-white"/>
                </label>
                {productionAssetUrl(project.id,selectedSource?.asset_id)&&<audio key={selectedSource!.asset_id} aria-label={`씬 ${number} 저장된 효과음 원음 재생`} controls preload="none" src={productionAssetUrl(project.id,selectedSource!.asset_id)!} className="h-8 w-full"/>}
            </>}
            <label className="block">{ui('효과음 프롬프트')}
                <textarea aria-label={ui('씬 {n} 효과음 프롬프트',{n:number})} rows={2} maxLength={2000} value={prompt}
                    disabled={!state?.can_generate || working} onChange={event => { setPromptInput(event.currentTarget.value); setPostError('') }}
                    placeholder={ui('예: 돌에 금이 가며 낮게 울리고 작은 파편이 바닥에 떨어지는 소리')}
                    className="mt-1 block w-full rounded border border-white/15 bg-[#10131a] p-2 text-white placeholder:text-slate-500 disabled:opacity-60" />
            </label>
            <div className="flex flex-wrap items-end gap-x-3 gap-y-1">
                <label>{ui('길이(초)')}<input type="number" aria-label={ui('씬 {n} 효과음 길이(초)',{n:number})} min={.01} max={maxSeconds} step=".01"
                    placeholder={String(defaultSeconds)} onBlur={() => { if (!badLength && !duration.trim()) setLengthInput(String(defaultSeconds)) }}
                    value={duration} disabled={!state?.can_generate || working} onChange={event => {
                        setLengthInput(event.currentTarget.value); setBadLength(event.currentTarget.validity.badInput); setPostError('')
                    }}
                    className="mt-1 block h-8 w-20 rounded border border-white/15 bg-[#10131a] px-2 text-white" /></label>
                <button type="button" disabled={grouped ? !state?.can_generate || working || !!readError || !normalized || !validSeconds || sameResult || blockedRetry : !canGenerate}
                    onClick={() => void (grouped ? saveDraft() : generate())} className="min-h-8 rounded bg-violet-700 px-3 font-semibold text-white hover:bg-violet-600 disabled:bg-slate-700 disabled:text-slate-400">
                    {ui(grouped ? (posting ? '저장 중' : '작업저장') : working ? '효과음 생성 중…' : sameResult ? '생성 완료' : blockedRetry ? '같은 요청 보류'
                        : retryId ? '효과음 1개 다시 생성' : sameFailure ? '효과음 다시 생성' : '효과음 1개 생성')}
                </button>
                {grouped && draft && <button type="button" disabled={working || !state?.can_generate}
                    onClick={() => void saveDraft(true)} className="px-2 py-1 underline">{ui('저장한 효과음 제외')}</button>}
            </div>
            {!validSeconds && <p role="alert" className="text-amber-200">{ui('길이를 0.01~{max}초 사이로 입력해 주세요.',{max:maxSeconds})}</p>}
            {!state && !readError && <p role="status">{ui('효과음 상태를 불러오는 중…')}</p>}
            {state?.can_generate === false && <p className="text-slate-400">{ui('이 프로젝트에서는 저장된 효과음을 들을 수 있습니다.')}</p>}
            {(pending || (!grouped && posting)) && <p role="status" className="text-violet-200">{ui('효과음 1개를 생성하고 있습니다.')}</p>}
            {!!actionError && !working && (!sameResult || !!postError) && <p role="alert" className="text-amber-200">{ui(actionError)}</p>}
            {blockedRetry && !readError && <button type="button" className="text-violet-200 underline" onClick={reload}>{ui('생성 상태 다시 확인')}</button>}
            {readError && <p role="alert" className="text-amber-200">{ui(readError)} <button type="button" className="underline" onClick={reload}>{ui('상태 다시 확인')}</button></p>}
            {lastResult && <div className="rounded border border-white/10 bg-black/20 p-2">
                <p className="text-violet-200">{ui(state?.request || posting ? '이전 생성 결과' : '생성된 효과음')} · {ui('{seconds}초',{seconds:Number(lastResult.duration_seconds.toFixed(2))})}</p>
                <p className="mt-1 break-words text-slate-300">{lastResult.prompt}</p>
                <audio key={lastResult.asset_id + ':' + readVersion} aria-label={ui('씬 {n} 생성 효과음 재생',{n:number})} src={lastResult.url} controls preload="metadata"
                    className="mt-2 h-8 w-full" onCanPlay={() => setAudioError(false)} onError={() => setAudioError(true)} />
                {audioError && <p role="alert" className="mt-1 text-amber-200">{ui('효과음 파일을 불러오지 못했습니다.')} <button type="button" className="underline" onClick={reload}>{ui('재생 주소 새로고침')}</button></p>}
            </div>}
        </div>}
    </details>
}
