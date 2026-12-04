'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Check, ChevronDown, Clapperboard, Clock3, Film, ImageIcon, Loader2, Save, ShieldCheck, X } from 'lucide-react'
import type { SupportedLocale } from '@/lib/i18n'
import { createSceneEffectUi } from '@/lib/stdSceneEffectUi'

type Draft = { version: 1; source: string; prompt: string; duration: number; aspect: string; camera: string; instructions?: string; reference_asset_ids?:string[] }
type Props = {
    projectId: string
    scene: number
    imageUrl?: string | null
    prompt?: string
    sceneSeconds?: number
    aspect?: string
    headers: Record<string, string>
    locale?: SupportedLocale
    onClose: () => void
}

const field = 'mt-2 w-full rounded-xl border border-white/10 bg-[#10151e] px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-400/15'
const stages = [
    { icon: Clock3, title: '요청 접수', detail: '원화와 프롬프트 확인' },
    { icon: Clapperboard, title: '영상 생성', detail: 'Flow에서 생성·다운로드' },
    { icon: ShieldCheck, title: '결과 검토', detail: '동작·인물·영상 규격 확인' },
    { icon: Film, title: '씬에 연결', detail: '유저웹 저장 및 재생 확인' },
] as const

// The durable Flow queue owns generation, download, review and registration.
export default function StdSceneVideoGenerationDialog(props: Props) {
    const ui = createSceneEffectUi(props.locale)
    const id = useId()
    const dialog = useRef<HTMLDialogElement>(null)
    const [prompt, setPrompt] = useState((props.prompt || '').slice(0, 6000))
    const [instructions, setInstructions] = useState('')
    const [duration, setDuration] = useState(5)
    const [aspect, setAspect] = useState(['16:9', '9:16', '1:1'].includes(props.aspect || '') ? props.aspect! : '16:9')
    const [camera, setCamera] = useState('fixed')
    const [saved, setSaved] = useState('')
    const [notice, setNotice] = useState('')
    const [storageUnavailable, setStorageUnavailable] = useState(false)
    const [source, setSource] = useState('')
    const [sourceError, setSourceError] = useState(false)
    const [sourceMessage,setSourceMessage]=useState('')
    const [submitting, setSubmitting] = useState(false)
    const [submitError, setSubmitError] = useState('')
    const [canonicalSource, setCanonicalSource] = useState('')
    const [references,setReferences]=useState<{id:string;label:string}[]>([])
    const [referenceIds,setReferenceIds]=useState<string[]>([])
    const [referenceError,setReferenceError]=useState('')
    const cachedSource = true
    const requestImageUrl = cachedSource ? canonicalSource : props.imageUrl || ''
    const storageKey = `air:scene-video-draft:v1:${props.projectId}:${props.scene}`
    const headerKey = JSON.stringify(props.headers)
    const draft: Draft = { version: 1, source: requestImageUrl, prompt, duration, aspect, camera, instructions,reference_asset_ids:referenceIds }
    const snapshot = JSON.stringify(draft)
    const dirty = snapshot !== saved

    useEffect(()=>{
        const controller=new AbortController()
        fetch(`/api/std/projects/${encodeURIComponent(props.projectId)}/scene-video?references=1&scene=${props.scene}`,{headers:JSON.parse(headerKey),signal:controller.signal,cache:'no-store'})
            .then(async r=>{const data=await r.json();if(!r.ok)throw Error(data.error||'참고 이미지를 읽지 못했습니다.');if(!controller.signal.aborted)setReferences(data.references||[])})
            .catch(e=>{if(!controller.signal.aborted)setReferenceError(e.message)})
        return()=>controller.abort()
    },[props.projectId,props.scene,headerKey])

    useEffect(() => {
        const node = dialog.current
        node?.showModal()
        return () => node?.close()
    }, [])

    useEffect(() => {
        if (cachedSource && !requestImageUrl) return
        try {
            const raw = localStorage.getItem(storageKey)
            if (!raw) return
            const value = JSON.parse(raw) as Partial<Draft>
            if (value.version !== 1 || typeof value.prompt !== 'string' || value.prompt.length > 6000
                || ![5, 8, 10].includes(value.duration || 0) || !['16:9', '9:16', '1:1'].includes(value.aspect || '')
                || !['fixed', 'follow'].includes(value.camera || '')) return
            if (value.source !== requestImageUrl) {
                // Keep the wording available, but never treat it as saved against a changed source.
                setPrompt(value.prompt)
                if (typeof value.instructions === 'string') setInstructions(value.instructions.slice(0, 1200))
                setNotice('저장된 프롬프트의 기준 원화를 다시 확인하고 저장하세요.')
                return
            }
            setPrompt(value.prompt)
            if (typeof value.instructions === 'string') setInstructions(value.instructions.slice(0, 1200))
            setDuration(value.duration===10?8:value.duration!)
            if(Array.isArray(value.reference_asset_ids))setReferenceIds(value.reference_asset_ids.filter(x=>typeof x==='string').slice(0,2))
            setAspect(value.aspect!)
            setCamera(value.camera!)
            setSaved(JSON.stringify(value))
            setNotice(value.duration===10?'Flow에서는 5초·8초를 지원해 저장된 10초 요청을 8초로 표시했습니다. 확인 후 실행해 주세요.':'이 브라우저에 임시 저장한 프롬프트를 불러왔습니다.')
        } catch { setStorageUnavailable(true); setNotice('임시 저장을 사용할 수 없습니다. 프롬프트를 복사해 보관하세요.') }
    }, [storageKey, requestImageUrl, cachedSource])

    useEffect(() => {
        setCanonicalSource('')
        if (!cachedSource) return
        const controller = new AbortController()
        // Playback uses temporary blob URLs. Re-resolve and show the reviewed
        // original before submitting; a blob is neither a durable asset nor evidence.
        setSourceMessage('')
        void fetch(`/api/std/projects/${encodeURIComponent(props.projectId)}/video-source?scene=${props.scene}`,
            { headers: JSON.parse(headerKey), signal: controller.signal, cache: 'no-store' })
            .then(async response => {
                const data = await response.json()
                if (!response.ok || !data.image_url) throw Error(data.error||'원화를 불러오지 못했습니다.')
                if (!controller.signal.aborted) setCanonicalSource(data.image_url)
            }).catch(error => { if (!controller.signal.aborted) {setSourceError(true);setSourceMessage(error instanceof Error?error.message:'원화를 불러오지 못했습니다.')} })
        return () => controller.abort()
    }, [cachedSource, props.imageUrl, props.projectId, props.scene, headerKey])

    useEffect(() => {
        setSource(''); setSourceError(false)
        if (!requestImageUrl) return
        const controller = new AbortController()
        let objectUrl = ''
        let url: URL
        try { url = new URL(requestImageUrl, window.location.href) }
        catch { setSourceError(true); return }
        // Authentication stays on our own origin, never on third-party artwork URLs.
        if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/')) {
            setSource(requestImageUrl)
            return
        }
        void fetch(url.href, { headers: JSON.parse(headerKey), signal: controller.signal, redirect: 'error' })
            .then(async response => {
                if (!response.ok) throw Error('source')
                const blob = await response.blob()
                if (controller.signal.aborted) return
                objectUrl = URL.createObjectURL(blob)
                setSource(objectUrl)
            }).catch(() => { if (!controller.signal.aborted) setSourceError(true) })
        return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl) }
    }, [requestImageUrl, headerKey])

    function save() {
        if (!prompt.trim() && !instructions.trim()) { setNotice('영상으로 만들 동작을 입력하세요.'); return false }
        try {
            localStorage.setItem(storageKey, snapshot)
            setStorageUnavailable(false)
            setSaved(snapshot)
            setNotice('프롬프트를 이 브라우저에 임시 저장했습니다. 영상 생성은 실행되지 않았습니다.')
            return true
        } catch { setStorageUnavailable(true); setNotice('임시 저장을 사용할 수 없습니다. 프롬프트를 복사해 보관하세요.'); return false }
    }

    function close() {
        if (submitting) return
        if ((prompt.trim() || instructions.trim()) && dirty && !save()) return
        props.onClose()
    }

    async function generate() {
        if (submitting || !source || sourceError || !requestImageUrl || (!instructions.trim() && !prompt.trim())) return
        setSubmitting(true); setSubmitError('')
        try {
            const response = await fetch(`/api/std/projects/${encodeURIComponent(props.projectId)}/scene-video`, {
                method:'POST',headers:{...props.headers,'Content-Type':'application/json'},
                body:JSON.stringify({scene_number:props.scene,scene_seconds:props.sceneSeconds,image_url:requestImageUrl,instructions,existing_prompt:prompt,duration,aspect,camera,reference_asset_ids:referenceIds}),
            })
            const data = await response.json()
            if(!response.ok)throw Error(data.error || '영상 작업을 접수하지 못했습니다.')
            if(['failed','stale','needs_attention'].includes(data.job?.state))throw Error(data.job.error||'영상 작업 상태를 확인해 주세요.')
            try{localStorage.setItem(storageKey,snapshot)}catch{/* The durable request is already stored on the server. */}
            window.dispatchEvent(new CustomEvent('air:scene-video-requested',{detail:{projectId:props.projectId,job:data.job}}))
            props.onClose()
        }catch(error){setSubmitError(error instanceof Error?error.message:'영상 작업을 접수하지 못했습니다.')}
        finally{setSubmitting(false)}
    }

    return <dialog ref={dialog} aria-labelledby={`${id}-title`} onClick={event => event.stopPropagation()} onCancel={event => { event.preventDefault(); close() }}
        className="m-auto max-h-[92dvh] w-[min(96vw,64rem)] overflow-y-auto rounded-2xl border border-white/15 bg-[#121822] p-0 text-slate-100 shadow-2xl backdrop:bg-black/75">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-white/10 bg-[#121822] px-5 py-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
                <span className="rounded-xl border border-violet-400/20 bg-violet-400/10 p-2.5 text-violet-300"><Clapperboard size={20} aria-hidden="true" /></span>
                <div><p className="mb-0.5 text-xs text-violet-300">{ui('씬 {scene}', { scene: props.scene })} · Flow</p>
                    <h2 id={`${id}-title`} className="text-lg font-semibold">{ui('영상 생성')}</h2></div>
                <span className="hidden rounded-full border border-white/10 px-2.5 py-1 text-xs text-slate-400 sm:inline">{ui('프롬프트 + 영상클립')}</span>
            </div>
            <button type="button" aria-label={ui('영상 생성 창 닫기')} onClick={close} className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300"><X size={20} /></button>
        </header>

        <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,.85fr)_minmax(0,1.15fr)]">
            <div className="contents lg:block lg:min-w-0 lg:space-y-5">
                <section className="order-1 lg:order-none" aria-labelledby={`${id}-source`}>
                    <h3 id={`${id}-source`} className="mb-3 flex items-center gap-2 text-sm font-medium"><ImageIcon size={16} className="text-violet-300" />{ui('영상으로 만들 원화')}</h3>
                    <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-[#090d14]">
                        {source && !sourceError && <img src={source} alt={ui('씬 {scene} 영상 생성 기준 원화', { scene: props.scene })} onError={() => setSourceError(true)} className="h-full w-full object-contain" />}
                        {(!source || sourceError) && <p className="px-5 text-center text-sm text-slate-400">{ui(sourceError ? sourceMessage||'원화를 불러오지 못했습니다.' : '원화 불러오는 중…')}</p>}
                        <span className="absolute bottom-2 left-2 rounded-md bg-black/75 px-2 py-1 text-xs text-slate-200">{ui('현재 씬 원화')}</span>
                    </div>
                    <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-slate-400">
                        <span>{ui('씬 {scene}', { scene: props.scene })}</span>
                        {Number(props.sceneSeconds) > 0 && <span>{ui('씬 구간 {seconds}초', { seconds: Number(props.sceneSeconds).toFixed(2) })}</span>}
                    </div>
                </section>
                <section className="order-3 rounded-xl border border-white/10 bg-white/[0.02] p-4 lg:order-none" aria-labelledby={`${id}-flow`}>
                    <h3 id={`${id}-flow`} className="text-sm font-medium">{ui('생성 후 씬에 연결')}</h3>
                    <p className="mt-1.5 text-xs leading-5 text-slate-400">{ui('연동 후에는 실행한 작업의 진행 상태와 결과를 여기서 확인합니다.')}</p>
                    <ol className="mt-4 space-y-4" aria-label={ui('영상 작업 순서')}>
                        {stages.map(({ icon: Icon, title, detail }) => <li key={title} className="flex items-start gap-3">
                            <span className="rounded-lg border border-white/10 bg-[#19202c] p-2 text-slate-400"><Icon size={15} aria-hidden="true" /></span>
                            <div><p className="text-sm text-slate-300">{ui(title)}</p><p className="mt-0.5 text-xs leading-5 text-slate-500">{ui(detail)}</p></div>
                        </li>)}
                    </ol>
                </section>
            </div>

            <div className="order-2 min-w-0 space-y-5 lg:order-none">
                <section className="rounded-xl border border-violet-400/20 bg-violet-400/[0.06] p-4">
                    <h3 className="text-sm font-medium text-violet-100">{ui('어떤 영상으로 만들까요?')}</h3>
                    <label className="mt-3 block text-sm text-slate-300">{ui('원하는 동작 · 추가 요청')}
                        <textarea aria-label={ui('원하는 동작 · 추가 요청')} value={instructions} maxLength={1200} rows={4}
                            onChange={event=>setInstructions(event.target.value)} className={`${field} resize-y leading-6`}
                            placeholder={ui('예: 팔짱을 끼고 눈을 깜빡이게. 얼굴과 의상은 그대로 유지해 주세요.')} />
                    </label>
                    <p className="mt-3 text-xs leading-5 text-slate-400">{ui('한 번 실행하면 프롬프트 작성부터 영상클립 생성과 씬 연결까지 이어집니다.')}</p>
                </section>
                <section className="rounded-xl border border-white/10 p-4">
                    <h3 className="text-sm font-medium">{ui('참고 이미지 · 선택')}</h3>
                    <p className="mt-1 text-xs text-slate-400">{ui('얼굴·인물·소품 참고를 최대 2개 선택하세요. 첫 화면 구도는 왼쪽 원화를 사용합니다.')}</p>
                    {[0,1].map(slot=><label key={slot} className="mt-3 block text-xs text-slate-300">{ui('참고 이미지')} {slot+1}
                        <select className={field} aria-label={`${ui('참고 이미지')} ${slot+1}`} value={referenceIds[slot]||''} onChange={e=>{
                            const next=[...referenceIds];next[slot]=e.target.value;setReferenceIds(next.filter(Boolean))
                        }}><option value="">{ui('선택 안 함')}</option>{references.map(r=><option key={r.id} value={r.id} disabled={referenceIds.includes(r.id)&&referenceIds[slot]!==r.id}>{r.label}</option>)}</select>
                    </label>)}
                    {referenceError&&<p role="status" className="mt-2 text-xs text-amber-300">{referenceError}</p>}
                </section>
                <details>
                    <summary className="cursor-pointer text-sm text-slate-300">{ui('영상 프롬프트 직접 입력 · 선택')}</summary>
                    <div className="flex items-center justify-between gap-3">
                        <label htmlFor={`${id}-prompt`} className="text-sm font-medium">{ui('영상 프롬프트')}</label>
                        <span className="text-xs text-slate-500">{prompt.length.toLocaleString()} / 6,000</span>
                    </div>
                    <p id={`${id}-hint`} className="mt-2 text-sm leading-6 text-slate-400">{ui('움직일 대상과 동작, 시작과 끝의 자세를 구체적으로 적어 주세요.')}</p>
                    <textarea id={`${id}-prompt`} aria-describedby={`${id}-hint`} value={prompt} maxLength={6000} onChange={event => { setPrompt(event.target.value); setNotice('') }} rows={7}
                        placeholder={ui('예: 양팔을 천천히 들어 가슴 앞에서 팔짱을 낀 뒤, 그 자세를 유지하며 자연스럽게 눈을 깜빡인다. 얼굴과 복장, 흰 배경은 유지한다.')}
                        className={`${field} min-h-44 resize-y leading-7 placeholder:text-slate-600`} />
                </details>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <label className="text-sm text-slate-300">{ui('생성 길이')}<div className="relative"><select aria-label={ui('생성 길이')} value={duration} onChange={event => setDuration(Number(event.target.value))} className={`${field} appearance-none pr-8`}>
                        {[5, 8].map(seconds => <option key={seconds} value={seconds}>{ui('{seconds}초', { seconds })}</option>)}
                    </select><ChevronDown size={14} aria-hidden="true" className="pointer-events-none absolute right-3 top-6 text-slate-400" /></div></label>
                    <label className="text-sm text-slate-300">{ui('화면 비율')}<div className="relative"><select aria-label={ui('화면 비율')} value={aspect} onChange={event => setAspect(event.target.value)} className={`${field} appearance-none pr-8`}>
                        {['16:9', '9:16', '1:1'].map(ratio => <option key={ratio} value={ratio}>{ratio}</option>)}
                    </select><ChevronDown size={14} aria-hidden="true" className="pointer-events-none absolute right-3 top-6 text-slate-400" /></div></label>
                    <label className="col-span-2 text-sm text-slate-300 sm:col-span-1">{ui('카메라')}<div className="relative"><select aria-label={ui('영상 카메라')} value={camera} onChange={event => setCamera(event.target.value)} className={`${field} appearance-none pr-8`}>
                        <option value="fixed">{ui('고정')}</option><option value="follow">{ui('프롬프트 따름')}</option>
                    </select><ChevronDown size={14} aria-hidden="true" className="pointer-events-none absolute right-3 top-6 text-slate-400" /></div></label>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-2 rounded-xl border border-white/5 bg-[#171f2a] px-3 py-3 text-xs text-slate-300">
                    {['원화의 인물·그림체 유지', '대사·음악 없음', '결과 검토 후 연결'].map(label => <span key={label} className="inline-flex items-center gap-1.5"><Check size={13} aria-hidden="true" className="text-violet-300" />{ui(label)}</span>)}
                </div>
                <section className="rounded-xl border border-violet-400/20 bg-violet-400/[0.06] p-4" aria-labelledby={`${id}-status`}>
                    <div className="flex items-center justify-between gap-2"><h3 id={`${id}-status`} className="text-sm font-medium">{ui('영상 작업 상태')}</h3>
                        <span className="rounded-full bg-violet-400/10 px-2.5 py-1 text-xs text-violet-200">{ui(submitting?'요청 접수 중…':'실행 준비')}</span></div>
                    <p className="mt-3 text-sm leading-6 text-slate-400">{ui('접수되면 이 창이 닫힙니다. 작업 완료 시 화면 오른쪽 아래에 알림이 표시됩니다.')}</p>
                    <p className="mt-2 text-xs leading-5 text-slate-500">{ui('패널 구성 오른쪽의 새로고침을 누르면 이 씬의 영상클립만 다시 불러옵니다.')}</p>
                </section>
                {submitError&&<p role="alert" className="text-sm text-amber-200">{ui(submitError)}</p>}
                {notice && <p role="status" aria-live="polite" className="text-sm leading-6 text-violet-200">{ui(notice)}</p>}
                {storageUnavailable && <button type="button" onClick={props.onClose} className="text-sm text-slate-300 underline underline-offset-4">{ui('저장 없이 닫기')}</button>}
            </div>
        </div>

        <footer className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-[#121822] px-5 py-4 sm:px-6">
            <p className="hidden text-xs leading-5 text-slate-500 sm:block">{ui('기존 원화와 확정 음성은 유지됩니다.')}</p>
            <div className="grid w-full grid-cols-2 items-center gap-2 sm:flex sm:w-auto">
                <button type="button" aria-label={ui('프롬프트 임시 저장')} onClick={save} disabled={(!prompt.trim() && !instructions.trim()) || !dirty} className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 px-3 py-2.5 text-sm text-slate-200 hover:bg-white/5 disabled:opacity-40"><Save size={15} className="shrink-0" aria-hidden="true" />{ui('임시 저장')}</button>
                <button type="button" onClick={()=>void generate()} disabled={submitting||!source||sourceError||!requestImageUrl||(!instructions.trim()&&!prompt.trim())} aria-describedby={`${id}-status`} className="inline-flex items-center justify-center gap-2 rounded-lg border border-violet-400/30 bg-violet-600 px-3 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-40">{submitting?<Loader2 size={15} className="animate-spin"/>:<Clapperboard size={15} className="shrink-0" aria-hidden="true"/>}{ui(submitting?'요청 접수 중…':'영상 생성 실행')}</button>
            </div>
        </footer>
    </dialog>
}
