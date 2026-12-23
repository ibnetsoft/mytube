'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import {CheckCircle2,Clapperboard,RefreshCw,X} from 'lucide-react'
import {startVisiblePolling,pollingSessionAllowed,denyPollingSession} from '@/lib/stdVisiblePolling'
import {createSceneEffectUi} from '@/lib/stdSceneEffectUi'
import type {SupportedLocale} from '@/lib/i18n'
import StdSceneVideoBatchProgress from './StdSceneVideoBatchProgress'
import type {VideoBatch,VideoJob} from '@/lib/stdSceneVideoBatchState'
export type SceneVideoTask=VideoJob
export default function StdSceneVideoTasks({projectId,headers,locale,onRefresh}:{projectId:string;headers:Record<string,string>;locale:SupportedLocale;onRefresh:(scene:number)=>Promise<unknown>}){
    const ui=createSceneEffectUi(locale)
    const [notices,setNotices]=useState<SceneVideoTask[]>([])
    const [refreshing,setRefreshing]=useState('')
    const [jobs,setJobs]=useState<VideoJob[]>([]),[batches,setBatches]=useState<VideoBatch[]>([])
    const seen=useRef(new Set<string>()),refresh=useRef(onRefresh),poll=useRef<()=>void>()
    refresh.current=onRefresh
    const headerKey=JSON.stringify(headers)
    const refreshTimer=useRef<ReturnType<typeof setTimeout>>()
    const requestRefresh=useCallback(()=>{
        clearTimeout(refreshTimer.current)
        refreshTimer.current=setTimeout(()=>poll.current?.(),120)
    },[])
    useEffect(()=>()=>clearTimeout(refreshTimer.current),[projectId,headerKey])
    const key=`air:scene-video-seen:v1:${projectId}`
    useEffect(()=>{seen.current=new Set();setNotices([]);setJobs([]);setBatches([]);try{seen.current=new Set(JSON.parse(localStorage.getItem(key)||'[]'))}catch{}},[key])
    const accept=useCallback((jobs:SceneVideoTask[],grouped=new Set<string>())=>{
        const fresh=jobs.filter(job=>!grouped.has(job.id)&&['ready','failed','stale','needs_attention'].includes(job.state)&&!seen.current.has(job.id+':'+job.state)
            &&Date.parse(job.created_at)>Date.now()-7*86400000)
        if(!fresh.length)return
        for(const job of fresh)seen.current.add(job.id+':'+job.state)
        try{localStorage.setItem(key,JSON.stringify([...seen.current].slice(-200)))}catch{}
        setNotices(previous=>[...fresh,...previous.filter(job=>!fresh.some(item=>item.id===job.id))].slice(0,5))
    },[key])
    useEffect(()=>{
        const requestHeaders=JSON.parse(headerKey)
        if(!projectId||!pollingSessionAllowed(requestHeaders))return
        const stop=startVisiblePolling(async signal=>{
            const response=await fetch(`/api/std/projects/${encodeURIComponent(projectId)}/scene-video`,{headers:JSON.parse(headerKey),signal,cache:'no-store'})
            if(response.status===401||response.status===403)throw denyPollingSession(requestHeaders)
            if(!response.ok)throw Error('영상 작업 상태 조회 실패')
            const data=await response.json()
            if(!signal.aborted){
                setJobs(data.jobs||[]);setBatches(data.batches||[])
                const grouped=new Set<string>((data.batches||[]).flatMap((b:VideoBatch)=>b.results.map(r=>r.job_id).filter(Boolean)))
                accept(data.jobs||[],grouped)
                window.dispatchEvent(new CustomEvent('air:scene-video-status',{detail:{projectId,jobs:data.jobs||[]}}))
            }
            return(data.jobs||[]).some((job:SceneVideoTask)=>['queued','processing'].includes(job.state))?3000:60000
        },3000)
        poll.current=stop.refresh
        return()=>{poll.current=undefined;stop()}
    },[projectId,headerKey,accept])
    useEffect(()=>{
        const listener=(event:Event)=>{const data=(event as CustomEvent).detail;if(data?.projectId===projectId){
            requestRefresh()
            if(data.job?.state==='ready')accept([data.job])
            else setNotices(previous=>[{...data.job,state:'accepted'},...previous.filter(job=>job.id!==data.job?.id)].slice(0,5))
        }}
        window.addEventListener('air:scene-video-requested',listener)
        return()=>window.removeEventListener('air:scene-video-requested',listener)
    },[projectId,accept,requestRefresh])
    useEffect(()=>{
        const listener=(event:Event)=>{const d=(event as CustomEvent).detail;if(d?.projectId===projectId&&d.batch){setBatches(prev=>[d.batch,...prev.filter(b=>b.id!==d.batch.id)].slice(0,5));requestRefresh()}}
        window.addEventListener('air:scene-video-batch-requested',listener);return()=>window.removeEventListener('air:scene-video-batch-requested',listener)
    },[projectId,requestRefresh])
    if(!notices.length&&!batches.length)return null
    return <aside aria-label={ui('영상 작업 알림')} className="fixed bottom-5 right-5 z-[80] flex max-h-[75dvh] w-[min(26rem,calc(100vw-2.5rem))] flex-col gap-3 overflow-y-auto">
        <StdSceneVideoBatchProgress projectId={projectId} batches={batches} jobs={jobs} headers={headers} locale={locale} onRefresh={n=>refresh.current(n)} onCancelled={id=>setJobs(prev=>prev.map(j=>j.id===id?{...j,state:'cancelled'}:j))}/>
        {notices.map(job=><section key={job.id} role="status" className="rounded-xl border border-violet-300/25 bg-[#171e2b] p-4 text-sm text-slate-100 shadow-2xl">
            <div className="flex items-start gap-2">{job.state==='ready'?<CheckCircle2 size={18} className="text-emerald-300"/>:<Clapperboard size={18} className="text-violet-300"/>}
                <div className="min-w-0 flex-1"><p className="font-semibold">{ui(job.state==='ready'?'씬 {scene} 영상 생성 완료':job.state==='accepted'?'씬 {scene} 영상 작업 접수':'씬 {scene} 영상 작업 확인 필요',{scene:job.scene_number})}</p>
                    <p className="mt-1 text-xs leading-5 text-slate-400">{job.state==='ready'?ui('프롬프트와 영상클립이 준비됐습니다. 씬 새로고침으로 확인하세요.'):job.state==='accepted'?ui('창을 닫아도 작업은 계속됩니다. 완료되면 알려 드립니다.'):ui(job.error||'영상 작업 상태를 확인하세요.')}</p></div>
                <button aria-label={ui('알림 닫기')} onClick={()=>setNotices(previous=>previous.filter(item=>item.id!==job.id))} className="p-1 text-slate-400"><X size={15}/></button>
            </div>
            {job.state==='ready'&&job.result?.prompt&&<details className="mt-3 text-xs text-slate-300"><summary className="cursor-pointer">{ui('작성된 영상 프롬프트')}</summary><pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap font-sans leading-5">{job.result.prompt}</pre></details>}
            {job.state==='ready'&&<button disabled={refreshing===job.id} onClick={async()=>{setRefreshing(job.id);try{if(await refresh.current(job.scene_number)!==false)setNotices(previous=>previous.filter(item=>item.id!==job.id))}catch{/* Keep the completed result visible if its media refresh fails. */}finally{setRefreshing('')}}} className="mt-3 inline-flex items-center gap-2 rounded-lg bg-violet-700 px-3 py-2 text-xs disabled:opacity-40"><RefreshCw size={13} className={refreshing===job.id?'animate-spin':''}/>{ui('이 씬 새로고침')}</button>}
        </section>)}
    </aside>
}
