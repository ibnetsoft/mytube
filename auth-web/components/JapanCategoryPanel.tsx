'use client'
import {useEffect,useRef,useState} from 'react'
import {japanCategory,japanDefaults,japanPrice,japanPage,japanRules,type JapanRow} from '@/lib/japanCategory'
import {JP_TAX,SHIPPING_FIELDS} from '@/lib/domesticMarketCatalog'

const input='mt-1 w-full min-w-0 rounded-lg border border-white/15 bg-gray-950 p-2 text-sm text-gray-100'
const btn='rounded-lg border border-white/20 px-3 py-2 text-xs disabled:opacity-40'
const primary='rounded-lg bg-amber-300 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-40'
const grid='grid gap-3 sm:grid-cols-2 lg:grid-cols-4'
const fields={fx:'1엔당 원화',shipping:'배송비·기타 원가(원)',fee:'수수료(%)',margin:'목표 마진율(%)',minProfit:'최소 이익(원)',minYen:'최저가(엔)',maxYen:'최고가(엔) · 0 무제한',rating:'최저 평점',reviews:'최소 리뷰 수'}
type Candidate=JapanRow&{selected:boolean}
type Props={connectionId:string;headers:Record<string,string>;onStage:(batch:any)=>void;disabled:boolean}

export default function JapanCategoryPanel({connectionId,headers,onStage,disabled}:Props){
    const [url,setUrl]=useState(''),[rules,setRules]=useState(japanDefaults),[date,setDate]=useState('')
    const [access,setAccess]=useState<{connected:boolean;translation:boolean}|null>(null),[translate,setTranslate]=useState(false)
    const [providerKey,setProviderKey]=useState(''),[translateKey,setTranslateKey]=useState('')
    const [rights,setRights]=useState(false),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false)
    const [rows,setRows]=useState<Candidate[]>([]),[message,setMessage]=useState(''),[error,setError]=useState('')
    const [start,setStart]=useState(1),[limit,setLimit]=useState(1),[progress,setProgress]=useState(''),[skip,setSkip]=useState<Record<string,number>>({})
    const [profile,setProfile]=useState({category_id:'',manufacturer:'',origin:'',as_phone:'',as_description:'',purchase_tax:'',notice_type:'',shipping:{} as Record<string,string>})
    const stop=useRef(false),alive=useRef(true),last=useRef(''),[opened,setOpened]=useState(false)
    const call=async(action:string,args:object={})=>{
        const r=await fetch('/api/commerce/amazon-jp',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({connection_id:connectionId,action,...args})})
        const d=await r.json()
        if(!r.ok)throw Error(d.error||'상품 요청 실패')
        return d
    }
    useEffect(()=>{alive.current=true;return()=>{stop.current=true;alive.current=false}},[])
    async function run(task:()=>Promise<void>){
        if(busy||disabled)return
        setBusy(true);setError('');setMessage('')
        try{await task()}catch(e){setError(e instanceof Error?e.message:'다시 시도하세요.')}finally{setBusy(false)}
    }
    function reset(){
        setRows([]);setSkip({});setProgress('');setConfirmed(false);last.current=''
    }
    async function collect(file?:File){
        const {url:canonical}=japanCategory(url)
        japanRules(rules)
        if(!rights||!Number.isInteger(start)||start<1||!Number.isInteger(limit)||limit<1||limit>100)throw Error('이용 권한과 조회 범위(1~100페이지)를 확인하세요.')
        const signature=JSON.stringify([canonical,rules,!!file])
        if(rows.length&&last.current!==signature)throw Error('조회 조건을 바꾸려면 아래 수집 목록을 먼저 비우세요.')
        last.current=signature;stop.current=false;setConfirmed(false)
        const seen=new Set(rows.map(x=>x.asin)),counts={...skip}
        for(let page=start;page<start+(file?1:limit);page++){
            setProgress(page+'페이지 조회 중')
            let data:ReturnType<typeof japanPage>&{warning?:string}
            try{
                if(file){
                    if(file.size>2*1024*1024)throw Error('2MB 이하의 공급처 JSON을 선택하세요.')
                    data=japanPage(JSON.parse(await file.text()),page,rules)
                }else data=await call('collect',{url:canonical,page,rules,rights,translate,providerKey:providerKey.trim(),translateKey:translate?translateKey.trim():''})
            }catch(e){setProgress(page+'페이지에서 중단 · 이어서 수집 가능');throw e}
            if(!alive.current)break
            if(data.warning)setMessage(data.warning)
            for(const [k,n] of Object.entries(data.skips))counts[k]=(counts[k]||0)+n
            const added:Candidate[]=[]
            for(const x of data.rows){
                if(seen.has(x.asin)){counts['중복']=(counts['중복']||0)+1;continue}
                seen.add(x.asin);added.push({...x,selected:false})
            }
            setSkip({...counts});setRows(prev=>prev.concat(added));setStart(page+1)
            const end=!data.received||!data.total||page>=data.total
            setProgress(page+' / '+(data.total??'전체 미제공')+'페이지 조회 완료'+(stop.current?' · 중지됨':end?' · 제공된 마지막 페이지':''))
            if(stop.current||end||file)break
        }
    }
    const selected=rows.filter(x=>x.selected)
    function update(asin:string,changes:Partial<Candidate>){
        setConfirmed(false);setRows(v=>v.map(x=>x.asin===asin?{...x,...changes}:x))
    }
    async function draft(x:Candidate){
        const facts=[x.title,x.brand,x.model,x.description].filter(Boolean).join('\n')
        const r=await fetch('/api/commerce/copy',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({connection_id:connectionId,title:x.ko||x.title.slice(0,300),facts})})
        const answer=await r.json()
        if(!r.ok)throw Error(answer.error||'상세 문구를 작성하지 못했습니다.')
        update(x.asin,{ko:x.ko||answer.headline,description:[x.description,answer.intro].filter(Boolean).join('\n').slice(0,1500)})
        setMessage('AI 초안을 추가했습니다. 상품 원문과 대조한 뒤 검토하세요.')
    }
    async function stage(){
        const args={url,rules,rights,confirmed,profile,rows:selected}
        if(new Blob([JSON.stringify(args)]).size>250000)throw Error('선택 자료가 큽니다. 수량을 나눠 접수하세요.')
        const next=await call('stage',args)
        if(alive.current){onStage(next);setConfirmed(false);setMessage('아래 일괄 등록에서 계정 선택 후 상품원장에 저장하고 네이버 등록 요약을 확인하세요.')}
    }
    return <details className="mb-4 rounded-2xl border border-amber-300/30 bg-amber-300/[0.035] p-4 sm:p-5" onToggle={e=>{
        if(e.currentTarget.open&&!opened){setOpened(true);void run(async()=>setAccess(await call('status')))}
    }}>
        <summary className="cursor-pointer font-semibold text-amber-100">일본 아마존 카테고리 수집 → 네이버 스마트스토어</summary>
        <div className="mt-4 space-y-4 text-xs leading-6 text-gray-300">
        <p>① 하위 카테고리 조회　② 상품과 판매 조건 검수　③ 일괄 등록에서 네이버 전송</p>
        <fieldset disabled={busy||disabled} className="rounded-xl bg-white/5 p-3">
        <p className="mb-2 text-amber-100">{access?.connected?'공용 수집 연결 사용 가능':'URL 자동 조회에는 Rainforest API 키가 필요합니다.'} 개인 키를 입력하면 우선 사용하며 접수 내역에는 저장하지 않습니다.</p>
        <div className="grid gap-3 sm:grid-cols-2">
        <label>Rainforest API 키<input type="password" autoComplete="off" maxLength={256} className={input} value={providerKey} placeholder={access?.connected?'공용 연결 사용 중':'상품 수집용 개인 키'} onChange={e=>setProviderKey(e.target.value)}/></label>
        <label>Google Cloud Translation 키 · 선택<input type="password" autoComplete="off" maxLength={256} className={input} value={translateKey} placeholder={access?.translation?'공용 연결 사용 가능':'미입력 시 한국어 상품명 직접 작성'} onChange={e=>{setTranslateKey(e.target.value);if(!e.target.value.trim())setTranslate(false)}}/></label>
        </div>
        {(providerKey||translateKey)&&<button type="button" className={btn+' mt-2'} onClick={()=>{setProviderKey('');setTranslateKey('');setTranslate(false)}}>입력한 키 지우기</button>}
        </fieldset>
        <fieldset disabled={busy||disabled||!!rows.length} className="space-y-3">
        <label className="block">일본 아마존 카테고리 URL<input className={input} value={url} placeholder="https://www.amazon.co.jp/b?node=…" onChange={e=>setUrl(e.target.value)}/></label>
        <p>카테고리 번호만 사용합니다. 검색·정렬 조건은 가져오지 않습니다. 최하위 카테고리에서 제공되는 페이지까지만 조회합니다.</p>
        <div className={grid}>
        {(Object.keys(fields) as (keyof typeof fields)[]).map(k=><label key={k}>{fields[k]}<input className={input} type="number" min="0" step="any" value={rules[k]||''} placeholder="0" onChange={e=>{if(k==='fx')setDate('');setRules({...rules,[k]:Number(e.target.value)})}}/></label>)}
        <label>제외 브랜드·단어<input className={input} placeholder="쉼표로 구분" value={rules.exclude} onChange={e=>setRules({...rules,exclude:e.target.value})}/></label>
        </div>
        <button className={btn} type="button" onClick={()=>void run(async()=>{const d=await call('rate');setRules({...rules,fx:d.fx});setDate(d.date)})}>ECB 참고 환율 적용</button> {date} · 환율과 비용은 수정할 수 있습니다. 판매가는 100원 단위로 올림합니다.
        </fieldset>
        <fieldset disabled={busy||disabled} className="space-y-3">
        <div className={grid}><label>시작 페이지<input className={input} type="number" min="1" value={start} onChange={e=>setStart(Number(e.target.value))}/></label>
        <label>연속 조회 페이지 수<input className={input} type="number" min="1" max="100" value={limit} onChange={e=>setLimit(Number(e.target.value))}/></label></div>
        <label className="block"><input type="checkbox" checked={rights} onChange={e=>setRights(e.target.checked)}/> 상품 정보·이미지의 수집, 번역 및 판매용 사용 권한을 확인했습니다.</label>
        {(access?.translation||translateKey.trim())&&<label className="block"><input type="checkbox" checked={translate} onChange={e=>setTranslate(e.target.checked)}/> Google 번역으로 상품명 초안 작성 · 별도 과금</label>}
        <div className="flex flex-wrap items-center gap-3"><button className={primary} type="button" disabled={!rights||!access?.connected&&!providerKey.trim()} onClick={()=>void run(()=>collect())}>{rows.length?'이어서 수집':'카테고리 자동 수집'}</button>
        <label>공급처 JSON<input className="ml-2 max-w-full" disabled={!rights} type="file" accept=".json" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void run(()=>collect(f))}}/></label>
        {!!progress&&<button className={btn} type="button" onClick={()=>{reset();setStart(1);setMessage('');setError('')}}>화면 목록 비우기</button>}</div>
        <p>외부 조회 비용 발생 가능 · 하루 100페이지 한도 · 창을 닫기 전 검수 목록을 일괄 접수하세요.</p>
        </fieldset>
        {busy&&<button type="button" className={btn} onClick={()=>{stop.current=true}}>현재 요청 후 중지</button>}
        <p aria-live="polite">{progress} · 후보 {rows.length}개 {Object.entries(skip).map(([k,v])=>' · '+k+' '+v).join('')}</p>

        {!!rows.length&&<fieldset disabled={busy||disabled} className="space-y-4">
        <div className="flex flex-wrap items-center gap-3"><strong>선택 {selected.length} / 100</strong>
        <button type="button" className={btn} onClick={()=>{setConfirmed(false);setRows(rows.map((x,i)=>({...x,selected:i<100})))}}>앞 100개 선택</button>
        <button type="button" className={btn} onClick={()=>{setConfirmed(false);setRows(rows.map(x=>({...x,selected:false})))}}>선택 해제</button>
        <button type="button" className={btn} onClick={()=>{setConfirmed(false);setRows(rows.filter(x=>!x.selected))}}>선택 항목 화면에서 제외</button></div>
        <div className="max-h-[32rem] space-y-2 overflow-y-auto">
        {rows.map(x=>{
            const {price,profit}=japanPrice(x.yen,rules)
            return <div key={x.asin} className="rounded-xl border border-white/10 bg-black/15 p-3">
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={x.selected} disabled={!x.selected&&selected.length>=100} onChange={e=>update(x.asin,{selected:e.target.checked})}/>{x.title}</label>
            <a className="text-amber-200 underline" target="_blank" rel="noopener noreferrer" href={'https://www.amazon.co.jp/dp/'+x.asin}>{x.asin} 원본 확인</a>
            <span> · ¥{x.yen.toLocaleString()} → {price.toLocaleString()}원 · 예상 이익 {profit.toLocaleString()}원 · 평점 {x.rating||'미확인'} · 리뷰 {x.reviews} · {x.stock?'수량 입력됨':'재고 확인 필요'}</span>
            {x.selected&&<div className={grid+' mt-2'}>
            <label className="sm:col-span-2">한국어 상품명<input className={input} value={x.ko} maxLength={100} onChange={e=>update(x.asin,{ko:e.target.value})}/></label>
            <label>모델명<input className={input} value={x.model} maxLength={50} onChange={e=>update(x.asin,{model:e.target.value})}/></label>
            <label>확인한 판매 가능 수량<input className={input} type="number" min="1" value={x.stock??''} onChange={e=>update(x.asin,{stock:Number(e.target.value)||null})}/></label>
            <label className="sm:col-span-2">상세 설명 · 비우면 상품명과 확인한 정보로 생성<textarea className={input} value={x.description} maxLength={1500} onChange={e=>update(x.asin,{description:e.target.value})}/></label>
            <button type="button" className={btn} disabled={!rights||x.description.length>1100} onClick={()=>void run(()=>draft(x))}>AI 상세 문구 추가 · 원문·브랜드·모델·설명 제공</button>
            <label className="sm:col-span-2">판매 허가를 받은 원본 사진 URL<input className={input} value={x.image} onChange={e=>update(x.asin,{image:e.target.value})}/></label>
            </div>}
            </div>
        })}</div>
        <p>선택 상품에 공통으로 적용할 판매 정보입니다. 정보가 서로 다른 상품은 나누어 접수하세요. 빈 항목은 상품별로 보완해야 게시할 수 있습니다.</p>
        <div className={grid} onChangeCapture={()=>setConfirmed(false)}>
        <label>관부가세<select className={input} value={profile.purchase_tax} onChange={e=>setProfile({...profile,purchase_tax:e.target.value})}><option value="">선택</option>{Object.entries(JP_TAX).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <label>적용 상품 고시<select className={input} value={profile.notice_type} onChange={e=>setProfile({...profile,notice_type:e.target.value})}><option value="">선택</option><option value="ETC">기타 재화 해당 상품</option><option value="WEAR">의류 · 개별 고시 보완</option></select></label>
        {Object.entries({category_id:'네이버 최하위 카테고리 번호 · 공란 시 추천',manufacturer:'제조자',origin:'실제 원산지',as_phone:'소비자 상담 전화번호',as_description:'A/S 안내'}).map(([k,label])=><label key={k}>{label}<input className={input} value={profile[k as Exclude<keyof typeof profile,'shipping'>]} onChange={e=>setProfile({...profile,[k]:e.target.value})}/></label>)}
        {SHIPPING_FIELDS.naver.map(({key,label})=><label key={key}>{key==='outboundLocationId'?'해외 출고지 주소록 ID':label}<input className={input} value={profile.shipping[key]||''} onChange={e=>setProfile({...profile,shipping:{...profile.shipping,[key]:e.target.value}})}/></label>)}
        </div>
        <label className="block text-amber-100"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> 선택한 모든 상품이 단일 옵션 새상품·일반 과세·비성인 상품이며, 실제 재고·가격·번역·고시·해외 출고지·구매대행 가능 여부 및 KC 면제 요건을 확인했습니다.</label>
        <button type="button" className={primary} disabled={!confirmed||!rights||!selected.length} onClick={()=>void run(stage)}>네이버 등록 검토 목록 만들기</button>
        </fieldset>}
        {message&&<p role="status" className="text-emerald-200">{message}</p>}
        {error&&<p role="alert" className="text-rose-200">{error}</p>}
        </div>
    </details>
}
