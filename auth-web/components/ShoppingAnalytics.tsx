'use client'
import {useEffect,useState} from 'react'
import {RefreshCw} from 'lucide-react'
import {day,type Board} from '@/lib/shoppingOps'
import {shoppingMetrics,conversion,type Metrics} from '@/lib/shoppingMetrics'
import type {Traffic} from '@/lib/shopTraffic'
import s from './ShoppingOpsPanel.module.css'

const num=(x:number)=>x.toLocaleString('ko-KR',{maximumFractionDigits:2})
const won=(x:number)=>num(x)+'원'
const rate=(m:Metrics)=>conversion(m)===null?'—':num(conversion(m)!)+'%'
type Props={b:Board;headers:Record<string,string>;send:(action:string,body?:any,done?:(b:Board)=>void)=>Promise<void>}

export function ShoppingAnalytics({b,send,headers}:Props){
    const [start,from]=useState(day(Date.now()-6*86400000)),[end,to]=useState(day())
    const [period,apply]=useState({start,end}),[channel,choose]=useState(''),[error,warn]=useState('')
    const [stats,show]=useState<Traffic>()
    const [target,setTarget]=useState(b.profiles?.find(p=>p.account)?.id||'')
    const cp=b.cp
    useEffect(()=>{
        let active=true
        const controller=new AbortController()
        show(undefined);warn('')
        fetch('/api/std/shopping-ops?stats=1&'+new URLSearchParams(period),{headers,signal:controller.signal,cache:'no-store'})
            .then(async r=>{const data=await r.json();if(!r.ok||!Array.isArray(data.items))throw Error(data.error||'통계 조회 실패')
                if(active)show(data)})
            .catch(e=>{if(active)warn(e.message)})
        return ()=>{active=false;controller.abort()}
    },[period])
    const a=stats&&shoppingMetrics(b,stats,period.start,period.end)
    const selected=a?.channels.find(c=>c.id===channel)
    const m=selected?.metrics||a?.assigned
    const has=a?.covered&&(selected?selected.assigned:a.channels.some(c=>c.assigned))
    const items=a?.items.filter(x=>!channel||x.channel===channel)||[]
    const byProduct=new Map<string,{name:string;clicks:number}>()
    for(const i of items){
        const row=byProduct.get(i.product)||{name:i.name,clicks:0}
        row.clicks+=i.clicks;byProduct.set(i.product,row)
    }
    const peak=Math.max(1,...Array.from(byProduct.values(),x=>x.clicks))
    const ready=a?.items.filter(x=>x.active&&!x.subId&&x.channel===target)||[]
    const pending=cp?.videoTags?.filter(t=>t.page===b.profiles?.find(p=>p.id===target)?.token&&!t.video)||[]
    return <>
        <div className={s.row}><h2>방문과 구매 전환</h2><small>한국 시간 · 최대 31일</small></div>
        <article>
            <form className={s.filters} onSubmit={e=>{e.preventDefault();apply({start,end})}}>
                <label>분석 시작일<input type="date" value={start} required min={day(Date.now()-34*86400000)} max={end} onChange={e=>from(e.target.value)}/></label>
                <label>분석 종료일<input type="date" value={end} required min={start} max={day()} onChange={e=>to(e.target.value)}/></label>
                <label>분석 채널<select value={channel} onChange={e=>{choose(e.target.value);if(e.target.value)setTarget(e.target.value)}}>
                    <option value="">전체 채널</option>{b.channels.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
                </select></label>
                <button className={s.primary}><RefreshCw size={14}/>통계 조회</button>
            </form>
            {error&&<p role="alert">{error}</p>}
            {!stats&&!error&&<p role="status">방문 통계를 읽고 있습니다.</p>}
            {a&&m&&stats&&<>
                <div className={s.stats}>{[
                    ['순방문 브라우저',num(selected?.visits??stats.visitors)],['상품 클릭',num(selected?.clicks??stats.clicks)+'회'],
                    ['구매 전환율',has?rate(m):'—'],['보고 수수료',has?won(m.commission):'—']
                ].map(([k,v])=><div key={k}><span>{k}</span><strong>{v}</strong></div>)}</div>
                <p>프로필 {period.start} ~ {period.end} · 조회 {num(selected?.views??stats.views)}회 · 같은 브라우저의 반복 방문은 한 번으로 계산합니다.</p>
                <div className={s.row}><p>{!cp?'운영 설정에서 쿠팡 파트너스를 연결하세요.':a.covered?'쿠팡 집계 '+a.first+' ~ '+a.last+' · '+(cp.autoReport?'매일 자동 갱신':'수동 갱신'):'해당 기간의 쿠팡 보고서를 동기화하세요.'}</p>
                {cp&&<button disabled={b.paused} onClick={()=>send('cpReport',period)}>조회 기간 쿠팡 동기화</button>}</div>
                {cp?.reportError&&<p role="alert">{cp.reportError} · 마지막 성공 자료 표시 중</p>}
                {a.covered&&(a.first!==period.start||a.last!==period.end)&&<p role="alert">선택 기간 일부만 쿠팡 보고서에 포함됩니다. 당일 실적은 늦게 반영될 수 있습니다.</p>}
            </>}
        </article>
        {a&&<>
            <article><h3>채널별 구매 실적</h3>
                <p>구매 전환율은 쿠팡 주문 건수 ÷ 쿠팡 클릭 수입니다. 취소는 별도 표시합니다. 수수료는 보고서 금액이며 입금액과 다를 수 있습니다.</p>
                <div className={s.tableWrap}><table className={s.metrics}><thead><tr>{['채널','순방문','상품 클릭','쿠팡 클릭','주문 / 취소','전환율','결제액','수수료'].map(k=><th key={k}>{k}</th>)}</tr></thead>
                <tbody>{a.channels.filter(c=>!channel||c.id===channel).map(c=>{
                    const ok=a.covered&&c.assigned,v=c.metrics
                    return <tr key={c.id}><th>{c.name}</th><td>{num(c.visits)}</td><td>{num(c.clicks)}</td>
                    <td>{ok?num(v.click):'—'}</td><td>{ok?v.order+' / '+v.cancel:'—'}</td><td>{ok?rate(v):'—'}</td><td>{ok?won(v.gmv):'—'}</td><td>{ok?won(v.commission):'—'}</td></tr>
                })}</tbody></table></div>
                {a.covered&&!channel&&<p>채널 미배정 · 쿠팡 클릭 {a.unattributed.click}회 · 주문 {a.unattributed.order}건 · 수수료 {won(a.unattributed.commission)} · 위 합계에서 제외</p>}
                <p>채널 합계에는 공용 ID와 전용 ID 실적이 포함됩니다. 공용 링크 실적은 영상에 배분하지 않습니다.</p>
            </article>
            <article><h3>상품별 클릭</h3>
                {!byProduct.size&&<p>아직 집계할 상품이 없습니다.</p>}
                {Array.from(byProduct).sort((x,y)=>y[1].clicks-x[1].clicks).map(([id,p])=>
                    <div key={id} className={s.metricRow}><div className={s.row}><span>{p.name} · {id}</span><strong>{num(p.clicks)}회</strong></div>
                    <progress value={p.clicks} max={peak} aria-label={p.name+' 클릭'}/></div>)}
            </article>
            <article><h3>영상별 전환과 수익</h3>
                <p>상품을 클릭한 시점에 페이지에 표시된 쇼츠 기준입니다. 유튜브에서 어떤 영상을 보고 방문했는지는 확인할 수 없습니다. 전용 ID 발급 이후 실적만 연결됩니다.</p>
                {!items.length&&<p>등록된 영상이 없습니다.</p>}
                {items.map(x=>{
                    const known=a.covered&&x.since&&day(x.since)<=a.last,v=x.metrics
                    return <div key={x.channel+x.product+x.video} className={s.metricRow}>
                        <div className={s.row}><a href={'https://www.youtube.com/shorts/'+x.video} target="_blank" rel="noopener noreferrer">{x.name} ↗</a>
                            <strong>{known?won(v.commission):x.subId?'집계 대기':'전용 ID 미연결'}</strong></div>
                        <small>{b.channels.find(c=>c.id===x.channel)?.name} · {x.product} · {x.video}{x.since?' · '+x.subId+' ('+day(x.since)+' 발급)':''}</small>
                        <p>상품 클릭 {num(x.clicks)}회{known?' · 쿠팡 클릭 '+v.click+'회 · 주문 '+v.order+'건 · 취소 '+v.cancel+'건 · 전환율 '+rate(v)+' · 결제액 '+won(v.gmv):''}</p>
                    </div>
                })}
            </article>
        </>}
        {cp&&<article><h3>영상 전용 ID 설정</h3>
            <p>쿠팡 파트너스에 등록한 미사용 채널 ID(subId)를 준비하세요. 자동 배정은 공개 상품의 최신 영상부터 정기 작업마다 한 개씩 전용 링크를 발급합니다. 다른 곳에서 같은 ID를 쓰면 영상별 실적이 섞입니다.</p>
            {cp.tagError&&<p role="alert">{cp.tagError}</p>}
            <form key={target} onSubmit={e=>{
                e.preventDefault()
                const form=e.currentTarget
                void send('cpVideoIds',{...Object.fromEntries(new FormData(form)),channel:target,confirmed:true},()=>form.reset())
            }}>
                <div className={s.grid}>
                    <label>배정 채널<select required value={target} onChange={e=>setTarget(e.target.value)}>
                        <option value="">채널 선택</option>{b.profiles?.filter(p=>p.account).map(p=><option key={p.id} value={p.id}>{b.channels.find(c=>c.id===p.id)?.name}</option>)}
                    </select></label>
                    <label>대상 영상<select name="video"><option value="">자동 배정 · 대기 {pending.length}개</option>
                    {ready.map(x=><option value={x.video} key={x.video}>{x.name} · {x.video}</option>)}</select></label>
                </div>
                <label>전용 ID 목록<textarea name="ids" required maxLength={5000} placeholder="자동 배정은 한 줄에 하나씩 최대 50개, 지정 영상은 한 개"/></label>
                <label><input type="checkbox" required/>등록된 새 ID이며 전용 제휴 링크 발급과 프로필 적용을 승인합니다.</label>
                <button className={s.primary} disabled={b.paused||!target}>전용 ID 등록</button>
            </form>
        </article>}
    </>
}
