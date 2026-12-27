'use client'

import {useEffect,useRef,useState} from 'react'
import {arrange,editList,type ReviewAsset,type ReviewCollection} from '@/lib/screenReview'
import {assembleSpeech,narrationShots,subtitleFile,timedLines,type SpeechChunk,type TimedCaption} from '@/lib/screenReviewNarration'
import type {CategorySelection} from '@/lib/videoCategories'

type Session={
    key:string
    media:ReviewCollection
    chunks:SpeechChunk[]
    speech:{audio:AudioBuffer;lines:TimedCaption[]}[]
}
type Result={url:string;ext:string;name:string;source:string;script:string;srt:string;list:string;notes:string}
type Props={
    title:string;selection:CategorySelection;headers:Record<string,string>
    run:(label:string,fn:(signal:AbortSignal)=>Promise<void>)=>Promise<void>
    status:(message:string)=>void
}
const link='text-sm font-medium text-teal-200 underline underline-offset-4'
const dataFile=(text:string)=>'data:text/plain;charset=utf-8,'+encodeURIComponent(text)

async function playable(url:string,signal:AbortSignal) {
    try {
        const response=await fetch(url,{credentials:'omit',signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])})
        if(!response.ok)return false
        const image=await createImageBitmap(await response.blob())
        image.close()
        return true
    } catch {signal.throwIfAborted();return false}
}

