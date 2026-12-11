'use client'
import {useEffect,useRef,useState} from 'react'
type Job={id:string;scene_number:number;state:string;progress?:string;error?:string;quality_notes?:unknown[]}
const active=(j:Job)=>['queued','processing','prepared'].includes(j.state)
export default function StdVideoToonPreparation({projectId,headers,scene,expected,jobs,dirty,disabled,onFinished}:{projectId:string;headers:Record<string,string>;scene:number;expected:string;jobs:Job[];dirty:boolean;disabled:boolean;onFinished:()=>Promise<void>}){
    const [items,setItems]=useState(jobs),[direction,setDirection]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('')
    const api=`/api/std/projects/${encodeURIComponent(projectId)}/video-toon`,key=JSON.stringify(headers),callback=useRef(onFinished)
    useEffect(()=>{callback.current=onFinished},[onFinished])
    useEffect(()=>setItems(jobs),[jobs])
    useEffect(()=>{
        const abort=new AbortController()
        void fetch(api+'?preparation_status=1',{headers:JSON.parse(key),signal:abort.signal}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error);if(abort.signal.aborted)return;setItems(d.preparations||[]);if(d.updated_at!==expected&&(d.preparations||[]).some((j:Job)=>j.state==='applied'))await callback.current()}).catch(e=>{if(!abort.signal.aborted)setError(e.message)})
        return()=>abort.abort()
    },[api,key,expected])
    const running=items.find(active),runningId=running?.id
    useEffect(()=>{
        if(!runningId)return
        const abort=new AbortController();let timer:ReturnType<typeof setTimeout>,stopped=false
        const tick=async()=>{try{const r=await fetch(api+'?preparation_status=1',{headers:JSON.parse(key),signal:abort.signal});const d=await r.json();if(!r.ok)throw Error(d.error);if(stopped)return;setItems(d.preparations||[]);setError('');const job=(d.preparations||[]).find((j:Job)=>j.id===runningId);if(job&&!active(job)){await callback.current();return}}catch(e:any){if(!abort.signal.aborted)setError(e.message)}if(!stopped)timer=setTimeout(tick,4000)}
        timer=setTimeout(tick,1500);return()=>{stopped=true;abort.abort();clearTimeout(timer)}
    },[api,key,runningId])
    const request=async(body:object)=>{setBusy(true);setError('');try{const r=await fetch(api,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw Error(d.error);const next=await fetch(api+'?preparation_status=1',{headers});const status=await next.json();if(!next.ok)throw Error(status.error);setItems(status.preparations||[]);if('canceled' in d)await callback.current()}catch(e:any){setError(e.message)}finally{setBusy(false)}}
    return <section className="rounded border border-cyan-400/25 p-3 space-y-3" aria-label="연기 원화 자동 준비">
        <p className="font-medium text-cyan-100">필요한 연기 원화 자동 준비·연결</p>
        <p className="text-xs text-slate-300">저장한 기본 인물·배경과 앞뒤 대본을 보고 필요한 시점·표정·손/기존 소품 상태를 준비합니다. 실제 새 그림 검수를 통과하면 이 씬에 연결합니다. 확정 음성과 대사는 보존됩니다.</p>
        <label className="block text-sm">추가 연출 요청 <textarea aria-label="자동 연기 추가 요청" value={direction} maxLength={4000} onChange={e=>setDirection(e.target.value)} disabled={busy||Boolean(running)||disabled} className="mt-1 w-full rounded border border-white/20 bg-slate-900 p-2" placeholder="예: 상대 말이 끝난 뒤 잠깐 의심하는 표정으로 보고, 다음 대사에서 원래 시선으로 돌아온다."/></label>
        <button type="button" disabled={dirty||disabled||busy||Boolean(running)} className="rounded bg-cyan-800 px-3 py-2 text-sm disabled:opacity-50" onClick={()=>void request({action:'prepare',scene_number:scene,direction,expected_updated_at:expected})}>연기 원화 자동 준비·연결</button>
        {dirty&&<p className="text-xs text-amber-200">변경한 구성을 저장한 뒤 자동 준비를 요청하세요. 준비 중에 편집한 내용은 자동으로 덮어쓰지 않습니다.</p>}
        {items.filter(j=>j.scene_number===scene||active(j)).slice(0,5).map(j=><div key={j.id} className="text-sm" role="status"><span>{j.scene_number}씬 · {j.progress||j.state}</span>{j.error&&<p className="text-amber-200">{j.error}</p>}{Boolean(j.quality_notes?.length)&&<details className="text-xs text-amber-200"><summary className="cursor-pointer">실제 후보 검수·보완 이력 {j.quality_notes!.length}건</summary><ul className="ml-4 list-disc">{j.quality_notes!.flatMap((n:any,index)=>Array.isArray(n?.review?.critical_issues)?n.review.critical_issues.filter((issue:unknown)=>typeof issue==='string').map((issue:string,i:number)=><li key={`${index}-${i}`}>{issue}</li>):[])}</ul></details>}{active(j)&&<button type="button" disabled={busy} className="ml-3 underline" onClick={()=>void request({action:'cancel_preparation',job_id:j.id})}>자동 준비 취소</button>}</div>)}
        {error&&<p role="alert" className="text-sm text-amber-200">{error}</p>}
    </section>
}
