'use client'
import { useEffect, useRef, useState } from 'react'
import { drawThumbnail, loadThumbnailBackground, ThumbnailLayer, type CoverFrame } from '@/lib/stdThumbnailRender'
import { stdUiText } from '@/lib/stdUiText'
import type { SupportedLocale } from '@/lib/i18n'

export default function StdThumbnailPreview({ background, layers, headers, locale = 'ko', aspect='16:9', frame }: {
    background: string; layers: ThumbnailLayer[]; headers?: HeadersInit; locale?: SupportedLocale; aspect?:'16:9'|'9:16'; frame?:CoverFrame
}) {
    const canvas = useRef<HTMLCanvasElement>(null)
    const [image, setImage] = useState<HTMLImageElement | null>(null)
    const [error, setError] = useState('')
    const headerKey = JSON.stringify(headers || {})
    const revision = useRef(0)
    const ui = (text: string, values?: Record<string, string | number>) => stdUiText(locale, text, values)
    const statusError = /^썸네일 배경을 불러오지 못했습니다\. \((\d+)\)$/.exec(error)
    const errorLabel = statusError ? ui('썸네일 배경을 불러오지 못했습니다. ({status})', {status: statusError[1]}) : ui(error)
    useEffect(() => {
        let active = true
        setImage(null); setError('')
        if (canvas.current) canvas.current.getContext('2d')?.clearRect(0, 0, canvas.current.width, canvas.current.height)
        if (background) loadThumbnailBackground(background, headers).then(value => {
            if (active) setImage(value)
        }).catch(e => { if (active) setError(e.message) })
        return () => { active = false }
    }, [background, headerKey])
    useEffect(() => {
        const current = ++revision.current
        if (!image || !canvas.current) return
        // Render offscreen so slower font loads cannot overwrite newer edits.
        const offscreen = document.createElement('canvas')
        drawThumbnail(offscreen, image, layers, aspect, frame).then(() => {
            if (current === revision.current && canvas.current) {
                canvas.current.width = offscreen.width; canvas.current.height = offscreen.height
                canvas.current.getContext('2d')?.drawImage(offscreen, 0, 0)
            }
        }).catch(e => { if (current === revision.current) setError(e.message) })
        return () => { ++revision.current }
    }, [image, layers, aspect, frame?.fit, frame?.focus_x, frame?.focus_y])
    return <div data-cover-aspect={aspect} className={`relative ${aspect==='9:16'?'aspect-[9/16] mx-auto w-full max-w-[360px]':'aspect-video'} bg-black overflow-hidden select-none`}>
        <canvas ref={canvas} width={aspect==='9:16'?1080:1280} height={aspect==='9:16'?1920:720} className="w-full h-full" aria-label={ui('편집 가능한 썸네일 합성 미리보기')} />
        {(!background || error) && <p className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-gray-300">
            {errorLabel || ui('글자 없는 배경 이미지를 생성하거나 업로드해 주세요.')}
        </p>}
    </div>
}
