import {validCut,type ReviewAsset,type ReviewCut} from './screenReview'
import type {NarratedReview} from './screenReviewNarration'
import {canEncodeAudio,AudioBufferSource,Input,ALL_FORMATS,UrlSource,CanvasSink,CanvasSource,Output,Mp4OutputFormat,WebMOutputFormat,BufferTarget,canEncodeVideo} from 'mediabunny'

export async function reviewFormat(withVoice:boolean) {
    const mp4=await canEncodeVideo('avc') && (!withVoice || await canEncodeAudio('aac'))
    if(!mp4 && (!await canEncodeVideo('vp9') || (withVoice && !await canEncodeAudio('opus'))))
        throw Error('영상과 음성 출력은 최신 Chrome 또는 Edge에서 열어 주세요.')
    return mp4
}

export async function renderReview(assets:ReviewAsset[],cuts:ReviewCut[],captions:boolean,signal:AbortSignal,progress:(value:number)=>void,narration?:NarratedReview) {
    if (!cuts.length || cuts.some(c=>!validCut(c,assets[c.asset],!!narration))) throw Error('구간을 확인하세요.')
    const mp4=await reviewFormat(!!narration)
    const ja=narration?.language==='ja'
    const font=ja?'"NotoSansJP-Bold", sans-serif':'sans-serif'
    if(ja)await document.fonts.load('bold 34px "NotoSansJP-Bold"')
    const canvas=document.createElement('canvas')
    canvas.width=1920
    canvas.height=1080
    const ctx=canvas.getContext('2d')!
    ctx.scale(1.5,1.5)
    const target=new BufferTarget()
    const output=new Output({format:mp4?new Mp4OutputFormat({fastStart:'in-memory'}):new WebMOutputFormat(),target})
    const track=new CanvasSource(canvas,{codec:mp4?'avc':'vp9',bitrate:5500000})
    const fps=24, total=cuts.reduce((s,c)=>s+Math.round(c.seconds*fps),0)
    output.addVideoTrack(track,{frameRate:fps})
    const audio=narration ? new AudioBufferSource({codec:mp4?'aac':'opus',bitrate:160000}) : null
    if(audio) output.addAudioTrack(audio)
    if(narration && total!==Math.ceil(narration.voice.duration*fps))throw Error('내레이션과 화면 길이가 일치하지 않습니다.')
    let frame=0, captionIndex=0
    let audioDone:Promise<void>|undefined, audioError:unknown
    const pictures=new Map<string,ImageBitmap>()
    const streams=new Map<string,{input:Input;sink:CanvasSink;first:number;end:number}>()
    function dispose() {
        streams.forEach(s=>s.input.dispose())
        pictures.forEach(p=>p.close())
    }
    signal.addEventListener('abort',dispose)
    try {
        signal.throwIfAborted()
        await output.start()
        if (audio && narration) audioDone=audio.add(narration.voice).then(()=>audio.close()).catch(e=>{audioError=e})
        for (const [index,c] of cuts.entries()) {
            signal.throwIfAborted()
            const a=assets[c.asset]
            const draw=async (source:ImageBitmap|HTMLCanvasElement|OffscreenCanvas,frames:number)=>{
                signal.throwIfAborted()
                for(let i=0;i<frames;i++) {
                    signal.throwIfAborted()
                    if(audioError)throw audioError
                    const time=frame/fps
                    let subtitle=c.text
                    if (narration) {
                        const cues=narration.captions
                        while(captionIndex+1<cues.length && cues[captionIndex+1].start<=time)captionIndex++
                        const cue=cues[captionIndex]
                        subtitle=cue && cue.start<=time && time<cue.end ? cue.text : ''
                    }
                    if(i===0 || narration) {
                        const scale=Math.min(1280/source.width,720/source.height)
                        // Brief push on selected landscape stills only. Keep captions and credits fixed.
                        const t=Math.min(1,Math.max(0,(i/fps-.35)/1.6))
                        const accent=narration && a.kind==='image' && source.width>source.height && index%3===1
                        const zoom=accent?1+.045*t*t*(3-2*t):1
                        const w=source.width*scale*zoom,h=source.height*scale*zoom
                        ctx.fillStyle='#080b10'
                        ctx.fillRect(0,0,1280,720)
                        ctx.drawImage(source,(1280-w)/2,(720-h)/2,w,h)
                        ctx.textAlign='right'
                        ctx.font='18px sans-serif'
                        ctx.fillStyle='rgba(0,0,0,.68)'
                        ctx.fillRect(1266-Math.min(900,ctx.measureText(a.credit).width)-16,678,Math.min(900,ctx.measureText(a.credit).width)+16,30)
                        ctx.fillStyle='white'
                        ctx.fillText(a.credit,1258,700,900)
                        if(c.dialogue) {
                            // Video frames arrive one at a time. Use the global caption clock for exchanges.
                            const cue=narration?.captions[captionIndex]
                            const speaker=cue && 'speaker' in cue?String(cue.speaker):undefined
                            if(speaker && subtitle){
                                ctx.textAlign='left'
                                ctx.font='bold 23px '+font
                                const tag=(ja?'本編音声   /   ':'극중 대사   /   ')+speaker
                                ctx.fillStyle='rgba(26,14,30,.84)'
                                ctx.fillRect(54,464,Math.min(400,ctx.measureText(tag).width)+36,48)
                                ctx.fillStyle='#f2d191'
                                ctx.fillRect(54,464,4,48)
                                ctx.fillText(tag,72,496,400)
                            }
                        }
                        if (captions && subtitle) {
                            ctx.font='bold 34px '+font
                            ctx.textAlign='center'
                            const letters=Array.from(subtitle)
                            const mid=Math.ceil(letters.length/2)
                            const split=letters.reduce((best,ch,j)=>ch===' ' && Math.abs(j-mid)<Math.abs(best-mid)?j:best,0)
                            const at=split && Math.abs(split-mid)<=5?split:mid
                            const lines=letters.length>29?[letters.slice(0,at).join('').trim(),letters.slice(at).join('').trim()]:[subtitle]
                            lines.forEach((line,i)=>{
                                const y=633-(lines.length-1-i)*52
                                const width=Math.min(1150,ctx.measureText(line).width)+40
                                ctx.fillStyle='rgba(0,0,0,.75)'
                                ctx.fillRect(640-width/2,y-37,width,50)
                                ctx.fillStyle='white'
                                ctx.fillText(line,640,y,1150)
                            })
                        }
                    }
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
                    await draw(image,Math.round(c.seconds*fps))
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
                    const times=Array.from({length:Math.round(c.seconds*fps)},(_,i)=>Math.max(stream.first,c.start+i/fps))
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
        await audioDone
        if (audioError) throw Error('내레이션을 영상에 넣지 못했습니다.')
        signal.throwIfAborted()
        await output.finalize()
        return new Blob([target.buffer!],{type:mp4?'video/mp4':'video/webm'})
    } catch(e) {await output.cancel().catch(()=>{}); await audioDone; throw e}
    finally {signal.removeEventListener('abort',dispose);dispose()}
}
