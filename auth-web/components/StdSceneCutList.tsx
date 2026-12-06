'use client'
import { memo, useEffect, useId, useMemo, useState } from 'react'
import { cutClock, sceneCutDialogue, sceneCutSeek, sceneCutView, type SceneCut, type SceneCutSource } from '@/lib/stdSceneCuts'
import type { SupportedLocale } from '@/lib/i18n'

const labels = {
    ko: {open:'컷 펼치기',close:'컷 접기',video:'현재 영상',plan:'연출 계획',cut:'컷',empty:'등록된 컷 정보가 없습니다.',
        stale:'영상 또는 시간표가 바뀌었습니다. 컷 정보를 다시 연결해야 합니다.',planned:'이전 연출표 기준 · 현재 영상의 컷과 구분됩니다.',
        go:'이 컷으로 이동',at:'현재 재생 컷',image:'컷 미리보기',fail:'미리보기를 불러오지 못했습니다.',none:'대사 없음'},
    en: {open:'Show cuts',close:'Hide cuts',video:'Current video',plan:'Direction plan',cut:'Cut',empty:'No cut index is registered.',
        stale:'The video or timing changed. Reconnect the cut index.',planned:'Original direction plan; separate from the current video.',
        go:'Go to this cut',at:'Current cut',image:'Cut preview',fail:'Preview unavailable.',none:'No dialogue'},
    vi: {open:'Mở các cảnh quay',close:'Ẩn cảnh quay',video:'Video hiện tại',plan:'Kế hoạch dựng',cut:'Cảnh quay',empty:'Chưa có danh mục cảnh quay.',
        stale:'Video hoặc thời gian đã đổi. Cần liên kết lại.',planned:'Kế hoạch ban đầu, tách biệt với video hiện tại.',
        go:'Đến cảnh quay',at:'Đang phát',image:'Xem trước',fail:'Không tải được ảnh.',none:'Không có lời thoại'},
    th: {open:'แสดงช็อต',close:'ซ่อนช็อต',video:'วิดีโอปัจจุบัน',plan:'แผนกำกับ',cut:'ช็อต',empty:'ยังไม่มีข้อมูลช็อต',
        stale:'วิดีโอหรือเวลาเปลี่ยนแล้ว ต้องเชื่อมข้อมูลช็อตใหม่',planned:'แผนกำกับเดิม แยกจากวิดีโอปัจจุบัน',
        go:'ไปยังช็อตนี้',at:'ช็อตปัจจุบัน',image:'ภาพตัวอย่าง',fail:'โหลดภาพไม่ได้',none:'ไม่มีบทพูด'},
}

const CutThumbnail = memo(function CutThumbnail({projectId, thumbnail, headers, alt, failure}: {
    projectId: string; thumbnail: SceneCut['thumbnail']; headers: Record<string,string>; alt: string; failure: string
}) {
    const [url,setUrl] = useState(''), [failed,setFailed] = useState(false)
    const assetId=thumbnail?.asset_id, expected=thumbnail?.sha256
    useEffect(()=>{
        setUrl('');setFailed(false)
        if(!assetId||!expected)return
        const controller=new AbortController();let objectUrl=''
        void fetch(`/api/std/projects/${encodeURIComponent(projectId)}/assets/file?assetId=${encodeURIComponent(assetId)}`,
            {headers,signal:controller.signal}).then(async response=>{
                if(!response.ok)throw Error('thumbnail')
                const blob=await response.blob()
                if(blob.size>1_000_000)throw Error('thumbnail size')
                const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('')
                if(hash!==expected)throw Error('thumbnail hash')
                if(!controller.signal.aborted){objectUrl=URL.createObjectURL(blob);setUrl(objectUrl)}
            }).catch(()=>{if(!controller.signal.aborted)setFailed(true)})
        return()=>{controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl)}
    },[projectId,assetId,expected,headers])
    return <div className="flex aspect-video items-center justify-center overflow-hidden rounded bg-black text-[10px] text-slate-400">
        {url?<img src={url} alt={alt} className="h-full w-full object-contain"/>:<span>{failed?failure:'…'}</span>}
    </div>
})

