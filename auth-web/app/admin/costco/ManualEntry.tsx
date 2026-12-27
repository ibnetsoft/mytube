'use client'
import {useState} from 'react'
import type {overview} from '@/lib/costcoService'

type Data=Awaited<ReturnType<typeof overview>>
type Row=Data['rows'][number]
const field='mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white'
const statuses={inStock:'구매 가능',outOfStock:'품절',unknown:'미확인'}

export default function ManualEntry({disabled,item,save,cancel}:{
    disabled:boolean;item?:Row;save:(rows:string[][])=>Promise<boolean>;cancel:()=>void
}){
    const [batch,setBatch]=useState(false),[text,setText]=useState('')
    const rows=text.split(/\r?\n/).filter(line=>line.trim()).map(line=>line.split('\t'))
    return <form className="space-y-4" autoComplete="off" onSubmit={async e=>{
        e.preventDefault()
        const form=e.currentTarget,values=new FormData(form)
        const records=batch?rows:[['ref','name','cost','stock','market'].map(k=>String(values.get(k)||''))]
        if(await save(records)){form.reset();setText('')}
    }}>
        <fieldset disabled={disabled} className="space-y-4">
            <div className="flex flex-wrap items-center gap-4">
                <h2 className="font-semibold">{item?'상품 기록 갱신':'상품 직접 입력'}</h2>
                {!item&&<button type="button" className="text-sm text-emerald-300 underline underline-offset-4" onClick={()=>setBatch(!batch)}>{batch?'한 개씩 입력':'엑셀에서 여러 행 붙여넣기'}</button>}
            </div>
            {batch?<div className="space-y-2">
                <label className="block text-sm">상품번호 또는 URL · 상품명 · 매입가 · 재고 · 비교가(선택)
                    <textarea rows={5} className={field} required value={text} onChange={e=>setText(e.target.value)}
                        placeholder={'123456\t예시 상품 500g × 2\t19,970\t구매 가능\t32,900'}/>
                </label>
                <p className="text-xs leading-5 text-slate-400">제목 행을 빼고 최대 200행을 복사하세요. 재고는 구매 가능, 품절, 미확인 중 하나를 입력하세요. 현재 {rows.length}행</p>
            </div>:<div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-12">
                <label className="lg:col-span-3">상품번호 또는 코스트코 URL<input name="ref" className={field} placeholder="상품번호 또는 상품 링크" maxLength={1500} required readOnly={!!item} defaultValue={item?.url}/></label>
                <label className="lg:col-span-3">상품명<input name="name" className={field} required maxLength={400} defaultValue={item?.name} placeholder="규격과 수량 포함"/></label>
                <label className="lg:col-span-2">매입가(원)<input name="cost" className={field} inputMode="numeric" required maxLength={16} defaultValue={item?.price??''} placeholder="19,970"/></label>
                <label className="lg:col-span-2">재고<select name="stock" className={field} defaultValue={item?.stock||'unknown'}>{Object.entries(statuses).map(([id,title])=><option value={id} key={id}>{title}</option>)}</select></label>
                <label className="lg:col-span-2">비교가(원) · 선택<input name="market" className={field} inputMode="numeric" maxLength={16} placeholder="직접 확인한 가격"/></label>
            </div>}
            <div className="flex flex-wrap items-center gap-3">
                <button className="rounded-lg bg-emerald-300 px-5 py-2 font-bold text-slate-950 disabled:opacity-50" disabled={batch&&(!rows.length||rows.length>200)}>{batch?rows.length+'개 저장':item?'새 가격·재고 저장':'수동 기록 저장'}</button>
                {item&&<button type="button" className="text-sm underline" onClick={cancel}>취소</button>}
                <p className="text-xs leading-5 text-slate-400">URL에서는 상품번호만 읽습니다. 같은 번호는 이력에 추가하며 비교가를 비워두면 종전 비교가는 지웁니다.</p>
            </div>
        </fieldset>
    </form>
}
