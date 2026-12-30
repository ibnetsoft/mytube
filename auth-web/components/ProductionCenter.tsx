'use client'

import DriveControl from './DriveControl'
import {useCallback,useEffect,useRef,useState} from 'react'
import {labels,names,type Entry,type Phase} from '@/lib/productionLabels'
import type {CenterData} from '@/lib/productionCenter'

const url='/api/admin/production-center'
const sections=['장애 복구','제작 대기열','예비 영상','성과 분석','드라이브 관리']
const urgent:Phase[]=['access','review','verify','retry','unknown']
const actions:Partial<Record<Phase,string>>={
    access:'Chrome에서 해당 YouTube 채널에 접근 가능한 계정으로 전환한 후 원래 제작 채팅에서 같은 회차의 중복 여부를 확인하세요.',
    review:'작업 기록과 Studio 등록 내역을 대조하세요. 지난 공개 시각을 임의로 변경하지 않습니다.',
    verify:'업로드를 시작한 회차입니다. 기존 초안과 영상 ID를 먼저 확인하세요. 자동 재전송은 차단됩니다.',
    retry:'제작권이 만료됐습니다. 다음 동기화에서 원래 제작 채팅이 같은 회차의 설정과 등록 여부를 다시 확인합니다.',
    unknown:'별도 제작 예약의 연결과 활성 상태를 확인하세요.'
}
const modeText:Record<string,string>={baseline:'기준 수집',test:'도입부 실험',repeat:'강점 재시험',hold:'구성 유지'}
const fmt=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const stamp=(value:number|string)=>fmt.format(new Date(value))
const button='rounded-lg border border-white/15 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-white/10 disabled:opacity-40'
const box='rounded-2xl border border-white/10 bg-slate-900/70 p-4'
function Badge({status}:{status:Phase}){
    const color=urgent.includes(status)?'bg-amber-300/10 text-amber-200':status==='registered'?'bg-emerald-300/10 text-emerald-200':
        status==='working'?'bg-sky-300/10 text-sky-200':'bg-slate-700/70 text-slate-200'
    return <span className={'inline-flex rounded-md px-2 py-1 text-xs font-bold '+color}>{labels[status]}</span>
}

