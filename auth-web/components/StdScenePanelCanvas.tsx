'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'
import { panelImageRect, panelSample, type StdPanelComposition } from '@/lib/stdPanelComposition'
import { stdUiText } from '@/lib/stdUiText'
import type { SupportedLocale } from '@/lib/i18n'

let fontPromise: Promise<void> | undefined
function captionFont() {
    if (!fontPromise) {
        fontPromise = new FontFace('StdPanelCaption', 'url(/fonts/BlackHanSans-Regular.ttf)').load()
            .then(font => { document.fonts.add(font) })
            .catch(error => { fontPromise = undefined; throw error })
    }
    return fontPromise
}

export function drawScenePanels(ctx: CanvasRenderingContext2D, source: HTMLImageElement, value: StdPanelComposition, time: number | null, withCaption: boolean) {
    const target=ctx.canvas
    const portrait=target.height>target.width
    const width=portrait?1920:target.width,height=portrait?1080:target.height
    ctx.save()
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0,0,target.width,target.height)
    if(portrait){
        const scale=target.width/width
        ctx.translate(0,(target.height-height*scale)/2);ctx.scale(scale,scale)
        ctx.beginPath();ctx.rect(0,0,width,height);ctx.clip()
    }
    for (const panel of value.panels) {
        const {opacity,offset} = panelSample(panel.start,time)
        if (opacity === 0) continue
        const r = panelImageRect(panel,source.naturalWidth,source.naturalHeight,width,height,offset)
        ctx.globalAlpha=opacity
        ctx.drawImage(source,r.sx,r.sy,r.sw,r.sh,r.dx,r.dy,r.dw,r.dh)
    }
    if (withCaption && value.caption && (time === null || time >= value.captionStart)) {
        ctx.font = Math.round(height*.071)+'px StdPanelCaption'
        ctx.textAlign = 'left'
        ctx.textBaseline = 'alphabetic'
        const m=ctx.measureText(value.caption)
        const sx=Math.min(1,width*.88/Math.max(1,m.actualBoundingBoxLeft+m.actualBoundingBoxRight))
        ctx.translate(width*.5,height*.855)
        ctx.scale(sx,1)
        const x=(m.actualBoundingBoxLeft-m.actualBoundingBoxRight)/2, y=(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2
        ctx.globalAlpha=time===null?1:Math.min(1,(time-value.captionStart)/.14)
        ctx.fillStyle='#fff'; ctx.strokeStyle='#171b24'; ctx.lineWidth=height*.009; ctx.lineJoin='round'
        // Apply opacity to the outlined caption as a single layer so the stroke cannot show through the fill.
        if (ctx.globalAlpha===1) {
            ctx.strokeText(value.caption,x,y);ctx.fillText(value.caption,x,y)
        } else if(ctx.globalAlpha>0) {
            const pad=Math.ceil(ctx.lineWidth)+2
            const w=Math.ceil(m.actualBoundingBoxLeft+m.actualBoundingBoxRight)+2*pad
            const h=Math.ceil(m.actualBoundingBoxAscent+m.actualBoundingBoxDescent)+2*pad
            const layer=document.createElement('canvas');layer.width=w;layer.height=h
            const g=layer.getContext('2d')!
            g.font=ctx.font;g.lineJoin='round';g.lineWidth=ctx.lineWidth;g.strokeStyle='#171b24';g.fillStyle='#fff'
            g.strokeText(value.caption,pad+m.actualBoundingBoxLeft,pad+m.actualBoundingBoxAscent)
            g.fillText(value.caption,pad+m.actualBoundingBoxLeft,pad+m.actualBoundingBoxAscent)
            ctx.drawImage(layer,x-pad-m.actualBoundingBoxLeft,y-pad-m.actualBoundingBoxAscent)
        }
    }
    ctx.restore()
}

export default function StdScenePanelCanvas({src,composition,time,audioClock,sceneStart=0,fps=0,outputAspect='16:9',locale='ko'}:{
    src:string;composition:StdPanelComposition;time:number|null;audioClock?:RefObject<(() => number|null)|null>;sceneStart?:number;fps?:number;outputAspect?:string;locale?:SupportedLocale
}) {
    const canvas=useRef<HTMLCanvasElement>(null)
    const [image,setImage]=useState<{src:string;image:HTMLImageElement|null}>()
    const [font,setFont]=useState<'loading'|'ready'|'failed'>('loading')
    const hasCaption=Boolean(composition.caption)
    useEffect(()=>{
        if(!src)return
        let live=true
        const im=new Image()
        im.onload=()=>{if(live)setImage({src,image:im})}
        im.onerror=()=>{if(live)setImage({src,image:null})}
        im.src=src
        return ()=>{live=false;im.onload=null;im.onerror=null}
    },[src])
    useEffect(()=>{
        if(!hasCaption)return
        let live=true
        captionFont().then(()=>{if(live)setFont('ready')}).catch(()=>{if(live)setFont('failed')})
        return ()=>{live=false}
    },[hasCaption])
    useEffect(()=>{
        const ctx=canvas.current?.getContext('2d')
        if(!ctx)return
        const artwork=image?.src===src?image.image:null
        if(!artwork){ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);return}
        let last:number|null|undefined,raf=0
        const tick=()=>{
            const audio=audioClock?.current?.()
            const seconds=audio==null?time:Math.max(0,audio-sceneStart)
            const frame=seconds===null||!fps?seconds:Math.floor(seconds*fps+1e-7)/fps
            if(frame!==last){drawScenePanels(ctx,artwork,composition,frame,font==='ready');last=frame}
            if(audioClock)raf=requestAnimationFrame(tick)
        }
        tick()
        return ()=>cancelAnimationFrame(raf)
    },[src,image,composition,time,font,audioClock,sceneStart,fps,outputAspect])
    const portrait=outputAspect==='9:16'
    return <div className={`relative ${portrait ? 'aspect-[9/16]' : 'aspect-video'} w-full bg-black`}>
        <canvas ref={canvas} width={portrait?1080:1920} height={portrait?1920:1080} aria-label={stdUiText(locale,'씬 패널 합성 미리보기')} className="block h-full w-full object-contain"/>
        {((image?.src===src && !image.image) || (hasCaption && font==='failed')) &&
            <span role="alert" className="absolute inset-x-0 bottom-0 bg-black/80 p-2 text-center text-xs text-white">{stdUiText(locale,image?.image?'자막 글꼴을 불러올 수 없습니다.':'패널 원화를 불러올 수 없습니다.')}</span>}
    </div>
}
