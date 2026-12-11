'use client'
import {useEffect,useRef,useState} from 'react'
import {drawVideoToon,type ToonImages} from '@/lib/stdVideoToonCanvas'
import type {FrozenToon} from '@/lib/stdVideoToon'
export default function StdVideoToonPreview({projectId,headers,frozen,audioId,start,aspect}:{projectId:string;headers:Record<string,string>;frozen:FrozenToon;audioId:string;start:number;aspect:string}){
    const canvas=useRef<HTMLCanvasElement>(null),audio=useRef<HTMLAudioElement|null>(null),images=useRef<ToonImages>(new Map()),pcm=useRef<Float32Array>(),rate=useRef(16000)
    const [time,setTime]=useState(0),[playing,setPlaying]=useState(false),[ready,setReady]=useState(false),[error,setError]=useState('')
    const key=JSON.stringify(headers),identity=JSON.stringify(frozen)
    useEffect(()=>{
        const abort=new AbortController(),bitmaps:ImageBitmap[]=[],urls:string[]=[];let active=true,context:AudioContext|undefined
        setReady(false);setError('');setPlaying(false);setTime(0);images.current=new Map();pcm.current=undefined
        const file=(id:string)=>fetch(`/api/std/projects/${encodeURIComponent(projectId)}/assets/file?assetId=${encodeURIComponent(id)}`,{headers:JSON.parse(key),signal:abort.signal}).then(async r=>{if(!r.ok)throw Error('미리보기 자산을 불러오지 못했습니다.');return r.blob()})
        void(async()=>{
            const f:FrozenToon=JSON.parse(identity)
            for(const asset of f.assets){const bitmap=await createImageBitmap(await file(asset.id));bitmaps.push(bitmap);if(active)images.current.set(asset.id,bitmap)}
            for(const card of (f as any).cards||[]){const r=await fetch(card.data_url,{signal:abort.signal}),bitmap=await createImageBitmap(await r.blob());bitmaps.push(bitmap);if(active)images.current.set(card.sha256,bitmap)}
            const blob=await file(audioId),url=URL.createObjectURL(blob);urls.push(url)
            context=new AudioContext({sampleRate:16000});const decoded=await context.decodeAudioData(await blob.arrayBuffer()),samples=new Float32Array(decoded.length)
            for(let channel=0;channel<decoded.numberOfChannels;channel++){const values=decoded.getChannelData(channel);for(let i=0;i<samples.length;i++)samples[i]+=values[i]/decoded.numberOfChannels}
            await context.close();context=undefined
            if(!active)return
            pcm.current=samples;rate.current=decoded.sampleRate;audio.current=new Audio(url);audio.current.currentTime=start;setReady(true)
        })().catch(e=>{if(active&&e.name!=='AbortError')setError(e.message)})
        return()=>{active=false;abort.abort();audio.current?.pause();if(audio.current){audio.current.removeAttribute('src');audio.current.load();audio.current=null}for(const im of bitmaps)im.close();for(const url of urls)URL.revokeObjectURL(url);void context?.close().catch(()=>{})}
    },[identity,key,projectId,audioId,start])
    useEffect(()=>{const ctx=canvas.current?.getContext('2d');if(ctx&&ready)drawVideoToon(ctx,frozen,images.current,time,pcm.current,rate.current,start)},[frozen,time,ready,aspect,start])
    useEffect(()=>{
        if(!playing)return
        let frame=0;const tick=()=>{const a=audio.current;if(!a)return;const t=Math.max(0,a.currentTime-start);setTime(Math.min(t,frozen.duration));if(t>=frozen.duration||a.ended){a.pause();setPlaying(false);return}frame=requestAnimationFrame(tick)}
        frame=requestAnimationFrame(tick);return()=>cancelAnimationFrame(frame)
    },[playing,start,frozen.duration])
    const toggle=async()=>{const a=audio.current;if(!a)return;if(playing){a.pause();setPlaying(false)}else try{if(time>=frozen.duration){a.currentTime=start;setTime(0)}await a.play();setPlaying(true)}catch(e:any){setError(e.message)}}
    return <div className="space-y-2 rounded-lg bg-black/30 p-3">
        <canvas ref={canvas} width={aspect==='9:16'?1080:1920} height={aspect==='9:16'?1920:1080} aria-label="영상툰 미리보기" className="mx-auto max-h-[480px] max-w-full rounded"/>
        <div className="flex items-center gap-3"><button type="button" disabled={!ready} onClick={()=>void toggle()} className="rounded bg-cyan-800 px-3 py-2 disabled:opacity-40">{playing?'일시 정지':'확정 음성으로 재생'}</button><input aria-label="영상툰 재생 위치" className="min-w-0 flex-1" type="range" min={0} max={frozen.duration} step={1/24} value={time} disabled={!ready} onChange={e=>{const t=Number(e.target.value);audio.current?.pause();if(audio.current)audio.current.currentTime=start+t;setPlaying(false);setTime(t)}}/><span className="text-xs">{time.toFixed(2)} / {frozen.duration.toFixed(2)}초</span></div>
        <p className="text-xs text-slate-400">저장된 구성 · 입모양은 실제 음량 기반의 근사 동작입니다. 최종본에서 발음과 패치 경계를 검토합니다.</p>
        {!ready&&!error&&<p role="status">그림과 확정 음성을 불러오는 중…</p>}{error&&<p role="alert" className="text-amber-200">{error}</p>}
    </div>
}
