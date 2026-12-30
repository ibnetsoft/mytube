'use client'
import {useEffect,useState} from 'react'
import {ArrowUpRight, CalendarDays, ChevronRight, CircleAlert, CircleCheck, Plus, RefreshCw} from 'lucide-react'
import {labels,names,type Snapshot} from '@/lib/productionLabels'
import type {DailySeries} from '@/lib/dailySeries'
import {categoryArt,categoryPreset,defaultVideoCategories} from '@/lib/videoCategories'
import type {Destination} from './StudioFrame'
import ui from './StudioFrame.module.css'

type WebJob={id:string;day:string;category:string;phase:string;detail:string;video?:string}
type WebData={schedules:{series:string;category:string;production:string;enabled:boolean}[];jobs:WebJob[]}
type ChatData={series:DailySeries[];managed:boolean}
type PcSummary=Pick<Snapshot,'at'|'items'>
type Info={web?:WebData;chat?:ChatData;pc?:PcSummary;missing?:boolean;at:number}
const stamp=(at:number)=>new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(at)
const important=['verify','review','access','retry','unknown']
const covers=new Map(defaultVideoCategories.map(c=>[categoryPreset(c)?.asset,categoryArt(c)]))

export default function StudioOverview({headers,go,work,delegated,projects,open,goProject,projectError}:{
    headers:Record<string,string>;go:(to:Destination)=>void;work:boolean;delegated:boolean
    projects:{id:string;title:string;date:string;complete:boolean}[];open:()=>void;goProject:(id:string)=>void;projectError:string
}){
    const [data,setData]=useState<Info>()
    const [tick,setTick]=useState(0)
    const [pending,setPending]=useState(true)
    const [filter,setFilter]=useState('전체')
    useEffect(()=>{
        if(delegated)return
        const ctl=new AbortController()
        async function get<T>(url:string):Promise<T|undefined>{
            try{
                const r=await fetch(url,{headers,signal:ctl.signal,cache:'no-store'})
                if(r.ok)return await r.json() as T
            }catch{/* Keep independent sources available during a partial outage. */}
        }
        async function refresh(){
            setPending(true)
            const [web,chat]=await Promise.all([get<WebData>('/api/std/web-series'),get<ChatData>('/api/std/daily-series')])
            const state=chat?.managed?await get<{snapshot:PcSummary|null}>('/api/std/daily-series/overview'):undefined
            if(!ctl.signal.aborted){
                setData({web,chat,pc:state?.snapshot??undefined,missing:state?.snapshot===null,at:Date.now()})
                setPending(false)
            }
        }
        void refresh()
        const timer=window.setTimeout(()=>{if(!document.hidden)setTick(v=>v+1)},120000)
        const resume=()=>{if(!document.hidden)setTick(v=>v+1)}
        document.addEventListener('visibilitychange',resume)
        return ()=>{ctl.abort();clearTimeout(timer);document.removeEventListener('visibilitychange',resume)}
    },[headers,delegated,tick])
    const {web,chat,pc}=data||{}
    const stale=pc && Date.now()-pc.at>35*60000
    const schedules=[
        ...(chat?.series||[]).map(s=>({...s,source:'제작 채팅'})),
        ...(web?.schedules||[]).map(s=>({...s,id:s.series,name:s.category,source:'웹'}))
    ].sort((a,b)=>Number(b.enabled)-Number(a.enabled)||a.production.localeCompare(b.production))
    const jobs=web?.jobs||[]
    const entries=pc?.items||[]
    const alerts=entries.filter(i=>important.includes(i.status))
    const issues=jobs.filter(j=>j.phase==='확인 필요')
    const unavailable=(!chat||!web||(chat.managed&&(!pc||stale)))
    const registered=entries.filter(i=>i.status==='registered').length+jobs.filter(j=>j.phase==='완료').length
    const running=entries.filter(i=>i.status==='working').length+jobs.filter(j=>['장면 제작','최종 편집','업로드'].includes(j.phase)).length
    const shown=projects.filter(p=>filter==='전체'||(p.complete?'완료':'미완료')===filter)
    const metrics=[
        ['활성 예약',chat&&web?schedules.filter(s=>s.enabled).length:'—',CalendarDays],
        ['제작 중',unavailable?'—':running,RefreshCw],
        ['등록 완료',unavailable?'—':registered,CircleCheck],
        ['확인 필요',unavailable?'—':alerts.length+issues.length,CircleAlert]
    ] as const
    const recent=<section className={ui.panel}>
        <header><h2>{work?'프로젝트':'최근 프로젝트'}</h2><button onClick={work?open:()=>go('work')}>{work?'상세 목록 열기':'내 작업'} <ChevronRight size={16}/></button></header>
        {work&&<div className={ui.filters}>{['전체','미완료','완료'].map(f=><button key={f} aria-pressed={filter===f} onClick={()=>setFilter(f)}>{f}</button>)}</div>}
        {projectError&&<p role="alert">{projectError}</p>}
        {!projectError&&!shown.length&&<p>표시할 프로젝트가 없습니다.</p>}
        {shown.slice(0,work?shown.length:4).map(p=><button key={p.id} className={ui.row} onClick={()=>goProject(p.id)}>
            <span><b title={p.title}>{p.title}</b><small>{p.date?p.date+' 수정':'수정일 미등록'}</small></span><em data-tone={p.complete?'ok':''}>{p.complete?'완료':'미완료'}</em><ChevronRight size={15}/>
        </button>)}
    </section>
    const activity=<section className={ui.panel}>
        <header><h2>{work?'제작 · 업로드 기록':'제작 현황'}</h2><button onClick={()=>setTick(v=>v+1)} disabled={pending} aria-label="제작 현황 새로고침"><RefreshCw size={15}/>{pending?'조회 중':'새로고침'}</button></header>
        {pc&&<p>제작 PC 기록 · {stamp(pc.at)}</p>}
        {entries.slice().sort((a,b)=>a.start.localeCompare(b.start)).map(i=><div className={ui.row} key={i.id}>
            {covers.get(i.id)?<img alt="" src={covers.get(i.id)}/>:<i><CalendarDays size={19}/></i>}
            <span><b>{chat?.series.find(s=>s.id===i.id)?.name||names[i.id]}</b><small>{i.day.slice(5).replace('-','월 ')}일 · {i.starts?.join(' / ')||i.start} {i.status!=='off'&&i.publish?(i.status==='registered'?' · 예약 기록 ':' · 공개 목표 ')+stamp(Date.parse(i.publish)):''}</small></span>
            <em data-tone={important.includes(i.status)?'warn':i.status==='registered'?'ok':i.status==='working'?'live':''}>{labels[i.status]}</em>
        </div>)}
        {jobs.length>0&&<p>최근 웹 제작 회차</p>}
        {jobs.map(j=><div className={ui.row} key={j.id}><span><b>{j.category}</b><small>{j.day} · {j.detail}</small></span>
            <em data-tone={j.phase==='완료'?'ok':j.phase==='확인 필요'?'warn':''}>{j.phase}</em>
            {j.video&&<a href={'https://www.youtube.com/watch?v='+encodeURIComponent(j.video)} target="_blank" rel="noreferrer">영상 보기</a>}</div>)}
        {data&&!entries.length&&!jobs.length&&web&&<p>최근 웹 제작 회차가 없습니다.</p>}
    </section>
    return <div className={ui.body}>
        <header className={ui.head}><div><h1>{work?'내 작업':'대시보드'}</h1>
            <p>{work?'프로젝트와 자동 제작 기록':data?stamp(data.at)+' 조회 · 한국 시간':'프로젝트와 자동 제작 현황'}</p></div>
            <button className={ui.primary} onClick={()=>go('create')}><Plus size={18}/>새 영상 만들기</button>
        </header>
        {delegated?<>{recent}<p>예약과 게시 기록은 본인 계정에서 확인할 수 있습니다.</p></>:<>
            {data&&unavailable&&<div role="status" className={ui.warning}>{!chat?'제작 채팅 예약을 불러오지 못했습니다. ':''}{!web?'웹 제작 기록을 불러오지 못했습니다. ':''}{chat?.managed&&!pc?(data.missing?'제작 PC 기록을 기다리고 있습니다. ':'제작 PC 기록을 불러오지 못했습니다. '):''}{stale?'35분 이상 지난 PC 기록입니다. 최신 상태를 확인하세요.':''}</div>}
            {!work&&<><div className={ui.stats}>{metrics.map(([label,value,Icon])=><div key={label}><span><Icon size={17}/>{label}</span><strong>{value}</strong></div>)}</div>
            <p>영상 예약은 웹과 제작 채팅 기준입니다. 제작·등록 건수에는 제작 PC 기록과 최근 웹 회차가 포함됩니다.</p></>}
            {alerts.length+issues.length>0&&<div className={ui.warning}><CircleAlert size={17}/>{[...alerts.map(i=>names[i.id]+' · '+labels[i.status]),...issues.map(j=>j.category+' · '+j.phase)].join(' / ')}</div>}
            <div className={ui.columns}>
                {work?recent:activity}
                <div>{work?activity:<><section className={ui.panel}>
                    <header><h2>반복 예약</h2><button onClick={()=>go('schedule')}>예약 관리 <ArrowUpRight size={15}/></button></header>
                    {schedules.map(s=><div className={ui.row} key={s.source+s.id+s.name}><span><b>{s.name}</b><small>{s.source}</small></span>
                        {s.enabled?<strong>{s.production}</strong>:<em>중지</em>}</div>)}
                    {web&&chat&&!schedules.length&&<p>저장된 예약이 없습니다.</p>}
                    {!data&&<p>예약을 불러오는 중입니다.</p>}
                </section>{recent}</>}</div>
            </div>
        </>}
    </div>
}
