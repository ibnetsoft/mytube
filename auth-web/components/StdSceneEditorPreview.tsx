'use client'

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { SupportedLocale } from '@/lib/i18n'
import { createSceneEffectUi } from '@/lib/stdSceneEffectUi'

type Selection = { id: string; scene: number; label: string; row?: number }
type Preview = {
    active: Selection | null; container: HTMLDivElement | null
    activate: (selection: Selection) => void; deactivate: (id?: string) => void
    setContainer: (container: HTMLDivElement | null) => void; locale?: SupportedLocale
}
const PreviewContext = createContext<Preview | null>(null)
const SceneContext = createContext(0)

export function StdSceneEditorPreviewProvider({ children, className, projectKey, sceneNumber, playing, onActivate, locale }: {
    children: ReactNode; className: string; projectKey: string; sceneNumber: number
    playing: boolean; onActivate: (scene: number, row?: number) => void; locale?: SupportedLocale
}) {
    const [active, setActive] = useState<Selection | null>(null)
    const [container, setContainer] = useState<HTMLDivElement | null>(null)
    const onActivateRef = useRef(onActivate)
    onActivateRef.current = onActivate
    const deactivate = useCallback((id?: string) => setActive(previous => !id || previous?.id === id ? null : previous), [])
    const activate = useCallback((selection: Selection) => {
        setActive(selection)
        onActivateRef.current(selection.scene, selection.row)
    }, [])
    useEffect(() => setActive(null), [projectKey])
    useEffect(() => setActive(previous => previous?.scene === sceneNumber ? previous : null), [sceneNumber])
    useEffect(() => { if (playing) setActive(null) }, [playing])
    const value = useMemo(() => ({ active, container, activate, deactivate, setContainer, locale }), [active, container, activate, deactivate, locale])
    return <PreviewContext.Provider value={value}><div className={className} onKeyDown={event => {
        if (event.key === 'Escape' && active) { event.stopPropagation(); deactivate() }
    }}>{children}</div></PreviewContext.Provider>
}

export function StdSceneEditorPreviewScope({ scene, children }: { scene: number; children: ReactNode }) {
    return <SceneContext.Provider value={scene}>{children}</SceneContext.Provider>
}

export function useStdSceneEditorPreview(label: string, row?: number) {
    const preview = useContext(PreviewContext), scene = useContext(SceneContext), id = useId()
    const deactivate = preview?.deactivate
    useEffect(() => () => deactivate?.(id), [deactivate, id])
    const select = preview?.activate
    const activate = useCallback(() => select?.({ id, scene, label, row }), [select, id, scene, label, row])
    const close = useCallback(() => deactivate?.(id), [deactivate, id])
    const ui = createSceneEffectUi(preview?.locale)
    return {
        shared: Boolean(preview), activate, close,
        render: (canvas: ReactNode, disabled = false) => !preview ? canvas : <>
            <button type="button" disabled={disabled} className="rounded border border-cyan-400/40 px-2 py-1 text-cyan-100 disabled:opacity-40" onClick={activate}>
                {ui('우측 미리보기에서 편집')}
            </button>
            {preview.active?.id === id && preview.container && createPortal(<div className="std-scene-shared-canvas">{canvas}</div>, preview.container)}
        </>,
    }
}

export function StdSceneEditorPreviewHost() {
    const preview = useContext(PreviewContext)
    if (!preview?.active) return null
    return <div ref={preview.setContainer} aria-label={preview.active.label} className="absolute inset-0 z-40 bg-black" />
}

export function StdSceneEditorPreviewToolbar() {
    const preview = useContext(PreviewContext)
    if (!preview?.active) return null
    const ui = createSceneEffectUi(preview.locale)
    return <div className="flex flex-wrap items-center justify-between gap-2 border-t border-cyan-400/30 bg-cyan-950 px-2 py-1.5 text-xs text-cyan-100" role="status">
        <span>{ui('씬 {scene}', { scene: preview.active.scene })} · {ui(preview.active.label)}</span>
        <button type="button" className="rounded border border-cyan-300/40 px-2 py-1" onClick={() => preview.deactivate()}>{ui('편집 종료')}</button>
    </div>
}
