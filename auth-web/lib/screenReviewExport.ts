import {validCut,type ReviewAsset,type ReviewCut} from './screenReview'
import {Input,ALL_FORMATS,UrlSource,CanvasSink,CanvasSource,Output,Mp4OutputFormat,WebMOutputFormat,BufferTarget,canEncodeVideo} from 'mediabunny'

export async function renderReview(assets:ReviewAsset[],cuts:ReviewCut[],captions:boolean,signal:AbortSignal,progress:(value:number)=>void) {
    if (!cuts.length || cuts.some(c=>!validCut(c,assets[c.asset]))) throw Error('구간을 확인하세요.')
    const mp4=await canEncodeVideo('avc')
    if (!mp4 && !await canEncodeVideo('vp9')) throw Error('영상 출력은 최신 Chrome 또는 Edge에서 열어 주세요.')
    const canvas=document.createElement('canvas')
    canvas.width=1280
    canvas.height=720
    const ctx=canvas.getContext('2d')!
    const target=new BufferTarget()
    const output=new Output({format:mp4?new Mp4OutputFormat({fastStart:'in-memory'}):new WebMOutputFormat(),target})
    const track=new CanvasSource(canvas,{codec:mp4?'avc':'vp9',bitrate:3000000})
    const fps=24, total=cuts.reduce((s,c)=>s+c.seconds*fps,0)
    output.addVideoTrack(track,{frameRate:fps})
    let frame=0
    const pictures=new Map<string,ImageBitmap>()
    const streams=new Map<string,{input:Input;sink:CanvasSink;first:number;end:number}>()
    function dispose() {
        streams.forEach(s=>s.input.dispose())
        pictures.forEach(p=>p.close())
    }
    signal.addEventListener('abort',dispose)
    try {
        await output.start()
        for (const [index,c] of cuts.entries()) {
            signal.throwIfAborted()
            const a=assets[c.asset]
            const draw=async (source:ImageBitmap|HTMLCanvasElement|OffscreenCanvas,frames:number)=>{
                signal.throwIfAborted()
                const scale=Math.min(1280/source.width,720/source.height)
                const w=source.width*scale,h=source.height*scale
                ctx.fillStyle='#080b10'
                ctx.fillRect(0,0,1280,720)
                ctx.drawImage(source,(1280-w)/2,(720-h)/2,w,h)
                ctx.textAlign='right'
                ctx.font='18px sans-serif'
                ctx.fillStyle='rgba(0,0,0,.68)'
                ctx.fillRect(1266-Math.min(900,ctx.measureText(a.credit).width)-16,678,Math.min(900,ctx.measureText(a.credit).width)+16,30)
                ctx.fillStyle='white'
                ctx.fillText(a.credit,1258,700,900)
                if (captions && c.text) {
                    ctx.font='bold 34px sans-serif'
                    ctx.textAlign='center'
                    const lines=Array.from(c.text).join('').match(/.{1,29}/gu)||[]
                    lines.forEach((line,i)=>{
                        const y=633-(lines.length-1-i)*52
                        const width=Math.min(1150,ctx.measureText(line).width)+40
                        ctx.fillStyle='rgba(0,0,0,.75)'
                        ctx.fillRect(640-width/2,y-37,width,50)
                        ctx.fillStyle='white'
                        ctx.fillText(line,640,y,1150)
                    })
                }
                for(let i=0;i<frames;i++) {
                    signal.throwIfAborted()
                    await track.add(frame/fps,1/fps)
                    if (++frame%12===0) progress(Math.floor(frame/total*100))
                }
            }
            try {
                if (a.kind==='image') {
                    let image=pictures.get(a.url)
                    if (!image) {
                        const res=await fetch(a.url,{signal:AbortSignal.any([signal,AbortSignal.timeout(25000)]),credentials:'omit'})
                        if (!res.ok) throw Error()
                        image=await createImageBitmap(await res.blob())
                        if (pictures.size>=24) {const key=pictures.keys().next().value!;pictures.get(key)?.close();pictures.delete(key)}
                        pictures.set(a.url,image)
                    }
                    await draw(image,c.seconds*fps)
                } else {
                    let stream=streams.get(a.url)
                    if (!stream) {
                        if (streams.size>=4) {const key=streams.keys().next().value!;streams.get(key)?.input.dispose();streams.delete(key)}
                        const input=new Input({formats:ALL_FORMATS, source:new UrlSource(a.url,{getRetryDelay:()=>null,requestInit:{credentials:'omit'}})})
                        const cancel=()=>input.dispose()
                        signal.addEventListener('abort',cancel)
                        try {
                            const video=await input.getPrimaryVideoTrack()
                            if (!video || !await video.canDecode()) throw Error()
                            stream={input,sink:new CanvasSink(video,{poolSize:2}),first:await video.getFirstTimestamp(),end:await video.computeDuration()}
                            streams.set(a.url,stream)
                        } catch(e) { input.dispose(); throw e }
                        finally { signal.removeEventListener('abort',cancel) }
                    }
                    if (c.start+c.seconds>stream.end+0.05) throw Error()
                    const times=Array.from({length:c.seconds*fps},(_,i)=>Math.max(stream.first,c.start+i/fps))
                    for await (const sample of stream.sink.canvasesAtTimestamps(times)) {
                        if (!sample) throw Error()
                        await draw(sample.canvas,1)
                    }
                }
            } catch {
                signal.throwIfAborted()
                throw Error((index+1)+'번 컷을 출력하지 못했습니다. 재생 여부와 구간을 확인하거나 자료를 교체하세요.')
            }
        }
        if (frame!==total) throw Error('편집 길이를 확인하세요.')
        track.close()
        await output.finalize()
        return new Blob([target.buffer!],{type:mp4?'video/mp4':'video/webm'})
    } catch(e) {await output.cancel().catch(()=>{}); throw e}
    finally {signal.removeEventListener('abort',dispose);dispose()}
}
