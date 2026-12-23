'use client'
import { useCallback, useEffect, useState } from 'react'
import { denyPollingSession, pollingSessionAllowed, startVisiblePolling } from '@/lib/stdVisiblePolling'

type Job={id:string;scene_number:number;status:string;title:string;error?:string;file_url?:string;sha256?:string;asset_id?:string}
function Candidate({job,headers,busy,onApply}:{job:Job;headers:Record<string,string>;busy:boolean;onApply:()=>void}) {
    const [url,setUrl]=useState(''),[played,setPlayed]=useState(false),[checked,setChecked]=useState(false),[error,setError]=useState('')
    const headerKey=JSON.stringify(headers)
    useEffect(()=>{
        const abort=new AbortController();let local='';setPlayed(false);setChecked(false);setUrl('');setError('')
        void(async()=>{try{
            const r=await fetch(job.file_url!,{headers:JSON.parse(headerKey),signal:abort.signal,cache:'no-store'})
            if(!r.ok)throw Error('영상 파일을 불러오지 못했습니다.')
            const bytes=await r.arrayBuffer(),sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
            if(sha!==job.sha256)throw Error('영상 파일 검증값이 일치하지 않습니다.')
            if(!abort.signal.aborted){local=URL.createObjectURL(new Blob([bytes],{type:'video/mp4'}));setUrl(local)}
        }catch(e:any){if(!abort.signal.aborted)setError(e.message)}})()
        return()=>{abort.abort();if(local)URL.revokeObjectURL(local)}
    },[job.file_url,job.sha256,headerKey])
    return <div className="space-y-2">{url&&<><video controls playsInline src={url} onEnded={()=>setPlayed(true)} className="max-h-80 w-full rounded"/><a href={url} download={`blender-scene-${job.scene_number}.mp4`} className="text-sky-300 underline">영상 다운로드</a></>}{error&&<p role="alert">{error}</p>}
        {job.status==='needs_review'&&<><label className="block text-xs"><input type="checkbox" disabled={!played} checked={checked} onChange={e=>setChecked(e.target.checked)}/> 전체 영상을 재생하고 제품·문구·수치·움직임을 확인했습니다.</label><button type="button" disabled={busy||!played||!checked} onClick={onApply} className="rounded bg-cyan-700 px-3 py-2 disabled:opacity-40">검수한 영상을 장면에 적용</button></>}
    </div>
}
export default function StdBlenderSceneGeneration({projectId,scenes,headers,onSceneReady}:{projectId:string;scenes:any[];headers:Record<string,string>;onSceneReady?:(job:Job)=>void}) {
    const [open,setOpen]=useState(false),[data,setData]=useState<any>(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
    const [number,setNumber]=useState(Number(scenes[0]?.scene_number)||1),[template,setTemplate]=useState('product_card'),[title,setTitle]=useState(''),[facts,setFacts]=useState(''),[motion,setMotion]=useState('hold'),[director,setDirector]=useState(false),[bars,setBars]=useState('')
    const endpoint=`/api/std/projects/${projectId}/blender-scene`,headerKey=JSON.stringify(headers)
    const read=useCallback(async(signal?:AbortSignal)=>{
        const session=JSON.parse(headerKey)
        if(!pollingSessionAllowed(session))throw denyPollingSession(session)
        const r=await fetch(endpoint,{headers:session,signal,cache:'no-store'})
        if(r.status===401)throw denyPollingSession(session)
        const j=await r.json()
        if(!r.ok)throw Error(j.error||'블렌더 제작 상태를 읽을 수 없습니다.')
        if(!signal?.aborted)setData(j)
        return j
    },[endpoint,headerKey])
    useEffect(()=>{if(!open)return;return startVisiblePolling(async signal=>{try{const j=await read(signal);return j.jobs.some((v:Job)=>['queued','processing'].includes(v.status))?5000:20000}catch(e:any){if(!signal.aborted)setError(e.message);throw e}},5000)},[open,read])
    async function request(body:any) {
        setBusy(true);setError('')
        try {
            const r=await fetch(endpoint,{method:'POST',headers:{...JSON.parse(headerKey),'Content-Type':'application/json'},body:JSON.stringify(body)}),j=await r.json()
            if(!r.ok)throw Error(j.error||'제작 요청을 처리하지 못했습니다.')
            if(body.action==='apply'&&j.job.status==='completed')onSceneReady?.(j.job)
            await read()
        }catch(e:any){setError(e.message)}finally{setBusy(false)}
    }
    const jobs=(data?.jobs||[]).filter((j:Job)=>j.scene_number===number)
    return <details className="rounded-xl border border-sky-500/30 bg-[#141b25] p-4 text-white" onToggle={e=>setOpen(e.currentTarget.open)}><summary className="cursor-pointer font-semibold text-sky-200">블렌더 · 제품 소개와 설명 그래픽 제작</summary>{open&&<div className="mt-4 space-y-3 text-sm">
        <p className="text-xs text-gray-300">확정 음성의 장면 길이에 맞춰 최대 15초 영상을 제작합니다. 제품 소개는 업로드한 원본 이미지를 사용합니다. 그래프 수치는 직접 입력하며, 기존 음성·자막은 유지합니다.</p>
        <p role="status" className="text-xs">{data?.worker_online?'제작 워커 연결됨':'제작 워커 연결 대기'}{data?.director_ready?' · 아스트라 6.3 연출 사용 가능':data?.worker_online?' · 아스트라 6.3 연결 대기':''}</p>
        <fieldset disabled={busy||data?.editable!==true} className="space-y-3">
            <label className="block">장면 <select value={number} onChange={e=>setNumber(Number(e.target.value))} className="rounded bg-slate-800 p-2">{scenes.map(s=><option key={s.id||s.scene_number} value={s.scene_number}>{s.scene_number} · {s.scene_title||'장면'}</option>)}</select></label>
            <label className="block">영상 종류 <select value={template} onChange={e=>setTemplate(e.target.value)} className="rounded bg-slate-800 p-2"><option value="product_card">제품 이미지 + 특징 소개</option><option value="bar_chart">수치 비교 막대 그래프</option></select></label>
            <label className="block">제목<input value={title} maxLength={60} onChange={e=>setTitle(e.target.value)} className="mt-1 block w-full rounded bg-slate-800 p-2"/></label>
            <label className="block">확인된 특징·설명 (한 줄에 하나)<textarea value={facts} maxLength={2000} rows={3} onChange={e=>setFacts(e.target.value)} className="mt-1 block w-full rounded bg-slate-800 p-2"/></label>
            {template==='bar_chart'&&<label className="block">항목과 수치 (한 줄에 ‘항목 = 숫자’)<textarea value={bars} rows={4} placeholder={'항목 A = 10\n항목 B = 20'} onChange={e=>setBars(e.target.value)} className="mt-1 block w-full rounded bg-slate-800 p-2"/></label>}
            <label className="block">카메라 <select value={motion} onChange={e=>setMotion(e.target.value)} className="rounded bg-slate-800 p-2"><option value="hold">고정</option><option value="push_in">천천히 가까이</option></select></label>
            <label className="block text-xs"><input type="checkbox" checked={director} disabled={!data?.director_ready&&!director} onChange={e=>setDirector(e.target.checked)}/> 아스트라 6.3으로 특징과 강조색 선택</label>
            <button type="button" disabled={!data?.worker_online||(director&&!data?.director_ready)||!title.trim()||!facts.trim()||jobs.some((j:Job)=>['queued','processing'].includes(j.status))} onClick={()=>{
                const values=template==='bar_chart'?bars.split('\n').filter(s=>s.trim()).map(s=>{const i=s.lastIndexOf('=');return {label:i>0?s.slice(0,i).trim():'',value:Number(i>0?s.slice(i+1).replaceAll(',',''):NaN)}}):[]
                void request({action:'generate',scene_number:number,settings:{template,title,facts,motion,director,bars:values}})
            }} className="rounded bg-sky-700 px-4 py-2 disabled:opacity-40">장면 영상 제작</button>
        </fieldset>
        {error&&<p role="alert" className="text-rose-200">{error}</p>}
        {jobs.slice(0,5).map((job:Job)=><div key={job.id} className="space-y-2 rounded border border-white/10 p-3"><p>{job.title} · {({queued:'제작 대기',processing:'장면 제작 중',needs_review:'영상 검수 필요',completed:'장면 적용 완료',failed:'제작 확인 필요',cancelled:'취소됨'} as Record<string,string>)[job.status]}</p>{job.error&&<p role="alert" className="text-xs text-rose-200">{job.error}</p>}
            {job.file_url&&<Candidate job={job} headers={headers} busy={busy} onApply={()=>void request({action:'apply',job_id:job.id,sha256:job.sha256,actual_playback_reviewed:true})}/>}
            {['queued','processing','needs_review'].includes(job.status)&&<button disabled={busy} type="button" onClick={()=>void request({action:'cancel',job_id:job.id})}>작업 취소</button>}
            {job.status==='failed'&&<button disabled={busy} type="button" onClick={()=>void request({action:'retry',job_id:job.id})}>같은 설정으로 다시 제작</button>}
        </div>)}
    </div>}</details>
}