export default function ScreenReviewProduction({title,selection,headers,run,status}:Props) {
    const [approved,setApproved]=useState(false)
    const [result,setResult]=useState<Result>()
    const [resume,setResume]=useState('')
    const session=useRef<Session>()
    const key=JSON.stringify([title.trim(),selection])
    useEffect(()=>setApproved(false),[key])
    useEffect(()=>()=>{if(result)URL.revokeObjectURL(result.url)},[result])
    const canResume=resume===key && session.current?.key===key
    async function produce(signal:AbortSignal) {
        async function post(body:object) {
            const response=await fetch('/api/std/screen-review/produce',{method:'POST',signal,
                headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)})
            const data=await response.json().catch(()=>null)
            if(!response.ok||!data)throw Error(data?.error||'제작 서버와 연결이 끊어졌습니다. 이전 결과를 확인하세요.')
            return data
        }
        const {renderReview,reviewFormat}=await import('@/lib/screenReviewExport')
        await reviewFormat(true)
        if(!canResume || !session.current) {
            const {media,chunks}=await post({action:'start',title:title.trim(),selection,confirmed:true,rights:approved})
            signal.throwIfAborted()
            session.current={key,media,chunks,speech:[]}
            setResume(key)
        }
        const {media,chunks,speech}=session.current
        status('공개 이미지 재생 확인 중')
        const assets:ReviewAsset[]=[]
        for(let i=0;i<media.assets.length;i+=5){
            const group=media.assets.slice(i,i+5)
            const usable=await Promise.all(group.map(a=>a.kind==='video'||playable(a.url,signal)))
            assets.push(...group.filter((_,j)=>usable[j]))
        }
        if(!assets.some(a=>a.kind==='image'))throw Error('공개 이미지를 열 수 없어 제작을 중단했습니다.')
        const decode=new OfflineAudioContext(1,1,48000)
        for(let i=speech.length;i<chunks.length;i++) {
            signal.throwIfAborted()
            status('한국어 내레이션과 자막 시간 생성 중 · '+(i+1)+' / '+chunks.length)
            const chunk=chunks[i]
            const data=await post({action:'voice',chunk})
            const bytes=Uint8Array.from(atob(data.audio),char=>char.charCodeAt(0))
            const audio=await decode.decodeAudioData(bytes.buffer)
            speech.push({audio,lines:timedLines(chunk.lines,data.alignment,audio.duration)})
        }
        const narration=assembleSpeech(speech)
        const shots=narrationShots(narration.captions,narration.voice.duration)
        let cuts=arrange(assets,'',selection.style,selection.length,shots)
        let note=assets.length===media.assets.length?'':'일부 이미지를 읽지 못해 제외했습니다. '
        const progress=(n:number)=>status('1080p 영상 제작 중 · '+n+'%')
        progress(0)
        let blob:Blob
        try {blob=await renderReview(assets,cuts,true,signal,progress,narration)}
        catch(e) {
            signal.throwIfAborted()
            const pos=e instanceof Error?Number(e.message.match(/^(\d+)번 컷/)?.[1])-1:-1
            if(!cuts[pos]||assets[cuts[pos].asset].kind!=='video') throw e
            note+='공개 영상을 읽지 못해 같은 작품의 이미지로 다시 편집했습니다.'
            const stills=assets.filter(a=>a.kind==='image')
            cuts=arrange(stills,'',selection.style,selection.length,shots).map(c=>({...c,asset:assets.indexOf(stills[c.asset])}))
            blob=await renderReview(assets,cuts,true,signal,progress,narration)
        }
        signal.throwIfAborted()
        if(!cuts.some(c=>assets[c.asset].kind==='video')&&!note.includes('다시 편집'))note+='사진과 회차 이미지를 사용했습니다.'
        const script=chunks.flatMap(c=>c.lines).join('\n')
        const list=JSON.stringify(editList(media.name,assets,cuts),null,2)
        setResult({url:URL.createObjectURL(blob),ext:blob.type==='video/mp4'?'mp4':'webm',name:media.name,source:media.source,
            script,srt:subtitleFile(narration.captions),list,notes:note})
        setApproved(false)
        setResume('')
        session.current=undefined
    }
    const filename=(result?.name||'리뷰').replace(/[\\/:*?"<>|]/g,'_')+' 리뷰'
    return <div className="space-y-3 rounded-xl border border-teal-300/30 bg-teal-300/5 p-4">
        <h3 className="font-semibold text-teal-200">리뷰 자동 완성 · 1080p</h3>
        <p className="text-sm leading-6">결말을 제외한 한국어 리뷰 · {selection.length}분 목표 · 도입, 인물과 갈등, 감상 포인트, 추천<br/>
            작품의 시대·배경 유지 · 공개 스틸과 제공되는 예고편 · 장면별 컷 전환 · 16:9 · 24fps<br/>
            ElevenLabs Mina 내레이션 · 발화에 맞춘 자막 · 원음과 배경음악 제외</p>
        <p className="text-xs leading-5 text-gray-300">작품명으로 새 대본을 작성합니다. 사용 가능한 영상이 없으면 이미지로 편집합니다. 아래 수동 편집 내용은 유지됩니다. AI와 음성 사용량이 발생하며 완성까지 이 탭을 열어 두세요.</p>
        <label className="block text-sm"><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)}/> 공개 자료의 이용 근거와 제작 설정을 확인했습니다.</label>
        <button type="button" disabled={!approved||!title.trim()} className="w-full rounded-xl bg-teal-300 px-4 py-3 font-bold text-slate-950 disabled:opacity-40"
            onClick={()=>void run('작품 자료 수집 및 리뷰 대본 작성 중',produce)}>
            {canResume?'저장된 대본과 음성으로 이어서 제작':'대본부터 1080p 영상까지 자동 제작 시작'}
        </button>
        {canResume && <button type="button" className={link} onClick={()=>{session.current=undefined;setResume('');setApproved(false)}}>임시 대본·음성 비우기</button>}
        {result && <div className="space-y-3 border-t border-white/15 pt-4">
            <h3 className="font-bold">{result.name} · 완성 영상</h3>
            <video controls playsInline className="aspect-video w-full rounded-lg bg-black" src={result.url}/>
            <p className="text-sm">{result.notes} 탭을 닫기 전에 파일을 저장하세요.</p>
            <div className="flex flex-wrap gap-4">
                <a className={link} download={filename+'.'+result.ext} href={result.url}>1080p {result.ext.toUpperCase()} 저장</a>
                <a className={link} download={filename+'.txt'} href={dataFile(result.script)}>대본 저장</a>
                <a className={link} download={filename+'.srt'} href={dataFile(result.srt)}>자막 저장</a>
                <a className={link} download={filename+'.json'} href={dataFile(result.list)}>편집표·출처 저장</a>
                <a className={link} href={result.source} target="_blank" rel="noreferrer">작품 정보</a>
            </div>
            <details><summary>리뷰 대본 보기</summary><p className="mt-3 whitespace-pre-line text-sm leading-7">{result.script}</p></details>
        </div>}
    </div>
}
