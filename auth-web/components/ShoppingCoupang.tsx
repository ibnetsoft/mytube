'use client'
import {useState} from 'react'
import {Copy,Link2,Search} from 'lucide-react'
import {day,validSource,type Board,type Offer,type CoupangRow} from '@/lib/shoppingOps'
import s from './ShoppingOpsPanel.module.css'

type Props={b:Board;send:(action:string,body?:any,done?:(b:Board)=>void)=>Promise<void>}
const stamp=(n:number)=>new Date(n+32400000).toISOString().slice(0,16).replace('T',' ')
const num=(v:number)=>v.toLocaleString('ko-KR',{maximumFractionDigits:3})
export function PartnerSettings({b,send}:Props){
    const cp=b.cp
    return <article>
        <div className={s.row}><h3>쿠팡 파트너스 · {cp?'연결됨':'연결 필요'}</h3>
        <a href="https://partners.coupang.com/#affiliate/ws/tools/open-api" target="_blank" rel="noreferrer">파트너스 API 키 발급 ↗</a></div>
        <p>최종 승인된 파트너스 계정의 키를 입력하세요. 서버에서 실적 조회로 확인하고 암호화해 저장합니다. 계정 키는 화면이나 채널 설정 파일로 다시 보내지 않습니다.</p>
        {!cp?<form onSubmit={e=>{
            e.preventDefault()
            const form=e.currentTarget,fields=Object.fromEntries(new FormData(form))
            void send('cpConnect',{...fields,confirmed:true},()=>form.reset())
        }}>
            <div className={s.grid}><label>파트너스 Access Key<input type="password" name="accessKey" autoComplete="new-password" required maxLength={180}/></label>
            <label>파트너스 Secret Key<input type="password" name="secretKey" required autoComplete="new-password" maxLength={256}/></label></div>
            <label><input type="checkbox" required/>본인 계정의 최근 30일 실적 조회 및 매일 자동 갱신에 동의합니다.</label>
            <button className={s.primary} style={{marginTop:12}}>키 검증 · 파트너스 연결</button>
        </form>:<>
            <p>쿠팡에 등록한 채널 ID만 입력하세요. 미등록 ID는 정산에서 제외될 수 있습니다. 공란은 채널 ID 없이 발급하고 실적은 미배정으로 표시합니다.</p>
            <form key={JSON.stringify([cp.bindings,b.channels.map(c=>c.id),cp.autoReport,cp.autoSearch])} onSubmit={e=>{
                e.preventDefault()
                const f=new FormData(e.currentTarget)
                void send('cpConfig',{bindings:b.channels.map(c=>({channel:c.id,subId:f.get('sub-'+c.id)})),autoReport:f.has('reports'),autoSearch:f.has('search'),confirmed:true})
            }}>
                <div className={s.grid}>{b.channels.map(c=><label key={c.id}>{c.name} · subId<input name={'sub-'+c.id} maxLength={200} placeholder="등록한 ID 또는 공란" defaultValue={cp.bindings.find(x=>x.channel===c.id)?.subId||''}/></label>)}</div>
                <label><input name="search" type="checkbox" defaultChecked={cp.autoSearch}/>매일 06시 이후 채널별 검색어 순환 · 제휴 링크 자동 발급</label>
                <label><input name="reports" type="checkbox" defaultChecked={cp.autoReport}/>매일 15시 15분 이후 어제까지 최근 30일 실적 동기화</label>
                <p>한국 시간 기준입니다. 검색은 하루 최대 30개 채널까지 순환합니다. 채널 ID 변경은 새 링크부터 적용됩니다.</p>
                <label><input required type="checkbox"/>입력한 ID가 쿠팡에 등록된 값인지 확인했습니다.</label>
                <div className={s.actions} style={{marginTop:12}}><button className={s.primary}>쿠팡 설정 저장</button>
                <button type="button" onClick={()=>{if(confirm('파트너스 키와 보고서, 자동 갱신 설정을 제거할까요? 기존 영상과 제휴 링크는 남고 후보는 재고 미확인 상태가 됩니다.'))void send('cpRemove',{confirmed:true})}}>연결 해제</button></div>
            </form>
        </>}
        {cp?.message&&<p>{cp.message}</p>}
    </article>
}
export function PartnerFinder({b,send,setup}:Props&{setup:()=>void}){
    const cp=b.cp,active=b.channels.filter(c=>c.active)
    const [channel,choose]=useState(active[0]?.id||''),[keyword,term]=useState(''),[urls,links]=useState('')
    const tag=cp?.bindings.find(x=>x.channel===channel)?.subId
    const first=active.find(c=>c.id===channel)?.keywords.split(',')[0].trim()||''
    return <article><div className={s.row}><h2>쿠팡 파트너스</h2><button onClick={setup}>{cp?'연결 설정':'API 키 연결'}</button></div>
    {!cp?<p>연결하면 검색한 상품의 제휴 링크를 자동으로 가져오고, 쿠팡 상품 주소도 한 번에 변환할 수 있습니다.</p>:<>
        <div className={s.grid}>
        <label>발급 대상 채널<select value={channel} onChange={e=>{choose(e.target.value);term('')}}>{active.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select></label>
        <label>쿠팡 검색어<input value={keyword} maxLength={100} placeholder={first} onChange={e=>term(e.target.value)}/></label>
        </div>
        <div className={s.actions}><button className={s.primary} disabled={b.paused||!channel||!(keyword.trim()||first)} onClick={()=>send('cpSearch',{channel,keyword:keyword.trim()||first})}><Search size={15}/>상품 검색 · 링크 발급</button>
        <span>{tag?'subId · '+tag:'채널 ID 없이 발급'}</span></div>
        <p>최대 10개를 상품 후보에 저장합니다. 실제 사용권과 제품 근거를 확인한 뒤 제작에 사용하세요.</p>
        <details><summary>상품 주소로 제휴 링크 만들기</summary>
        <label>원본 주소 · 한 줄에 한 개씩 최대 20개<textarea value={urls} onChange={e=>links(e.target.value)} placeholder="https://www.coupang.com/vp/products/…"/></label>
        <button disabled={b.paused||!channel||!urls.trim()} onClick={()=>send('cpLinks',{channel,urls:urls.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)},()=>links(''))}><Link2 size={15}/>일괄 발급 · 후보 저장</button>
        </details>
        {cp.message&&<p role="status">{cp.message}</p>}
        {!!cp.cooldown&&cp.cooldown>Date.now()&&<p role="alert">{stamp(cp.cooldown)}까지 호출 대기</p>}
    </>}
    </article>
}
export function PartnerLink({p,b}:{p:Offer;b:Board}){
    const [state,status]=useState('')
    if(!p.cp)return null
    const cp=p.cp
    return <div><p>{b.channels.find(x=>x.id===cp.channel)?.name||cp.channel} · {cp.subId||'채널 ID 없음'} {cp.rank?'· 검색 '+cp.rank+'위':''} {cp.price?'· 조회 당시 '+num(cp.price)+'원':''} {cp.rocket?'· 로켓배송':''}</p>
        <div className={s.actions}><input style={{maxWidth:310}} aria-label="발급된 제휴 링크" readOnly value={p.link} onFocus={e=>e.target.select()}/><button onClick={async()=>{try{await navigator.clipboard.writeText(p.link);status('복사됨')}catch{status('주소를 선택해 복사하세요.')}}}><Copy size={14}/>{state||'링크 복사'}</button></div>
        {!validSource(b,p)&&<p role="alert">계정 또는 채널 ID가 변경됐습니다. 새 연결로 다시 발급하세요.</p>}</div>
}
function summary(rows:CoupangRow[]){
    const initial={click:0,order:0,cancel:0,gmv:0,commission:0}
    return rows.reduce((s,r)=>({click:s.click+r.click,order:s.order+r.order,cancel:s.cancel+r.cancel,gmv:s.gmv+r.gmv,commission:s.commission+r.commission}),initial)
}
function exportReport(rows:CoupangRow[],start:string,end:string){
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([JSON.stringify({start,end,rows},null,2)],{type:'application/json'}))
    a.download='coupang-'+start+'-'+end+'.json'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
