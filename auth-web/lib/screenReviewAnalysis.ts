import {ALL_FORMATS,AudioBufferSink,CanvasSink,Input,UrlSource} from 'mediabunny'
import type {ReviewAsset} from './screenReview'
import type {NarratedReview,ReviewLanguage} from './screenReviewNarration'
import {chooseInserts,narrationAnchor,extractInserts,type Insert} from './screenReviewDialogue'

export type AnalysisGrant={language?:ReviewLanguage;ticket:string;expires:number}
const rate=48000

// Only the analysis copy is downsampled. The edit uses the source clock and 48 kHz samples.
function wav16(pcm:Float32Array) {
    const size=Math.floor(pcm.length/3)*2
    const bytes=new Uint8Array(44+size), view=new DataView(bytes.buffer)
    function ascii(offset:number,s:string){bytes.set(new TextEncoder().encode(s),offset)}
    const u32=(offset:number,n:number)=>view.setUint32(offset,n,true)
    ascii(0,'RIFF');u32(4,size+36);ascii(8,'WAVEfmt ');u32(16,16)
    u32(20,65537);u32(24,16000);u32(28,32000);u32(32,16*65536+2)
    ascii(36,'data');u32(40,size)
    for(let i=0;i<size/2;i++){
        const j=i*3, v=(pcm[j]+pcm[j+1]+pcm[j+2])/3
        view.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,v))*32767),true)
    }
    let binary=''
    for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384))
    return btoa(binary)
}

async function samples(sink:AudioBufferSink,from:number,seconds:number,signal:AbortSignal) {
    const pcm=new Float32Array(Math.floor(seconds*rate))
    let audible=false
    for await(const {timestamp,buffer} of sink.buffers(from,from+seconds)) {
        signal.throwIfAborted()
        const at=Math.round((timestamp-from)*rate)
        const channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i))
        const count=Math.min(pcm.length-at,Math.round(buffer.duration*rate))
        for(let i=Math.max(0,-at);i<count;i++){
            const pos=i*buffer.sampleRate/rate, j=Math.min(buffer.length-1,Math.floor(pos))
            let sum=0
            for(const ch of channels)sum+=ch[j]+((ch[j+1]??ch[j])-ch[j])*(pos-j)
            pcm[at+i]=sum/channels.length
            if(Math.abs(pcm[at+i])>.012)audible=true
        }
    }
    return audible?pcm:null
}

async function contactSheet(sink:CanvasSink,from:number,seconds:number,signal:AbortSignal) {
    const times=Array.from({length:Math.ceil(seconds)},(_,i)=>from+Math.min(seconds-.05,i+.45))
    const canvas=document.createElement('canvas')
    canvas.width=8*192
    canvas.height=Math.ceil(times.length/8)*128
    const ctx=canvas.getContext('2d')!
    ctx.fillStyle='white'
    ctx.font='15px sans-serif'
    let i=0,drawn=0
    for await(const sample of sink.canvasesAtTimestamps(times)){
        signal.throwIfAborted()
        const x=i%8*192,y=Math.floor(i/8)*128
        if(sample){
            ctx.drawImage(sample.canvas,x,y,192,108)
            ctx.fillText(i+'s',x+5,y+124)
            drawn++
        }
        i++
    }
    if(!drawn)throw Error('화면 없음')
    return canvas.toDataURL('image/jpeg',.72).split(',')[1]
}

export async function analyzeReview(assets:ReviewAsset[],n:NarratedReview,job:AnalysisGrant & {title:string;lines:string[]},
    headers:Record<string,string>,signal:AbortSignal,status:(msg:string)=>void) {
    const choices:Insert[]=[]
    let slot=0,failed=0
    const videos=assets.map((a,i)=>({a,i})).filter(({a})=>a.kind==='video').slice(0,8)
    // Sample different trailers before taking a second window from the same one.
    const windows=videos.flatMap(({a,i})=>Array.from({length:Math.min(4,Math.ceil(a.duration/70))},(_,part)=>({a,i,part})))
        .sort((x,y)=>x.part-y.part)
    for(const {a,i,part} of windows.slice(0,10)){
        if(slot>=4)break
        signal.throwIfAborted()
        status('주요 인물과 대본에 맞는 대사 확인 중 · '+a.label)
        const input=new Input({formats:ALL_FORMATS,source:new UrlSource(a.url,{getRetryDelay:()=>null,requestInit:{credentials:'omit'}})})
        const cancel=()=>input.dispose()
        signal.addEventListener('abort',cancel)
        try {
            const audio=await input.getPrimaryAudioTrack(),video=await input.getPrimaryVideoTrack()
            if(!audio||!video||!await audio.canDecode()||!await video.canDecode())continue
            const from=Math.max(part*70,await video.getFirstTimestamp(),0)
            const seconds=Math.min(72,Math.min(a.duration,await video.computeDuration(),await audio.computeDuration())-from)
            if(!Number.isFinite(seconds)||seconds<1.2)continue
            const pcm=await samples(new AudioBufferSink(audio),from,seconds,signal)
            if(!pcm)continue
            const sheet=await contactSheet(new CanvasSink(video,{width:192,height:108,fit:'contain',poolSize:2}),from,seconds,signal)
            const response=await fetch('/api/std/screen-review/dialogue',{method:'POST',signal,
                headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({job,slot:slot++,wav:wav16(pcm),sheet})})
            if(!response.ok){failed++;if([403,503].includes(response.status))break;continue}
            const {clips}=await response.json()
            choices.push(...extractInserts(clips,i,a,from,pcm,after=>narrationAnchor(n,after),job.language))
        } catch {signal.throwIfAborted();failed++}
        finally {signal.removeEventListener('abort',cancel);input.dispose()}
    }
    const selected=chooseInserts(choices,n.voice.duration)
    const note=!videos.length?'편집 가능한 원본 영상이 없습니다. ':failed?'일부 영상의 재생 또는 대사 분석에 실패했습니다. ':
        !slot?'분석할 수 있는 음성 트랙이 없습니다. ':''
    return {selected,note}
}
