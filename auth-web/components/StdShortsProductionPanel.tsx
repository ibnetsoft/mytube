'use client'
import { useState, useEffect, useRef } from 'react'
import { SHORTS_STRUCTURES, shortsProductionForProject, type ShortsProduction } from '@/lib/stdShortsProduction'

export default function StdShortsProductionPanel({project,actualSeconds,headers,onSaved}:{project:any;actualSeconds?:number;headers:Record<string,string>;onSaved:(value:any)=>void}) {
    const saved=shortsProductionForProject(project)
    const [base,setBase]=useState(saved)
    const [plan,setPlan]=useState<ShortsProduction>(saved||{version:1,target_seconds:60,structure:'story_turn'})
    const [busy,setBusy]=useState(false),[message,setMessage]=useState('')
    const locked=Boolean(project.submitted_at)||['approved','canceled','review_requested'].includes(project.status)
    const alive=useRef(true)
    useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
    const actual=Number(actualSeconds||project.progress_payload?.audio_duration||0)
    return <section className="space-y-3 rounded-xl border border-cyan-500/25 bg-[#18202c] p-4 text-sm text-gray-100">
        <h2 className="font-semibold">쇼츠 분량·대본 구성</h2>
        <div className="flex flex-wrap items-end gap-4">
            <label>목표 길이 (초)<input aria-label="프로젝트 쇼츠 목표 길이" type="number" min={10} max={180} value={plan.target_seconds} disabled={busy||locked} onChange={e=>setPlan({...plan,target_seconds:Number(e.target.value)})} className="ml-2 w-20 rounded bg-slate-900 p-2"/></label>
            <label>대본 구성<select aria-label="프로젝트 쇼츠 대본 구성" value={plan.structure} disabled={busy||locked} onChange={e=>setPlan({...plan,structure:e.target.value as ShortsProduction['structure']})} className="ml-2 rounded bg-slate-900 p-2">{Object.entries(SHORTS_STRUCTURES).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
            <button disabled={busy||locked} type="button" className="rounded bg-cyan-700 px-3 py-2 disabled:opacity-40" onClick={async()=>{
                setBusy(true);setMessage('')
                try{const r=await fetch(`/api/std/projects/${project.id}/shorts-production`,{method:'PUT',headers,body:JSON.stringify({kind:'plan',base,plan})});const data=await r.json();if(!r.ok)throw Error(data.error);if(alive.current){setBase(data.shorts_production);onSaved(data);setMessage('기획 목표를 저장했습니다. 기존 대본·음성·타이밍은 유지됩니다.')}}
                catch(e:any){if(alive.current)setMessage(e.message)}finally{if(alive.current)setBusy(false)}
            }}>기획 목표 저장</button>
        </div>
        <p className="text-xs text-gray-400">도입 훅 → 핵심 전개 → 결말 · 설정 변경은 기존 대본을 자동으로 다시 쓰거나 녹음을 자르지 않습니다.</p>
        {actual>0&&<p className={actual>plan.target_seconds?'text-amber-200':'text-cyan-200'}>저장된 음성 {actual.toFixed(1)}초 / 목표 {plan.target_seconds}초{actual>plan.target_seconds?' · 목표 초과 구간을 대본·편집에서 검토해 주세요.':''}</p>}
        {message&&<p role="status">{message}</p>}
    </section>
}
