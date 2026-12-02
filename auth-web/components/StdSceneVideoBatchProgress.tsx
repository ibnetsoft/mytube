'use client'
import {useEffect,useRef,useState} from 'react'
import {Clapperboard,RefreshCw} from 'lucide-react'
import type {SupportedLocale} from '@/lib/i18n'
import {batchVideoCounts,batchVideoRows,type VideoBatch,type VideoJob} from '@/lib/stdSceneVideoBatchState'
import {videoBatchUi} from '@/lib/stdSceneVideoBatchCopy'

export function StdSceneVideoStatus({projectId,scene,locale}:{projectId:string;scene:number;locale:SupportedLocale}){
    const [state,setState]=useState(''),t=videoBatchUi(locale)
    useEffect(()=>{
        setState('')
        const listener=(event:Event)=>{
            const d=(event as CustomEvent).detail;if(d?.projectId!==projectId)return
            const latest=(d.jobs as VideoJob[]).filter(j=>j.scene_number===scene).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at))[0]
            setState(latest?.state||'')
        }
        window.addEventListener('air:scene-video-status',listener);return()=>window.removeEventListener('air:scene-video-status',listener)
    },[projectId,scene])
    if(!state)return null
    return <span role="status" aria-label={t('scene',{scene})+' '+t('tasks')} className={`inline-flex rounded px-2 py-1 text-[11px] ${state==='ready'?'bg-emerald-500/10 text-emerald-200':['failed','stale','needs_attention'].includes(state)?'bg-amber-500/10 text-amber-200':'bg-violet-500/10 text-violet-200'}`}>{t((['queued','processing','ready','failed','stale','needs_attention','cancelled'].includes(state)?state:'waiting') as 'queued')}</span>
}

export default function StdSceneVideoBatchProgress({projectId,batches,jobs,headers,locale,onRefresh,onCancelled}:{projectId:string;batches:VideoBatch[];jobs:VideoJob[];headers:Record<string,string>;locale:SupportedLocale;onRefresh:(scene:number)=>Promise<unknown>;onCancelled:(id:string)=>void}){
    const t=videoBatchUi(locale),[busy,setBusy]=useState(''),[error,setError]=useState(''),[collapsed,setCollapsed]=useState(false),locked=useRef(false)
    async function cancel(id:string){
        if(locked.current)return;locked.current=true;setBusy(id);setError('')
        try{
            const response=await fetch(`/api/std/projects/${encodeURIComponent(projectId)}/scene-video`,{method:'PATCH',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({job_id:id})})
            const data=await response.json();if(!response.ok)throw Error(data.error||t('cancelError'));onCancelled(id)
        }catch(e){setError(e instanceof Error?e.message:t('cancelError'))}finally{locked.current=false;setBusy('')}
    }
    if(!batches.length)return null
    return <section aria-label={t('tasks')} className="rounded-xl border border-violet-300/25 bg-[#171e2b] p-4 text-sm text-slate-100 shadow-2xl">
        <button type="button" aria-expanded={!collapsed} aria-label={t(collapsed?'show':'hide')} onClick={()=>setCollapsed(value=>!value)} className="flex w-full items-center gap-2 text-left font-semibold"><Clapperboard size={17} className="text-violet-300"/>{t('tasks')}<span className="ml-auto text-xs text-slate-400">{batches.length}</span></button>
        {!collapsed&&<div className="mt-3 space-y-3">{batches.map(batch=>{
            const rows=batchVideoRows(batch,jobs),counts=batchVideoCounts(batch,jobs),failed=rows.filter(r=>['failed','stale','needs_attention','skipped'].includes(r.state))
            return <details key={batch.id} className="rounded-lg border border-white/10 bg-black/10 p-3">
                <summary className="cursor-pointer"><span className="font-medium">{t(counts.done?'done':'batch')}</span><p role="status" className="mt-1 text-xs leading-5 text-slate-400">{t('progress',{total:counts.total,ready:counts.ready,processing:counts.processing,queued:counts.queued,failed:counts.failed,cancelled:counts.cancelled})}</p></summary>
                <p className="mt-3 text-xs leading-5 text-slate-400">{t('cancelHint')}</p>
                <ul className="mt-2 max-h-64 space-y-2 overflow-y-auto">{rows.map(row=><li key={row.scene_number} className="rounded-lg bg-white/[0.025] p-2">
                    <div className="flex items-center justify-between gap-2"><span>{t('scene',{scene:row.scene_number})} · {t((row.state==='submitting'?'waiting':row.state) as 'queued')}</span>
                        {row.job&&['queued','processing'].includes(row.state)&&<button disabled={Boolean(busy)} onClick={()=>void cancel(row.job!.id)} aria-label={t('cancel',{scene:row.scene_number})} className="rounded border border-white/15 px-2 py-1 text-xs disabled:opacity-40">{t('cancel',{scene:row.scene_number})}</button>}
                        {row.state==='ready'&&<button disabled={Boolean(busy)} aria-label={t('refresh',{scene:row.scene_number})} className="rounded bg-violet-700 p-1.5 disabled:opacity-40" onClick={async()=>{
                            setBusy('refresh:'+row.scene_number)
                            try{await onRefresh(row.scene_number)}catch{setError(t('loadingError'))}finally{setBusy('')}
                        }}><RefreshCw size={14}/></button>}
                    </div>
                    {row.error&&<p className="mt-1 text-xs leading-5 text-amber-200">{row.error}</p>}
                    {row.job?.result?.prompt&&<details className="mt-2 text-xs"><summary className="cursor-pointer text-slate-400">{t('individual',{scene:row.scene_number})}</summary><p className="mt-1 whitespace-pre-wrap leading-5 text-slate-300">{row.job.result.prompt}</p></details>}
                </li>)}</ul>
                {failed.length>0&&<button className="mt-3 rounded-lg bg-violet-700 px-3 py-2 text-xs" onClick={()=>window.dispatchEvent(new CustomEvent('air:scene-video-retry',{detail:{projectId,initial:batch.input,targets:failed.map(r=>({scene_number:r.scene_number,scene_seconds:r.scene_seconds,instructions:r.instructions,retry_of:r.job?.id||null}))}}))}>{t('retryFailed')}</button>}
            </details>
        })}</div>}
        {error&&<p role="alert" className="mt-3 text-xs text-amber-200">{error}</p>}
    </section>
}
