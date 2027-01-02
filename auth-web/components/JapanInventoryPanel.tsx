'use client'
import {useState} from 'react'
import type {JapanPolicy,JapanPlan} from '@/lib/japanInventory'

const field='mt-1 w-full rounded-lg border border-white/15 bg-slate-950 p-2 text-sm text-gray-100'
const button='rounded-lg border border-white/20 px-3 py-2 disabled:opacity-40'
const fields={fx:'1엔당 원화',shipping:'개당 배송·기타 비용(원)',fee:'판매 수수료(%)',margin:'목표 마진(%)',minProfit:'최소 이익(원)',cap:'판매 수량 상한',safety:'안전재고',maxChange:'회당 가격 변동 허용률(%)'}
const when=(t:number)=>new Date(t).toLocaleString('ko-KR')
const amount=(n:number)=>n.toLocaleString()+'원'
function Result({plan:p}:{plan:JapanPlan}){
    return <div className="mt-2 space-y-1 rounded-lg bg-black/20 p-3">
        <p>{p.offer.seller?'판매자 '+p.offer.seller+' · ':''}{p.offer.yen?'¥'+p.offer.yen.toLocaleString()+' · 1엔 '+p.fx+'원 '+(p.rateDate||''):'품절 확인 · 기존 가격 유지'}</p>
        <p>재고 추정 {p.offer.units}개 · 안전재고와 상한 적용 후 {p.available}개</p>
        <p className="text-sm font-semibold text-amber-100">{amount(p.before.price)} → {amount(p.price)}　판매 수량 {p.before.stock} → {p.stock}개</p>
        {p.profit!=null&&<p>예상 개당 이익 {amount(p.profit)}</p>}
        {!p.stock&&<p className="text-amber-200">상품원장 재고 0 · 네이버 자동 반영을 켠 경우 품절 처리</p>}
    </div>
}
export default function JapanInventoryPanel({productId,headers,onChange,disabled}:{productId:string;headers:Record<string,string>;onChange:()=>Promise<void>;disabled:boolean}){
    const [data,setData]=useState<any>(null),[policy,setPolicy]=useState<JapanPolicy|null>(null)
    const [preview,setPreview]=useState<{token:string;plan:JapanPlan;personal:boolean}|null>(null)
    const [busy,setBusy]=useState(false),[key,setKey]=useState(''),[enabled,setEnabled]=useState(false)
    const [consent,setConsent]=useState(false),[saveKey,setSaveKey]=useState(false),[allow,setAllow]=useState(false),[confirmed,setConfirmed]=useState(false)
    const [error,setError]=useState(''),[notice,setNotice]=useState('')
    function clear(){setPreview(null);setConfirmed(false);setSaveKey(false);setAllow(false)}
    async function request(action:string){
        if(busy)return
        setError('');setNotice('');setBusy(true)
        try{
            const query=action==='preview'||action==='apply'
            const r=await fetch('/api/commerce/amazon-jp',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({
                action,product_id:productId,revision:data?.revision,productRevision:data?.productRevision,
                ...(query?{policy,providerKey:key.trim(),confirmed:action==='preview'?consent:confirmed,enabled,saveKey,allowChange:allow,token:preview?.token}:{})
            })})
            const value=await r.json()
            if(!r.ok)throw Error(value.error)
            clear()
            if(action==='preview'){setPreview(value);return}
            setData(value);setPolicy(value.policy);setEnabled(value.enabled);setConsent(false);setKey('')
            if(action==='apply'||action==='stop'){
                setNotice(action==='stop'?'아마존 예약 조회를 끄고 저장 키를 삭제했습니다. 이미 접수된 네이버 작업은 아래에서 확인하세요.':'상품원장에 반영했습니다. 네이버 반영 여부는 아래 자동 모드와 처리 이력에서 확인하세요.')
                await onChange()
            }
        }catch(e){setError(e instanceof Error?e.message:'동기화 설정을 다시 확인하세요.')}
        finally{setBusy(false)}
    }
    return <details className="rounded-xl border border-amber-300/25 bg-amber-300/[0.035] p-4 text-xs leading-6 text-gray-300" onToggle={e=>{if(e.currentTarget.open&&!data&&!busy)void request('inventory')}}>
        <summary className="cursor-pointer text-sm font-semibold text-amber-100">일본 아마존 가격·재고 자동 조회{data&&(data.enabled?' · 켜짐':' · 꺼짐')}</summary>
        <fieldset disabled={busy||disabled} className="mt-3 space-y-3">
        <p>아마존 → 상품원장 → 네이버 순으로 반영합니다. 네이버에 자동 반영하려면 기존 상품을 연결하고 첫 동기화를 검증한 다음 아래 판매가 기준을 상품원장으로 선택하고 자동 모드를 켜세요.</p>
        <div className="flex flex-wrap items-center gap-2"><button className={button} type="button" onClick={()=>void request('inventory')}>최신 상태 조회</button>
        {data?.enabled&&<button type="button" className={button+' text-rose-200'} onClick={()=>void request('stop')}>예약 중지 및 저장 키 삭제</button>}
        {data?.due&&<span>다음 조회 예정 {when(data.due)}</span>}</div>
        {data&&policy&&<>
        <p><a className="text-amber-200 underline" href={'https://www.amazon.co.jp/dp/'+data.asin} target="_blank" rel="noreferrer">{data.asin}</a> · {data.savedKey?'암호화 저장 키 연결됨':data.shared?'공용 키 연결됨':'개인 키 필요'}</p>
        {data.legacy&&!data.history.length&&<p className="text-amber-200">이전 수집 상품입니다. 배송비·수수료·마진을 직접 확인하세요.</p>}
        <label className="block">Rainforest API 키<input type="password" autoComplete="off" value={key} maxLength={256} className={field} placeholder="연결된 키 사용 시 비워 두세요" onChange={e=>{setKey(e.target.value);clear()}}/></label>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {(Object.keys(fields) as (keyof typeof fields)[]).map(k=><label key={k}>{fields[k]}<input type="number" className={field} value={policy[k]} min={0} step="any" onChange={e=>{setPolicy({...policy,[k]:Number(e.target.value)});clear()}}/></label>)}
        <label>조회 간격<select value={policy.hours} className={field} onChange={e=>{setPolicy({...policy,hours:Number(e.target.value)});clear()}}>{[1,3,6,12,24].map(n=><option key={n} value={n}>{n}시간</option>)}</select></label></div>
        <label className="block"><input type="checkbox" checked={policy.dailyFx} onChange={e=>{setPolicy({...policy,dailyFx:e.target.checked});clear()}}/> ECB 일별 참고 환율로 판매가 재계산 · 조회 실패 시 변경 보류</label>
        <label className="block"><input type="checkbox" checked={policy.restock} onChange={e=>{setPolicy({...policy,restock:e.target.checked});clear()}}/> 재고 증가와 품절 후 재판매 허용 · 해제하면 재고 감소만 반영</label>
        <p>재고는 아마존 장바구니 기준 추정치입니다. 정기 조회에서 판매자 변경이나 가격 허용률 초과 시 자동 조회를 중지합니다. 품절이 불확실하면 기존 값을 유지합니다.</p>
        <label className="block"><input type="checkbox" checked={consent} onChange={e=>{setConsent(e.target.checked);clear()}}/> 자료 사용 권한과 유료 조회에 동의합니다. 재고 추정 1회당 4크레딧이며 수량 미제공 시 상품 조회 비용이 추가될 수 있습니다. 계정별 하루 100회 한도입니다.</label>
        <button type="button" className={button} disabled={!consent} onClick={()=>void request('preview')}>아마존 조회 및 변경 미리보기</button>
        {preview&&<section className="space-y-3">
            <Result plan={preview.plan}/>
            {preview.plan.large&&<label className="block text-amber-200"><input type="checkbox" checked={allow} onChange={e=>setAllow(e.target.checked)}/> 이번 가격 변동이 허용률을 초과함을 확인했습니다.</label>}
            <label className="block"><input type="checkbox" checked={enabled} onChange={e=>{setEnabled(e.target.checked);setConfirmed(false);setSaveKey(false)}}/> 적용 후 {policy.hours}시간마다 유료 조회 및 상품원장 자동 변경</label>
            {enabled&&preview.personal&&<label className="block"><input type="checkbox" checked={saveKey} onChange={e=>setSaveKey(e.target.checked)}/> 이 상품의 예약 조회용 개인 키를 서버에 암호화 저장합니다.</label>}
            {enabled&&!preview.plan.offer.seller&&<p>품절로 판매자를 확인할 수 없습니다. 예약을 해제하고 이번 변경만 적용하세요.</p>}
            <label className="block"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> 원장 변경 및 이미 켜진 네이버 자동 반영을 확인했습니다. 예약 해제 시 기존 예약과 저장 키가 제거됩니다.</label>
            <button type="button" className={button+' bg-amber-300 text-black'} disabled={!confirmed||preview.plan.large&&!allow||enabled&&(!preview.plan.offer.seller||preview.personal&&!saveKey)} onClick={()=>void request('apply')}>{enabled?'변경 적용 및 예약 시작':'이번 변경만 적용'}</button>
        </section>}
        {data.history.map((h:any,i:number)=><details key={i}><summary className="cursor-pointer">{when(h.at)} · {h.state==='held'?'확인 필요':h.state==='same'?'변동 없음':'원장 반영'} {h.message}</summary>{h.plan&&<Result plan={h.plan}/>}</details>)}
        </>}
        </fieldset>
        {busy&&<p role="status">조회 중입니다…</p>}{error&&<p role="alert" className="text-rose-200">{error}</p>}{notice&&<p role="status" className="text-emerald-200">{notice}</p>}
    </details>
}