export default function StdSceneCutList({project, number, rows, start, duration, seconds, active, headers, onSeek, locale='ko',source}:{
    project:any;number:number;rows:any[];start:number;duration:number;seconds:number;active:boolean;
    headers:Record<string,string>;onSeek:(seconds:number,index?:number)=>void;locale?:SupportedLocale;source?:SceneCutSource|null
}) {
    const [open,setOpen]=useState(false),[tab,setTab]=useState<'video'|'plan'>('video'),id=useId()
    const view=useMemo(()=>sceneCutView(project,number,duration,source),[project,number,duration,source])
    const l=labels[locale]||labels.ko
    const showing=tab==='video'?view.cuts:view.planned
    return <div className="mb-2 rounded border border-indigo-400/20 bg-indigo-950/15" data-scene-cut-list={number} onClick={event=>event.stopPropagation()}>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(value=>!value)}
            className="flex w-full flex-wrap items-center gap-2 px-2 py-1.5 text-left text-[11px] font-bold text-indigo-200 hover:bg-indigo-500/10">
            <span aria-hidden="true">{open?'▾':'▸'}</span><span>{open?l.close:l.open}</span>
            <span className="font-normal text-slate-400">{l.video} {view.cuts.length} · {l.plan} {view.planned.length}</span>
        </button>
        {open&&<div id={id} className="border-t border-indigo-400/15 p-2">
            <div className="mb-2 flex gap-2 text-[11px]">
                {(['video','plan'] as const).map(value=><button type="button" key={value} aria-pressed={tab===value} onClick={()=>setTab(value)}
                    className={`rounded px-2 py-1 ${tab===value?'bg-indigo-500/30 text-indigo-100':'bg-white/5 text-slate-400'}`}>{l[value]} ({value==='video'?view.cuts.length:view.planned.length})</button>)}
            </div>
            {tab==='video'&&view.stale&&<p className="mb-2 text-xs text-amber-300" role="status">{l.stale}</p>}
            {tab==='plan'&&<p className="mb-2 text-[11px] text-slate-400">{l.planned}</p>}
            {!showing.length&&<p className="py-2 text-xs text-slate-400">{l.empty}</p>}
            {tab==='video'&&view.cuts.length>1&&<div className="mb-2 flex h-3 overflow-hidden rounded bg-slate-800" aria-label={l.video}>
                {view.cuts.map((cut,i)=><button type="button" key={cut.id} style={{width:`${(cut.end_frame-cut.start_frame)/view.frames*100}%`}}
                    aria-label={`${l.go} ${i+1}`} title={`${l.cut} ${i+1} · ${cutClock(cut.start_frame/view.fps)}`}
                    className="border-r border-black/40 bg-indigo-500/50 hover:bg-cyan-400/80" onClick={()=>{const seek=sceneCutSeek(cut,rows,start,view.fps);onSeek(seek.seconds,seek.subtitleIndex)}}/>)}
            </div>}
            <div className="grid grid-cols-1 gap-2 min-[500px]:grid-cols-2 xl:grid-cols-3">
                {showing.map((cut,i)=>{
                    const current=tab==='video'&&active&&seconds>=start+cut.start_frame/view.fps&&seconds<start+cut.end_frame/view.fps
                    const dialogue=sceneCutDialogue(cut,rows,start,view.fps,tab==='plan')
                    const body=<>
                        {tab==='video'&&<CutThumbnail projectId={project.id} thumbnail={cut.thumbnail} headers={headers} alt={`${l.image} ${number}-${i+1}`} failure={l.fail}/>}
                        <div className="flex items-center justify-between gap-1 text-[11px] font-bold"><span>{l.cut} {String(i+1).padStart(2,'0')}</span>{current&&<span className="text-cyan-300">{l.at}</span>}</div>
                        <div className="text-[10px] tabular-nums text-slate-400">{cutClock(cut.start_frame/view.fps)}–{cutClock(cut.end_frame/view.fps)}</div>
                        <div className="truncate text-xs text-slate-200" title={cut.title}>{cut.title}</div>
                        {tab==='plan'&&cut.framing&&<div className="text-[10px] text-slate-400">{cut.framing}</div>}
                        <div className="truncate text-[9px] text-indigo-300/70" title={cut.id}>{cut.id}</div>
                        {dialogue.length?<p className="line-clamp-3 text-[10px] leading-relaxed text-slate-300">{dialogue.map(r=>{const name=r.editor_speaker?.name||r.speaker||'';return `${name}${name?' · ':''}${r.text}`}).join(' / ')}</p>:<p className="text-[10px] text-slate-500">{l.none}</p>}
                    </>
                    return tab==='video'?<button type="button" key={cut.id} aria-label={`${l.go} ${number}-${i+1}`} aria-current={current?'true':undefined}
                        className={`space-y-1 rounded border p-2 text-left ${current?'border-cyan-400/70 bg-cyan-500/10':'border-white/10 hover:border-indigo-400/60'}`}
                        onClick={()=>{const seek=sceneCutSeek(cut,rows,start,view.fps);onSeek(seek.seconds,seek.subtitleIndex)}}>{body}</button>
                        :<article key={cut.id} className="space-y-1 rounded border border-white/10 bg-black/10 p-2">{body}</article>
                })}
            </div>
        </div>}
    </div>
}
