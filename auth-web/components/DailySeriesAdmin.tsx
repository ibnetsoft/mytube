'use client'
import {useCallback,useEffect,useState} from 'react'
import {seriesDefaults,type DailySeries} from '@/lib/dailySeries'
const field='mt-1 w-full rounded border border-white/20 bg-slate-800 p-2'
export default function DailySeriesAdmin({request,editable}:{request:typeof fetch;editable:boolean}){
    const [items,setItems]=useState<DailySeries[]>([]),[id,setId]=useState('ko-drama'),[draft,setDraft]=useState<DailySeries|null>(null)
    const [busy,setBusy]=useState(false),[notice,setNotice]=useState('')
    const load=useCallback(async()=>{
        const r=await request('/api/admin/daily-series',{cache:'no-store'});if(!r.ok)throw Error('제작 예약을 조회하지 못했습니다.')
        const d=await r.json();setItems(d.series)
    },[request])
    useEffect(()=>{load().catch(e=>setNotice(e.message))},[load])
    const saved=items.find(x=>x.id===id),v=draft??saved
    function patch(changes:Partial<DailySeries>){if(v)setDraft({...v,...changes})}
    return <section className="space-y-4 rounded-2xl border border-white/15 bg-slate-900 p-6">
        <h2 className="text-xl font-bold">매일 자동 제작 예약</h2>
        <p className="text-sm text-slate-300">기존 제작 채팅이 연결된 PC에서 15분마다 설정을 동기화하며, 이미 YouTube에 등록한 영상은 기존 공개 설정을 따릅니다.</p>
        <div className="flex flex-wrap gap-2">{items.map(c=><button key={c.id} disabled={busy} aria-pressed={id===c.id} onClick={()=>{setId(c.id);setDraft(null);setNotice('')}} className="rounded border border-white/20 px-3 py-2 aria-pressed:bg-teal-800">{c.name} · {c.enabled?'켜짐':'꺼짐'}</button>)}</div>
        {v&&<form onSubmit={async e=>{e.preventDefault();if(!draft||busy)return;setBusy(true);setNotice('')
            try{const r=await request('/api/admin/daily-series',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(draft)}),d=await r.json();if(!r.ok)throw Error(d.error);setItems(d.series);setDraft(null);setNotice('예약 설정을 저장했습니다.')}
            catch(error){setNotice((error as Error).message)}finally{setBusy(false)}
        }}><fieldset disabled={!editable||busy} className="grid gap-4 sm:grid-cols-2">
            <label className="sm:col-span-2"><input type="checkbox" checked={v.enabled} onChange={e=>patch({enabled:e.target.checked})}/> 매일 제작 예약 켜기</label>
            <label>제작 시작 · 한국 시간<input required type="time" className={field} value={v.production} onChange={e=>patch({production:e.target.value})}/></label>
            <label>YouTube 채널 ID<input required pattern="UC[A-Za-z0-9_\-]{22}" list="series-channels" className={field} value={v.channel} onChange={e=>patch({channel:e.target.value.trim()})}/><datalist id="series-channels">{seriesDefaults.map(c=><option key={c.channel} value={c.channel}>{c.handle}</option>)}</datalist></label>
            <label>공개 방식<select className={field} value={v.publication===null?'immediate':'scheduled'} onChange={e=>patch({publication:e.target.value==='immediate'?null:'20:00'})}><option value="immediate">검수 후 즉시 공개</option><option value="scheduled">시간 지정 공개</option></select></label>
            {v.publication!==null&&<label>공개 시각 · {v.zone==='America/New_York'?'미국 동부':v.zone==='Asia/Tokyo'?'일본':'한국'} 시간<input required type="time" className={field} value={v.publication} onChange={e=>patch({publication:e.target.value})}/></label>}
            {v.publication!==null&&<label>공개일 · 공개 지역 기준<select className={field} value={v.days} onChange={e=>patch({days:Number(e.target.value)})}><option value={0}>제작 당일</option><option value={1}>제작 다음 날</option></select></label>}
            {v.zone==='America/New_York'&&v.publication!==null&&<small className="sm:col-span-2 text-slate-300">미국 동부 서머타임을 따릅니다. 전환일에 건너뛰는 시각은 한 시간 뒤, 두 번 오는 시각은 첫 번째 시각에 공개합니다.</small>}
            <div className="sm:col-span-2 flex flex-wrap items-center gap-4"><button className="rounded bg-teal-700 px-4 py-2 disabled:opacity-40" disabled={!draft}>예약 저장</button><span>{saved?.applied?'기존 채팅 예약에 반영됨':'기존 채팅 예약 동기화 대기'}</span></div>
        </fieldset></form>}
        <button type="button" disabled={busy} className="text-sm underline" onClick={()=>{setDraft(null);load().catch(e=>setNotice(e.message))}}>저장 상태 새로고침</button><p role="status">{notice}</p>
    </section>
}