export default function ProductionCenter({request,schedules}:{request:typeof fetch,schedules:()=>void}){
    const [data,setData]=useState<CenterData>()
    const [tab,setTab]=useState(1)
    const [issue,setIssue]=useState('')
    const [notice,setNotice]=useState('')
    const [busy,setBusy]=useState(false)
    const [saving,setSaving]=useState(false)
    const [filter,setFilter]=useState('all')
    const current=useRef<AbortController|null>(null)
    const load=useCallback(async()=>{
        current.current?.abort()
        const ctl=current.current=new AbortController()
        setBusy(true)
        try {
            const r=await request(url,{cache:'no-store',signal:ctl.signal})
            if(!r.ok){
                if(r.status===403)setData(undefined)
                throw Error()
            }
            const next=await r.json()
            if(!ctl.signal.aborted){setData(next);setIssue('')}
        } catch {if(!ctl.signal.aborted)setIssue('관제 정보를 갱신하지 못했습니다. 로그인 상태와 연결을 확인하세요.')}
        finally {if(!ctl.signal.aborted)setBusy(false)}
    },[request])
    useEffect(()=>{
        void load()
        const timer=setInterval(()=>{if(!document.hidden)void load()},60000)
        return ()=>{clearInterval(timer);current.current?.abort()}
    },[load])
    async function save(item:CenterData['settings'][number],target:number){
        if(target && !window.confirm(names[item.id]+'의 정규 등록 후 여유가 있을 때 최대 '+target+'일치 예비 제작을 허용할까요? 제작 자원이 사용되며 미리 게시하지 않습니다.'))return
        setSaving(true);setNotice('')
        try {
            const r=await request(url,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:item.id,revision:item.revision,target})})
            if(!r.ok)throw Error()
            setNotice(names[item.id]+' 예비 제작 설정을 저장했습니다.')
            await load()
        } catch {setNotice('저장 결과를 확인하지 못했습니다. 새로고침 후 설정을 확인하세요.')}
        finally{setSaving(false)}
    }
    const snap=data?.snapshot
    const stale=!snap || Date.now()-snap.at>35*60000 || !!issue
    const queue=[...(snap?.items||[])].sort((a,b)=>a.day.localeCompare(b.day)||a.start.localeCompare(b.start))
    const alerts=queue.filter(i=>urgent.includes(i.status)||i.previous)
    const ready=queue.reduce((sum,i)=>sum+(i.ready?.length||0),0)
    const counts=[
        ['확인·복구',alerts.length,0],['정규 등록',queue.filter(i=>i.status==='registered').length,1],
        ['제작 중',queue.filter(i=>i.status==='working').length,1],['예비 영상',ready,2]
    ] as const
    const visible=(i:Entry)=>filter==='all'||(filter==='external'?i.external:filter==='alerts'?alerts.includes(i):!i.external)
    return <section className="space-y-5 rounded-3xl border border-slate-700 bg-[#080f1f] p-4 text-left text-sm text-slate-100 md:p-7" aria-label="AI 제작 관제센터">
        <header className="flex flex-wrap items-center justify-between gap-4">
            <div><h2 className="text-xl font-black tracking-tight md:text-2xl">AI 제작 관제센터</h2>
                <p className="mt-2 text-xs text-slate-400">한국 시간 · {snap?'PC 기록 '+stamp(snap.at)+' · 약 15분 간격':'PC 기록 대기 중'}</p></div>
            <div className="flex gap-2"><button className={button} onClick={schedules}>예약 설정</button>
                <button className={button} disabled={busy||saving} onClick={()=>void load()}>{busy?'조회 중…':'새로고침'}</button></div>
        </header>
        {issue&&<p role="alert" className="text-rose-300">{issue}</p>}
        {data&&stale&&<p role="status" className="rounded-xl bg-amber-400/10 p-3 text-amber-200">{snap?'마지막 PC 기록입니다. 최신 작업 상태를 확인할 수 없습니다.':'PC 동기화 기록을 기다립니다. 기존 예약은 독립적으로 작동합니다.'}</p>}
        {snap&&<>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{counts.map(([label,n,t])=>
                <button key={label} className={box+' flex items-center justify-between gap-2 text-left hover:border-sky-400/50'} onClick={()=>{setFilter('all');setTab(t)}}>
                    <span className="text-xs font-bold text-slate-300">{label}</span>
                    <b className={'text-2xl tabular-nums '+(t===0&&n?'text-amber-300':'text-white')}>{n}</b>
                </button>)}</div>
            {alerts.length>0&&tab!==0&&<button onClick={()=>setTab(0)} className="w-full rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-3 text-left text-amber-200">
                {alerts.map(i=>names[i.id]+' · '+(urgent.includes(i.status)?labels[i.status]:'이전 회차 확인')).join(' / ')} <span className="ml-2 underline">복구 안내</span>
            </button>}
        </>}
        {snap && snap.free<50 && tab!==4 && <button type="button" onClick={()=>setTab(4)}
            className="w-full rounded-xl bg-amber-400/10 px-4 py-3 text-left text-amber-200">
            G 드라이브 여유 {snap.free} GiB · {snap.free<20?'새 예비 제작 보류':'공간 부족'} · 드라이브 관리 열기
        </button>}
        {data&&<nav className="grid grid-cols-2 gap-2 border-b border-white/10 pb-3 sm:flex sm:flex-wrap" aria-label="관제 항목">
            {sections.map((s,t)=><button key={s} aria-pressed={tab===t} className={'rounded-lg px-3 py-2 font-bold '+(tab===t?'bg-blue-600 text-white':'text-slate-300 hover:bg-white/10')} onClick={()=>setTab(t)}>{s}</button>)}
        </nav>}
        {tab===4&&data&&<DriveControl data={data} stale={stale} request={request} refresh={load}/>}
        {tab===0&&snap&&<div className="space-y-3">
            {alerts.length===0&&<p>기록상 확인할 장애가 없습니다.</p>}
            {alerts.map(i=><article key={i.id} className={box}><h3 className="mb-2 font-bold">{names[i.id]} · {i.day} <Badge status={i.status}/></h3>
                <p className="text-slate-300">{actions[i.status]}</p>
                {i.previous&&<p className="mt-2 text-amber-200">{i.previous} 미등록 기록이 남아 있습니다. 과거 회차는 자동으로 다시 시작하지 않습니다.</p>}
            </article>)}
            <p className="text-xs leading-6 text-slate-400">당일 누락은 시작 후 2시간까지 점검합니다. 제작 중단 시에는 마지막 제작권 갱신 후 6시간이 지나고 설정과 공개 기한이 유효한 같은 날에만 복구를 요청합니다. 동일 요청 간격은 최소 45분입니다.</p>
        </div>}
        {tab===1&&snap&&<div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">제작일별 진행 상황</h3>
                <select aria-label="대기열 필터" value={filter} className="rounded-lg bg-slate-800 px-3 py-2 text-xs" onChange={e=>setFilter(e.target.value)}>
                    <option value="all">전체 시리즈</option><option value="managed">원장 연동</option><option value="external">별도 예약</option><option value="alerts">확인·복구</option>
                </select></div>
            <div className="divide-y divide-white/10">
                {queue.filter(visible).map(i=><article className="grid grid-cols-2 items-center gap-3 py-4 md:grid-cols-[1fr_2fr_1fr_1.5fr]" key={i.id}>
                    <span className="tabular-nums text-slate-300">{i.day.slice(5)} <b className="text-white">{i.starts?.join(' / ')||i.start}</b></span>
                    <strong>{names[i.id]}</strong>
                    <div><Badge status={i.status}/></div>
                    <div className="text-xs text-slate-300">{i.publish?(i.status==='registered'?'예약 기록 ':'공개 목표 ')+stamp(i.publish):i.status==='off'?'—':i.status==='registered'?'등록 기록 있음':'검수 후 공개'}</div>
                </article>)}
                {!queue.some(visible)&&<p className="py-5 text-slate-400">해당하는 회차가 없습니다.</p>}
            </div>
            <p className="mt-3 text-xs leading-5 text-slate-400">등록은 원장의 업로드 기록 기준입니다. 별도 예약은 PC 일정만 확인하며 공개 성공 여부는 집계하지 않습니다.</p>
        </div>}
        {tab===2&&data&&<div className="space-y-3">
            {snap&&<p className={snap.free<20?'text-amber-200':'text-slate-300'}>G 드라이브 여유 {snap.free} GiB · 20 GiB 미만이면 새 예비 제작을 보류합니다.</p>}
            <p className="text-xs leading-5 text-slate-400">정규 등록 후 한 번에 다음 한 편만 준비합니다. 설정을 꺼도 파일은 보존됩니다. 예약 설정을 변경하면 예비 제작을 다시 켜야 합니다.</p>
            {notice&&<p role="status">{notice}</p>}
            {data.settings.map(item=>{
                const days=queue.find(i=>i.id===item.id)?.ready
                return <article className={box+' flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'} key={item.id}>
                    <div><h3 className="font-bold">{names[item.id]}</h3><p className="mt-1 text-xs text-slate-400">{days?'검수 완료 '+days.length+'편  '+days.join(' · '):'재고 확인 대기'}</p></div>
                    <div className="flex gap-1">{[0,2,3].map(n=><button key={n} aria-pressed={item.target===n}
                        disabled={saving||busy||item.target===n||!!n&&(!item.enabled||stale)}
                        onClick={()=>void save(item,n)} className={item.target===n?'rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold':button}>{n?n+'일치':'꺼짐'}</button>)}</div>
                </article>
            })}
        </div>}
        {tab===3&&data&&<div className="space-y-3">
            <p className="text-xs leading-5 text-slate-400">같은 채널·유형의 이전 영상과 비교한 다음 제작 제안입니다. 시점별 최신 측정 영상은 서로 다를 수 있습니다. 비교 자료가 부족하면 기준안을 유지합니다.</p>
            <div className="grid gap-3 lg:grid-cols-2">{data.performance.map(({id,stats})=><article className={box} key={id}>
                <div className="flex flex-wrap justify-between gap-2"><h3 className="font-bold">{names[id]}</h3>
                    <span className="text-xs text-sky-300">{stats?modeText[stats.mode]:'측정 대기'}</span></div>
                <div className="my-4 grid grid-cols-3 gap-2">{[24,72,168].map(hours=>{
                    const point=stats?.windows.find(p=>p.hours===hours)
                    return <div key={hours} className="rounded-xl bg-slate-800/80 p-2">
                        <p className="text-xs text-slate-400">{hours===168?'7일':hours+'시간'}</p>
                        {point?<><a href={'https://www.youtube.com/watch?v='+encodeURIComponent(point.video)} target="_blank" rel="noopener noreferrer" className="block py-1 font-bold text-sky-200 underline">{point.views.toLocaleString()}회</a>
                            <p className="text-xs text-slate-400">{point.median===null?'비교 대기':'중앙값 '+point.median.toLocaleString()+'회'}</p>
                            <p className="mt-1 text-xs text-slate-400">{stamp(point.observed)}</p></>:<p className="mt-1">—</p>}
                    </div>
                })}</div>
                <p className="text-xs leading-5 text-slate-300">{stats?.note||'일치하는 성과 기록이 없습니다.'}</p>
            </article>)}</div>
        </div>}
    </section>
}
