'use client'

import { useCallback, useEffect, useState } from 'react'
import { startVisiblePolling } from '@/lib/stdVisiblePolling'
import { REVIEW_SOURCE_SIZE_MESSAGE, validReviewSourceUpload } from '@/lib/stdWebtoonReviewUpload'

type Status = {
    updated_at: string; enabled: boolean
    source_text?: {number:number;quotes:{id:string;text:string;speaker:string;kind:string;source_name:string;layer_path:string}[]}[]
    sources: { id: string; number: number; name: string }[]
    scenes: { number: number; title: string; selected: string[] }[]
    run: { id: string; state: string; error?: string; connection_error?: string; final?: unknown } | null
    plans: { number: number; state: string; shots: number; captions: number; bubbles: number; quality_notes: string[]; error?: string }[]
}
const labels: Record<string,string> = { planning:'원본 분석·리뷰 연출 준비', submitting:'최종 음성·원본 확인 후 렌더 제출', queued:'영상 제작 큐 연결 완료', complete:'최종 영상 등록 완료', needs_attention:'보완 필요', canceled:'중단됨' }

export default function StdWebtoonReview({ projectId, headers, disabled, onSaved }: { projectId: string; headers: Record<string,string>; disabled: boolean; onSaved?: () => Promise<unknown> }) {
    const [status,setStatus]=useState<Status|null>(null), [selected,setSelected]=useState<Record<string,string[]>>({})
    const [busy,setBusy]=useState(false), [error,setError]=useState(''), [open,setOpen]=useState(false)
    const [uploading,setUploading]=useState<number|null>(null)
    const headerKey=JSON.stringify(headers)
    const request=useCallback(async(body?:object,signal?:AbortSignal):Promise<Status>=>{
        const response=await fetch(`/api/std/projects/${encodeURIComponent(projectId)}/webtoon-review`,{ method:body?'POST':'GET',headers:{...JSON.parse(headerKey),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal })
        const data=await response.json()
        if(!response.ok)throw Error(data.error||'리뷰 제작 현황을 불러오지 못했습니다.')
        return data
    },[projectId,headerKey])
    useEffect(()=>{
        if(!open)return
        let active=true
        const stop=startVisiblePolling(async signal=>{
            try {
            let data=await request(undefined,signal)
            if(data.run&&['planning','submitting','queued'].includes(data.run.state)) data=await request({action:'advance',run_id:data.run.id},signal)
            if(active){setStatus(data);setSelected(previous=>Object.keys(previous).length?previous:Object.fromEntries(data.scenes.map(s=>[s.number,s.selected])));setError('')}
            return data.run&&['planning','submitting','queued'].includes(data.run.state)?15000:120000
            } catch(e) { if(active)setError(e instanceof Error?e.message:'리뷰 제작 현황 확인 실패');throw e }
        },15000)
        return()=>{active=false;stop()}
    },[open,request])
    const start=async()=>{
        if(!status)return
        setBusy(true);setError('')
        try { const data=await request({action:'start',expected_updated_at:status.updated_at,sources:selected});setStatus(data);await onSaved?.() }
        catch(e){setError(e instanceof Error?e.message:'자동 제작 시작 실패')}
        finally{setBusy(false)}
    }
    const running=Boolean(status?.run&&['planning','submitting','queued'].includes(status.run.state))
    const upload=async(number:number,files:FileList|null)=>{
        if(!files?.length)return
        if(files.length+(selected[String(number)]?.length||0)>8){setError('한 씬에 원본을 최대 8개 선택할 수 있습니다.');return}
        setUploading(number);setBusy(true);setError('')
        try {
            for(const file of Array.from(files)){
                if(!validReviewSourceUpload(file.name,file.size))throw Error(REVIEW_SOURCE_SIZE_MESSAGE)
                const base=`/api/std/projects/${encodeURIComponent(projectId)}/webtoon-review/sources`,payload={scene_number:number,file_name:file.name,file_size:file.size}
                const initResponse=await fetch(base,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({action:'init',...payload})}),init=await initResponse.json()
                if(!initResponse.ok)throw Error(init.error)
                const put=await fetch(init.storage_upload_url,{method:'PUT',headers:{'Content-Type':init.mime_type},body:file})
                if(!put.ok)throw Error(`${file.name} 업로드에 실패했습니다.`)
                const complete=await fetch(base,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({action:'complete',claim_id:init.claim_id})}),done=await complete.json()
                if(!complete.ok)throw Error(done.error)
                // Persist each successful selection even if a later upload fails.
                setSelected(previous=>({...previous,[number]:[...new Set([...(previous[String(number)]||[]),done.asset.id])]}))
            }
            setStatus(await request());await onSaved?.()
        }catch(e){setError(e instanceof Error?e.message:'원본 등록 실패');try{setStatus(await request())}catch{}}
        finally{setUploading(null);setBusy(false)}
    }
    return <details className="rounded-xl border border-amber-400/40 bg-slate-900 p-4 text-sm text-white" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer font-bold text-amber-200">웹툰 리뷰 자동 제작</summary>
        <div className="mt-3 space-y-3">
            <p>등록한 웹툰 원본과 확정 음성으로 컷 선택·클로즈업·순차 공개·말풍선 강조·포인트 자막을 준비하고 최종 영상을 제작합니다.</p>
            <p className="text-xs text-slate-400">대본과 음성을 먼저 확정하세요. 한 씬에 원본을 1~8개 사용할 수 있습니다. 글자 영역이 명확한 말풍선만 흐리게 했다가 대사에 맞춰 공개하며, 불확실한 강조는 품질 메모에 남깁니다. 등록된 편집 효과음은 필요한 시점에 사용하고 기존 음악·효과음은 유지합니다.</p>
            {status&&<>
                {Boolean(status.source_text?.length)&&<details className="rounded border border-emerald-400/30 p-3"><summary className="cursor-pointer font-semibold text-emerald-200">원작 문장 잠금 · {status.source_text!.reduce((n,s)=>n+s.quotes.length,0)}개</summary><p className="my-2 text-xs text-slate-400">대조한 원문을 보존합니다. 제작 전과 렌더 입력에서 자막 문장과 원본 변경을 확인합니다.</p>{status.source_text!.map(s=><div key={s.number} className="space-y-2">{s.quotes.map(q=><div key={q.id} className="border-t border-white/10 py-2"><p className="text-xs text-slate-400">{s.number}번 · {q.speaker} · {q.kind==='dialogue'?'원작 대사':q.kind==='thought'?'원작 속마음':'원작 설명문'} · {q.source_name}</p><p>{q.text}</p></div>)}</div>)}</details>}

                <fieldset disabled={busy||disabled||running} className="max-h-72 space-y-3 overflow-y-auto">
                    <legend className="mb-2 font-semibold">씬별 사용할 원본</legend>
                    {status.scenes.map(scene=><div key={scene.number} className="rounded border border-white/10 p-2">
                        <p className="mb-1 font-medium">{scene.number}번 · {scene.title||'웹툰 컷'}</p>
                        <div className="flex flex-wrap gap-2">{status.sources.filter(a=>a.number===scene.number||selected[String(scene.number)]?.includes(a.id)).map(asset=><label key={asset.id} className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-xs">
                            <input type="checkbox" checked={selected[String(scene.number)]?.includes(asset.id)||false} onChange={e=>setSelected(previous=>({...previous,[scene.number]:e.target.checked?[...(previous[String(scene.number)]||[]),asset.id]:(previous[String(scene.number)]||[]).filter(id=>id!==asset.id)}))}/>{asset.name}
                        </label>)}</div>
                        {!status.sources.some(a=>a.number===scene.number)&&<p className="text-xs text-amber-200">이 씬의 웹툰 원본 이미지를 등록하세요.</p>}
                        <label className="mt-2 block text-xs text-amber-200">{uploading===scene.number?'원본 등록 중…':'이 씬에 원본 추가 · 여러 파일 선택 가능'}<input aria-label={`${scene.number}번 씬 리뷰 원본 추가`} type="file" multiple accept=".png,.jpg,.jpeg,.webp,.psd" className="mt-1 block text-xs" onChange={event=>{void upload(scene.number,event.target.files);event.target.value=''}}/></label>
                    </div>)}
                </fieldset>
                <button type="button" disabled={busy||disabled||running||!status.scenes.length||status.scenes.some(s=>!selected[String(s.number)]?.length||selected[String(s.number)].length>8)} onClick={()=>void start()} className="rounded bg-amber-700 px-4 py-2 font-semibold disabled:opacity-40">{busy?'제작 요청 중…':'선택한 원본으로 자동 제작 시작'}</button>
                {status.run&&<div role="status" className="rounded border border-amber-400/20 p-3">
                    <p>{labels[status.run.state]||status.run.state}</p>
                    {status.run.error&&<p role="alert" className="mt-1 text-amber-200">{status.run.error}</p>}
                    {status.run.connection_error&&<p className="mt-1 text-amber-200">{status.run.connection_error}</p>}
                    {status.run.state==='complete'&&<p>기존 완성 영상 화면에서 재생·다운로드할 수 있습니다. 게시와 업로드는 별도입니다.</p>}
                    {status.run.state==='planning'&&<button type="button" disabled={busy} className="mt-2 underline" onClick={async()=>{setBusy(true);try{setStatus(await request({action:'cancel',run_id:status.run!.id}));await onSaved?.()}catch(e){setError(e instanceof Error?e.message:'중단 실패')}finally{setBusy(false)}}}>자동 제출 중단</button>}
                </div>}
                {Boolean(status.plans.length)&&<ul className="max-h-64 space-y-2 overflow-y-auto text-xs">{status.plans.map(plan=><li key={plan.number} className="border-b border-white/10 pb-2">
                    {plan.number}번 · {plan.state==='ready'?`연출 준비 완료 · ${plan.shots}숏 · 강조 자막 ${plan.captions}개 · 말풍선 ${plan.bubbles}개`:plan.state==='processing'?'원본 분석 중':plan.state==='failed'?'보완 필요':'준비 대기'}
                    {plan.error&&<p className="text-amber-200">{plan.error}</p>}{plan.quality_notes.map((note,index)=><p key={index} className="text-slate-400">{note}</p>)}
                </li>)}</ul>}
            </>}
            {!status&&!error&&<p>원본과 제작 상태를 확인하는 중…</p>}
            {error&&<p role="alert" className="text-amber-200">{error}</p>}
        </div>
    </details>
}
