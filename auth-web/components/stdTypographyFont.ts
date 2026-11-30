'use client'

import { useEffect, useState } from 'react'

type Glyphs = typeof import('@/lib/stdBrushGlyphs')
type Font = ReturnType<Glyphs['parseBrushFont']>
type FontKind = 'brush' | 'ink'
type Source = { glyphs: Glyphs; font: Font }
const requests: Partial<Record<FontKind, Promise<Source>>> = {}

function loadFont(kind: FontKind) {
    return requests[kind] ??= import('@/lib/stdBrushGlyphs').then(async glyphs => {
        const response = await fetch(kind === 'ink' ? glyphs.INK_FONT_URL : glyphs.BRUSH_FONT_URL)
        if (!response.ok) throw Error('글꼴을 불러오지 못했습니다.')
        return { glyphs, font: glyphs.parseBrushFont(await response.arrayBuffer()) }
    }).catch(error => { delete requests[kind]; throw error })
}

export function useTypographyFont(kind: FontKind, needed: boolean) {
    const [source, setSource] = useState<Source | null>(null)
    const [failed, setFailed] = useState(false)
    useEffect(() => {
        if (!needed || source) return
        let active = true
        setFailed(false)
        loadFont(kind).then(font => { if (active) setSource(font) })
            .catch(() => { if (active) setFailed(true) })
        return () => { active = false }
    }, [kind, needed, source])
    return { source, failed }
}
