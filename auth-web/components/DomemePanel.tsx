'use client'
import {useEffect,useState} from 'react'
import {domeDefaults} from '@/lib/domeme'

const empty={...domeDefaults,name:'',contact:'',shipping:0}
const input='mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white'
const button='rounded-lg border border-white/20 px-4 py-2 text-sm disabled:opacity-40'
export default function DomemePanel({connectionId,headers,onChanged}:{connectionId:string;headers:Record<string,string>;onChanged:()=>void}){
    const [rules,setRules]=useState<any[]>([]),[configured,ready]=useState(false),[selected,select]=useState('')
    const [config,edit]=useState(empty),[busy,wait]=useState(true),[message,report]=useState('')
    const current=rules.find(r=>r.config.seller===selected)
    async function api(body?:any){
        const r=await fetch('/api/commerce/domeme?connection_id='+encodeURIComponent(connectionId),{headers:{...headers,'Content-Type':'application/json'},...(body?{method:'POST',body:JSON.stringify({connection_id:connectionId,...body})}:{})})
        const data=await r.json()
        if(!r.ok)throw Error(data.error||'도매매 연결을 확인하세요.')
        return data
    }
    async function load(seller?:string){
        const data=await api()
        setRules(data.rules);ready(data.configured)
        const target=seller===undefined?data.rules[0]:data.rules.find((v:any)=>v.config.seller===seller)
        select(target?.config.seller||'');edit(target?.config||empty)
    }
    useEffect(()=>{void load().catch(e=>report(e.message)).finally(()=>wait(false))},[connectionId])
    async function run(action:'save'|'sync'|'reload'){
        report('');wait(true)
        try{
            if(action!=='reload'){
                await api({action,version:current?.version||0,...(action==='save'?{config}:{seller:selected})})
                if(action==='sync')onChanged()
                report(action==='save'?'공급처 설정을 저장했습니다.':'수집 실행 결과를 확인하세요.')
            }
            await load(action==='reload'?selected:config.seller)
        }catch(e:any){report(e.message)}finally{wait(false)}
    }
    const dirty=!current||JSON.stringify(current.config)!==JSON.stringify(config)
    const fields=[['name','공급처명'],['seller','도매매 판매자 ID'],['contact','업무 연락처'],['shipping','참고 배송비 (원)'],['keyword','신규 상품 검색어'],['safety','옵션별 안전재고'],['limit','수집 한도 (1~500)']] as const
    return <details className="rounded-xl border border-teal-400/25 bg-teal-950/15 p-4">
        <summary className="cursor-pointer text-sm font-semibold">도매매 공급처 · 상품 자동 수집과 재고 동기화　{rules.length}곳</summary>
        <fieldset disabled={busy} className="mt-4 space-y-4 text-sm text-gray-300">
        <p>상품 하나는 기존 상품 URL 입력창에서, 여러 상품은 아래에서 수집하세요. 판매가는 직접 검토하며 마켓 반영은 기존 가격·재고 동기화 설정을 따릅니다.</p>
        {!configured&&<p className="text-amber-300">서버에 상품정보 동기화 권한과 접속 IP가 승인된 DOMEME_API_KEY를 설정하면 실행할 수 있습니다.</p>}
        <label className="block">공급처 선택<select className={input} value={selected} onChange={e=>{select(e.target.value);report('');edit(rules.find(v=>v.config.seller===e.target.value)?.config||empty)}}>
            <option value="">새 공급처 등록</option>{rules.map(r=><option key={r.config.seller} value={r.config.seller}>{r.config.name} · {r.config.seller}</option>)}
        </select></label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">{fields.map(([k,label])=><label key={k}>{label}<input className={input} disabled={k==='seller'&&!!selected} value={config[k]} type={typeof empty[k]==='number'?'number':'text'} onChange={e=>edit({...config,[k]:typeof empty[k]==='number'?Number(e.target.value):e.target.value})}/></label>)}
        <label>수집 주기<select className={input} value={config.minutes} onChange={e=>edit({...config,minutes:Number(e.target.value)})}>{[15,30,60,180].map(t=><option key={t} value={t}>{t}분</option>)}</select></label></div>
        <label className="block">지정 상품번호 · 쉼표 또는 줄바꿈<textarea className={input} value={config.product_ids} onChange={e=>edit({...config,product_ids:e.target.value})}/></label>
        <label className="flex gap-2"><input type="checkbox" checked={config.enabled} onChange={e=>edit({...config,enabled:e.target.checked})}/>예약 수집 및 상품 원장 재고 갱신</label>
        <p className="text-xs text-gray-400">기존 연결은 검색 조건을 바꿔도 유지됩니다. 한 번에 기존 10개와 신규 검색 최대 5개씩 처리합니다. 공급처 배송비는 참고용이며 마켓별 정책을 따릅니다.</p>
        <div className="flex flex-wrap gap-2">
        <button type="button" className={button} onClick={()=>void run('save')}>공급처 저장</button>
        <button type="button" disabled={dirty||!configured} className={button+' bg-teal-700 text-white'} onClick={()=>void run('sync')}>지금 수집 · 동기화</button>
        <button type="button" className={button} onClick={()=>void run('reload')}>새로고침</button></div>
        <p role="status">{busy?'확인 중…':message}</p>
        {current&&<><p>연결 상품 {current.linked.length}개 · {current.config.enabled?'예약 사용':'수동'} · {current.lease>Date.now()?'수집 중':'대기'}</p>
        <div className="max-h-56 space-y-1 overflow-auto text-xs">{current.history.map((h:any)=><details key={h.at} open={h.held>0&&h.at===current.history[0].at}><summary className="cursor-pointer py-1">{new Date(h.at).toLocaleString('ko-KR')} · {h.automatic?'예약':'수동'} · 신규 {h.created} / 변경 {h.updated} / 동일 {h.same} / 품절 {h.zeroed} / 보류 {h.held}{h.more?' · 다음 묶음 또는 한도 확인':''}</summary>{h.issues.map((m:string,i:number)=><p className="text-amber-300" key={i}>{m}</p>)}</details>)}</div>
        <details><summary>연결 상품번호</summary><p className="max-h-28 overflow-auto">{current.linked.join(', ')}</p></details></>}
        </fieldset></details>
}
