'use client'

import { useEffect, useRef, useState } from 'react'
import { Upload, X } from 'lucide-react'
import StdWuxiaClipEditor from './StdWuxiaClipEditor'

type ClipProps = {
    project: any
    sceneNumber: number
    sceneTitle?: string
    subtitles: any[]
    headers: Record<string, string>
    wuxia: boolean
    completedDelivery?: boolean
    silentDuration?: number
    onStateClips: (payload: any, assets: any[], updatedAt: string) => void
    onUpload: (file: File) => Promise<'synced' | false>
    onApplied: () => void
    onClose: () => void
}

export default function StdSceneClipDialog(props: ClipProps) {
    const dialog = useRef<HTMLDialogElement>(null)
    const [busy, setBusy] = useState(false)
    const [file, setFile] = useState<File | null>(null)
    const [url, setUrl] = useState('')
    const [ready, setReady] = useState(false)
    const [error, setError] = useState('')
    useEffect(() => {
        const node = dialog.current
        node?.showModal()
        return () => node?.close()
    }, [])
    useEffect(() => {
        const source = file ? URL.createObjectURL(file) : ''
        setUrl(source)
        setReady(false)
        return () => { if (source) URL.revokeObjectURL(source) }
    }, [file])

    function choose(next?: File) {
        if (busy || !next) return
        setError('')
        setReady(false)
        if (!['video/mp4','video/webm','video/quicktime'].includes(next.type) && !/\.(mp4|webm|mov)$/i.test(next.name)) {
            setFile(null)
            setError('MP4, WebM 또는 MOV 영상 파일을 선택하세요.')
            return
        }
        setFile(next)
    }
    async function save() {
        if (!file || !ready || busy) return
        setBusy(true)
        try {
            if (await props.onUpload(file)) props.onApplied()
            else setError('영상 저장에 실패했습니다. 편집 화면의 저장 메시지를 확인한 뒤 다시 시도하세요.')
        } catch (e) {
            setError(e instanceof Error ? e.message : '영상을 저장할 수 없습니다.')
        } finally { setBusy(false) }
    }
    return <dialog ref={dialog} aria-labelledby="std-clip-title"
        onCancel={event=>{event.preventDefault();if(!busy)props.onClose()}}
        className="m-auto max-h-[88dvh] w-[min(95vw,38rem)] overflow-y-auto rounded-2xl border border-white/15 bg-[#151b24] p-0 text-gray-100 shadow-2xl backdrop:bg-black/70">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-white/10 bg-[#151b24] px-5 py-3">
            <div><p className="text-xs text-violet-200">씬 {props.sceneNumber}{props.sceneTitle ? ' · '+props.sceneTitle : ''}</p><h3 id="std-clip-title" className="font-bold">영상 클립 업로드</h3></div>
            <button type="button" aria-label="클립 편집 닫기" disabled={busy} onClick={props.onClose} className="rounded-lg p-2 hover:bg-white/10 disabled:opacity-40"><X size={18}/></button>
        </header>
        <div className="p-4">{props.wuxia
            ? <StdWuxiaClipEditor expanded project={props.project} sceneNumber={props.sceneNumber} subtitles={props.subtitles} silentDuration={props.silentDuration} completedDelivery={props.completedDelivery}
                headers={props.headers} onChange={props.onStateClips} onBusy={setBusy} onApplied={props.onApplied}/>
            : <div className="space-y-3 text-sm">
                <label className="block cursor-pointer rounded-lg border border-dashed border-violet-400/50 bg-violet-950/25 p-4" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();choose(e.dataTransfer.files[0])}}>
                    <span className="mb-1 flex items-center gap-2 font-bold"><Upload size={15}/>영상 파일 선택 또는 끌어놓기</span>
                    <span className="text-xs text-gray-400">MP4 · WebM · MOV</span>
                    <input className="mt-2 block max-w-full text-xs" aria-label="씬 영상 파일" type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" disabled={busy} onChange={e=>{choose(e.target.files?.[0]);e.target.value=''}}/>
                </label>
                {url&&<><video key={url} src={url} controls muted playsInline preload="metadata" aria-label="클립 미리보기" className="max-h-60 w-full rounded bg-black" onLoadedMetadata={e=>setReady(e.currentTarget.videoWidth>0&&Number.isFinite(e.currentTarget.duration))} onError={()=>{setReady(false);setError('이 브라우저에서 영상을 재생할 수 없습니다. 인코딩을 확인하세요.')}}/><p className="break-all text-xs">{file?.name}</p></>}
                {error&&<p role="alert" className="text-amber-300">{error}</p>}
                <button type="button" className="rounded bg-violet-700 px-4 py-2 font-bold disabled:opacity-40" disabled={!ready||busy} onClick={()=>void save()}>{busy?'업로드 중…':`씬 ${props.sceneNumber}에 적용`}</button>
            </div>}</div>
    </dialog>
}
