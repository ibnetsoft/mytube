'use client'
import {useState} from 'react'
import {purchaseNames,purchaseOptions,type PurchaseState} from '@/lib/commerceOrders'
const input='mt-1 w-full rounded-lg border border-white/15 bg-slate-950 p-2 text-sm'
export function PurchaseForm({row,disabled,save}:{row:any;disabled:boolean;save:(input:any)=>void}){
    const old=row.purchase,options=purchaseOptions(old),[state,pick]=useState<PurchaseState>(options[0])
    return <details className="my-3 rounded-lg border border-white/15 p-3 text-xs">
        <summary className="cursor-pointer">공급처 발주 · 정산　{old?old.supplier+' · '+purchaseNames[old.state as PurchaseState]:'미기록'}</summary>
        {old&&<p className="my-2">접수번호 {old.reference||'대기'} · 주문금액 {old.gross.toLocaleString()}원</p>}
        {options.length>0?<form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={e=>{
            e.preventDefault()
            const b=new FormData(e.currentTarget)
            save({state,supplier:b.get('supplier'),reference:b.get('reference'),gross:Number(b.get('gross')),settlement:Number(b.get('settlement')),expenses:Number(b.get('expenses')),confirmed:b.has('confirmed')})
        }}>
            <label>처리 단계<select className={input} value={state} onChange={e=>pick(e.target.value as PurchaseState)}>{options.map(s=><option key={s} value={s}>{purchaseNames[s]}</option>)}</select></label>
            {!old&&<><label>공급처명 또는 코드<input name="supplier" className={input} maxLength={100} required/></label>
            <label>주문금액 (원)<input className={input} name="gross" required type="number" min="0"/></label></>}
            {state==='accepted'&&<label>공급처 접수번호<input className={input} name="reference" required maxLength={100}/></label>}
            {state==='settled'&&<><label>실정산액 (원)<input name="settlement" className={input} type="number" min="0" required/></label>
            <label>매입·배송·반품 등 실제 순비용 (원)<input className={input} name="expenses" type="number" min="0" required/></label></>}
            <label key={state}><input name="confirmed" type="checkbox" required/> 주문·품목과 공급처 처리 결과를 확인했습니다. 이 기록은 실제 발주나 결제를 실행하지 않습니다.</label>
            <button disabled={disabled} className={input}>처리 기록 저장</button>
        </form>:<p>실정산액 {old.settlement.toLocaleString()}원 · 비용 {old.expenses.toLocaleString()}원 · 차익 {(old.settlement-old.expenses).toLocaleString()}원</p>}
    </details>
}
export function PurchaseTotals({items}:{items:any[]}){
    const approved=items.filter(o=>o.purchase?.state==='approved'&&!o.claim&&!o.unsupported.length&&['ACCEPT','INSTRUCT','PAYED'].includes(o.status)&&!o.items.some((i:any)=>i.cancelled||i.held))
    const settled=items.filter(o=>o.purchase?.state==='settled')
    const sum=(key:string)=>settled.reduce((total,o)=>total+o.purchase[key],0)
    const cell=(v:unknown)=>{const s=String(v??'');return '"'+(/^[=+@\-\s]/.test(s)?"'":"")+s.replace(/"/g,'""')+'"'}
    const csv=[['공급처','마켓 주문번호','배송 단위','SKU','상품명','옵션','수량'],...approved.flatMap(o=>o.items.map((i:any)=>[o.purchase.supplier,o.order_id,o.remote_id,i.sku,i.name,i.option,i.quantity]))].map(r=>r.map(cell).join(',')).join('\r\n')
    return <div className="flex flex-wrap gap-3 rounded-xl bg-white/5 p-3 text-xs"><span>현재 계정 · 이 페이지 정산 완료 {settled.length}건</span><span>실정산액 {sum('settlement').toLocaleString()}원</span><span>비용 {sum('expenses').toLocaleString()}원</span><strong>차익 {(sum('settlement')-sum('expenses')).toLocaleString()}원</strong>
        {!!approved.length&&<a className="text-teal-300 underline" download="purchase-orders.csv" href={'data:text/csv;charset=utf-8,'+encodeURIComponent('\uFEFF'+csv)}>발주 승인 {approved.length}건 CSV · 배송지 제외</a>}</div>
}