export function PartnerReport({b,send,setup}:Props&{setup:()=>void}){
    const cp=b.cp,r=cp?.report
    const [sub,filter]=useState('*')
    if(!cp)return <article><div className={s.row}><h3>쿠팡 실적 자동 동기화</h3><button onClick={setup}>파트너스 연결</button></div></article>
    const list=r?.rows||[],keys=Array.from(new Set(list.map(x=>x.subId)))
    const label=(val:string)=>{
        const tag=cp.videoTags?.find(t=>t.subId===val&&t.video)
        if(tag)return (b.channels.find(c=>c.id===tag.channel)?.name||tag.channel)+' · '+tag.video+' · '+val
        const id=cp.bindings.find(x=>val&&x.subId===val)?.channel||
            cp.priorIds?.find(t=>t.subId===val&&b.profiles?.some(p=>p.id===t.channel&&p.token===t.page))?.channel
        const name=b.channels.find(c=>c.id===id)?.name
        return name?name+' · '+val:'미배정'+(val?' · '+val:'')
    }
    const shown=list.filter(x=>sub==='*'||sub===x.subId),totals=summary(shown)
    return <article>
        <div className={s.row}><h2>쿠팡 파트너스 실적</h2><button onClick={setup}>연결 설정</button></div>
        <p>수수료 보고서 기준입니다. 입금 확정액은 아래 정산 내역으로 따로 관리하며 두 금액을 합산하지 않습니다.</p>
        <form key={r?.updated} onSubmit={e=>{e.preventDefault();void send('cpReport',Object.fromEntries(new FormData(e.currentTarget)),()=>filter('*'))}}>
        <div className={s.grid}><label>시작일<input type="date" name="start" min="2018-11-01" max={day()} defaultValue={r?.start||day(Date.now()-30*86400000)} required/></label>
        <label>종료일<input type="date" name="end" min="2018-11-01" max={day()} defaultValue={r?.end||day(Date.now()-86400000)} required/></label>
        <label>보고서 필터<select value={sub} onChange={e=>filter(e.target.value)}><option value="*">전체</option>{keys.map(k=><option key={k} value={k}>{label(k)}</option>)}</select></label></div>
        <div className={s.actions}><button className={s.primary} disabled={b.paused}>실적 동기화 · 최대 31일</button>
        {r&&<button type="button" onClick={()=>exportReport(shown,r.start,r.end)}>표시된 보고서 저장</button>}</div>
        </form>
        {cp.reportError&&<p role="alert">{cp.reportError} · 마지막으로 성공한 보고서를 유지합니다.</p>}
        {r&&<p>{r.start} ~ {r.end} · {stamp(r.updated)} KST 갱신 · {cp.autoReport?'매일 자동 갱신':'수동 조회'}</p>}
        <div className={s.stats}>{[['보고 수수료',num(totals.commission)+'원'],['결제액',num(totals.gmv)+'원'],['클릭',num(totals.click)+'회'],['주문 / 취소',num(totals.order)+' / '+num(totals.cancel)]].map(([k,v])=><div key={k}><span>{k}</span><strong>{v}</strong></div>)}</div>
        {!shown.length?<p>이 기간에 보고된 실적이 없습니다.</p>:<>
        {keys.filter(k=>sub==='*'||sub===k).map(k=>{
            const group=shown.filter(x=>x.subId===k),sum=summary(group)
            return <details key={k}><summary>{label(k)}　·　{num(sum.commission)}원</summary>
                <p>클릭 {num(sum.click)} · 주문 {num(sum.order)} · 취소 {num(sum.cancel)} · 결제액 {num(sum.gmv)}원</p>
                {group.sort((a,b)=>b.date.localeCompare(a.date)).map(x=><p key={x.date+x.trackingCode}>{x.date} · {x.trackingCode} · 클릭 {num(x.click)} · 주문 {num(x.order)} · 취소 {num(x.cancel)} · 결제 {num(x.gmv)}원 · 수수료 {num(x.commission)}원</p>)}
            </details>
        })}</>}
        <p>동기화할 때마다 마지막 조회 결과를 교체합니다. 보관할 보고서는 먼저 저장하세요. 채널 이름은 현재 채널에서 사용한 subId 기준입니다. 채널 ID가 없는 실적은 영상에 임의 배분하지 않습니다.</p>
    </article>
}
