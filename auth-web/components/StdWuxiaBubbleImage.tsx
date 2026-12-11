'use client'
import { useEffect, useState } from 'react'
import { bubbleImage, bubbleImageKey } from '@/lib/stdWuxiaBubbleImage'

export default function StdWuxiaBubbleImage({ graphic }: { graphic: any }) {
    const key = bubbleImageKey(graphic)
    const [result, setResult] = useState<{ key: string; image?: Awaited<ReturnType<typeof bubbleImage>>; error?: string } | null>(null)
    useEffect(() => {
        let live = true
        void bubbleImage(graphic).then(image => { if (live) setResult({ key, image }) })
            .catch(error => { if (live) setResult({ key, error: error.message }) })
        return () => { live = false }
        // Only artwork changes regenerate the bitmap; animation uses the parent group.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key])
    const image = result?.key === key ? result.image : null
    if (!image) return result?.key === key && result.error ? <foreignObject x="24" y="24" width="1000" height="80"><div role="alert">{result.error}</div></foreignObject> : null
    return <image data-bubble-render="png" aria-label={graphic.text} href={image.url} x={image.left} y={image.top} width={image.width} height={image.height} />
}
