'use client'
import {useCallback, useEffect, useState} from 'react'
import DailySeriesChannel from './DailySeriesChannel'
import WebSeriesPanel from './WebSeriesPanel'
import type {DailySeries} from '@/lib/dailySeries'

type Template = Pick<DailySeries, 'id'|'name'|'zone'|'group'>
type Settings = {series:DailySeries[]; templates:Template[]; managed:boolean; managedIds:string[]}
type Props = {request?:typeof fetch; endpoint?:string; headers?:Record<string,string>; editable:boolean}
const field = 'mt-1 w-full rounded border border-white/20 bg-slate-800 p-2'

export default function DailySeriesAdmin({request=fetch, endpoint='/api/admin/daily-series', headers, editable}:Props) {
    const [settings,setSettings] = useState<Settings|null>(null)
    const [id,setId] = useState('')
    const [draft,setDraft] = useState<DailySeries|null>(null)
    const [busy,setBusy] = useState(false)
    const [notice,setNotice] = useState('')
    const load = useCallback(async (signal?:AbortSignal) => {
        const response = await request(endpoint,{headers,cache:'no-store',signal})
        if (!response.ok) throw Error('제작 예약을 조회하지 못했습니다.')
        const data:Settings = await response.json()
        if (!signal?.aborted) {
            setSettings(data)
            const requested=new URLSearchParams(window.location.search).get('series')
            setId(previous => data.series.some(s=>s.id===previous) ? previous : data.series.find(s=>s.id===requested)?.id ?? data.series[0]?.id ?? '')
            setDraft(null)
        }
    },[request,endpoint,headers])
    useEffect(()=>{
        const controller = new AbortController()
        load(controller.signal).catch(e=>{if (!controller.signal.aborted) setNotice(e.message)})
        return ()=>controller.abort()
    },[load])
    const items = settings?.series ?? []
    const saved = items.find(x=>x.id===id)
    const value = draft ?? saved
    const managed = settings?.managedIds?.includes(id) ?? false
    function patch(changes:Partial<DailySeries>) { if(value) setDraft({...value,...changes}) }
    async function save() {
        if (!draft || busy) return
        setBusy(true); setNotice('')
        try {
            const response = await request(endpoint,{method:'PUT',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(draft)})
            const data = await response.json()
            if (!response.ok) throw Error(data.error)
            setSettings(data); setDraft(null); setNotice('내 예약을 저장했습니다.')
        } catch(e) { setNotice((e as Error).message) }
        finally { setBusy(false) }
    }
    return <div className="space-y-5">{(items.length>0||notice)&&<section className="space-y-4 rounded-2xl border border-white/15 bg-slate-900 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-bold">기존 제작 채팅 예약</h2>
            {settings&&<span className="text-sm">켜짐 {items.filter(c=>c.enabled).length} · 꺼짐 {items.filter(c=>!c.enabled).length}</span>}
        </div>
        {managed && <p className="text-sm text-slate-300">연결된 제작 PC가 15분마다 이 계정의 예약을 동기화합니다.</p>}
        {settings && !items.length && <p className="text-sm text-slate-300">등록한 예약이 없습니다. 제작할 카테고리를 선택하세요.</p>}
        <div className="flex flex-wrap gap-2">{items.map(c=><button type="button" key={c.id} disabled={busy} aria-pressed={id===c.id} onClick={()=>{setId(c.id);setDraft(null);setNotice('')}} className="rounded border border-white/20 px-3 py-2 aria-pressed:bg-teal-800">{c.name} · {c.enabled?'켜짐':'꺼짐'}</button>)}</div>
        {managed&&editable&&saved&&<DailySeriesChannel item={saved} request={request} headers={headers}/>}
        {value && <form onSubmit={e=>{e.preventDefault();void save()}}><fieldset disabled={!editable||busy} className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 font-semibold">{value.name}</legend>
            <label className="sm:col-span-2"><input type="checkbox" checked={value.enabled} onChange={e=>patch({enabled:e.target.checked})}/> 매일 제작 예약 켜기</label>
            <label>제작 시작 · 한국 시간<input required type="time" className={field} value={value.production} onChange={e=>patch({production:e.target.value})}/></label>
            <label>YouTube 채널 ID<input required pattern="UC(?:[A-Za-z0-9_]|-){22}" placeholder="UC로 시작하는 채널 ID" list="series-channels" className={field} value={value.channel} onChange={e=>patch({channel:e.target.value.trim()})}/><datalist id="series-channels">{[...new Set(items.map(s=>s.channel))].map(channel=><option key={channel} value={channel}/>)}</datalist></label>
            <label>공개 방식<select className={field} value={value.publication===null?'immediate':'scheduled'} onChange={e=>patch({publication:e.target.value==='immediate'?null:'20:00'})}><option value="immediate">검수 후 즉시 공개</option><option value="scheduled">시간 지정 공개</option></select></label>
            {value.publication!==null&&<label>공개 시각 · {value.zone==='America/New_York'?'미국 동부':value.zone==='Asia/Tokyo'?'일본':'한국'} 시간<input required type="time" className={field} value={value.publication} onChange={e=>patch({publication:e.target.value})}/></label>}
            {value.publication!==null&&<label>공개일 · 공개 지역 기준<select className={field} value={value.days} onChange={e=>patch({days:Number(e.target.value)})}><option value={0}>제작 당일</option><option value={1}>제작 다음 날</option></select></label>}
            {value.zone==='America/New_York'&&value.publication!==null&&<small className="sm:col-span-2 text-slate-300">미국 동부 서머타임을 따릅니다. 전환일에 건너뛰는 시각은 한 시간 뒤, 두 번 오는 시각은 첫 번째 시각에 공개합니다.</small>}
            <div className="sm:col-span-2 flex flex-wrap items-center gap-4"><button className="rounded bg-teal-700 px-4 py-2 disabled:opacity-40" disabled={!draft}>예약 저장</button>{managed && saved && <span>{saved.applied?'제작 채팅에 반영됨':'제작 채팅 동기화 대기'}</span>}</div>
        </fieldset></form>}
        {settings && value && !managed && <details className="text-sm text-slate-300"><summary>내 제작 채팅 연결 방법</summary><p className="mt-2">예약을 실행하려면 이 계정으로 로그인한 제작 채팅에 아래 지침을 전달하세요.</p><button type="button" className="mt-2 underline" onClick={async()=>{try{await navigator.clipboard.writeText(producerInstructions(value.id));setNotice('연결 지침을 복사했습니다.')}catch{setNotice('아래 지침을 선택해 복사하세요.')}}}>연결 지침 복사</button><p className="mt-2 select-all">{producerInstructions(value.id)}</p></details>}
        <button type="button" disabled={busy} className="text-sm underline" onClick={()=>{setBusy(true);load().then(()=>setNotice('예약을 다시 불러왔습니다.')).catch(e=>setNotice(e.message)).finally(()=>setBusy(false))}}>저장 상태 새로고침</button><p role="status">{notice}</p>
    </section>}<WebSeriesPanel request={request} headers={headers} editable={editable}/></div>
}
const producerInstructions = (seriesId:string) => `내 AIR Studio 계정으로 studio.airing.work에 로그인한 세션에서 GET /api/std/daily-series 로 내 예약을 확인해 줘. 기존 제작 예약 한 개를 연결해서 15분마다 확인해. 시리즈 ID ${seriesId}의 예약이 켜져 있을 때 한국 시간 제작일(day, YYYY-MM-DD)과 실행별 UUID(attempt)를 보존하고, 같은 주소의 /runs에 {id,day,attempt,action:"claim"}을 POST해. 200일 때만 해당 회차를 제작해. 업로드 직전에 action:"before-upload"로 다시 POST하고 200일 때만 응답의 채널·공개 설정을 확인한 뒤 한 번 업로드해. 이미 시도한 업로드는 YouTube 기록으로 확인해. 완료 시 action:"finish"와 videoId를 함께 POST해. 내 채널과 제작 지침을 사용해.`
