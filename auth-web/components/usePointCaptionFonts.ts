'use client'
import { useEffect, useState } from 'react'
import type { EffectText } from '@/lib/stdEffectText'
import { DEFAULT_POINT_CAPTION_STYLE, pointCaptionFontUrl } from '@/lib/stdPointCaptionStyle'

type Glyphs = typeof import('@/lib/stdBrushGlyphs')
type Source = { glyphs: Glyphs; font: ReturnType<Glyphs['parseBrushFont']> }
const requests = new Map<string, Promise<Source>>()
function load(family: string) {
    if (!requests.has(family)) requests.set(family, import('@/lib/stdBrushGlyphs').then(async glyphs => {
        const response = await fetch(pointCaptionFontUrl(family))
        if (!response.ok) throw Error('자막 글꼴을 불러오지 못했습니다.')
        return { glyphs, font: glyphs.parseBrushFont(await response.arrayBuffer()) }
    }).catch(error => { requests.delete(family); throw error }))
    return requests.get(family)!
}
export function usePointCaptionFonts(items: EffectText[]) {
    const families = JSON.stringify([...new Set(items.filter(item => item.kind === 'point_caption' && item.text.trim())
        .map(item => item.captionStyle?.fontFamily || DEFAULT_POINT_CAPTION_STYLE.fontFamily))].sort())
    const [loaded, setLoaded] = useState<Record<string, Source>>({})
    const [failed, setFailed] = useState(false)
    useEffect(() => {
        let active = true
        setFailed(false)
        Promise.all((JSON.parse(families) as string[]).map(async family => [family, await load(family)] as const))
            .then(values => { if (active) setLoaded(Object.fromEntries(values)) })
            .catch(() => { if (active) setFailed(true) })
        return () => { active = false }
    }, [families])
    return { sources: loaded, failed }
}
