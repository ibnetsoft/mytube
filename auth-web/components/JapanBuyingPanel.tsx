'use client'
import {useState} from 'react'

const button='rounded-lg border border-white/20 px-3 py-2 text-xs disabled:opacity-40'
const field='mt-1 w-full min-w-0 rounded-lg border border-white/15 bg-slate-950 p-2 text-sm text-white'
const grid='grid gap-3 sm:grid-cols-2 lg:grid-cols-3'
const buyerLabels={clientId:'LWA 클라이언트 ID',clientSecret:'LWA 시크릿',refreshToken:'LWA 리프레시 토큰',email:'비즈니스 구매자 이메일',group:'구매 그룹 ID',fullName:'일본 수령 담당자',postalCode:'우편번호 7자리',phoneNumber:'일본 전화번호 · 숫자만',stateOrRegion:'도도부현',city:'시구정촌',addressLine1:'번지',addressLine2:'건물·호수 (선택)',easyKey:'EasyPost 운영 API 키 (국제 추적 시)'}
const limits={unit:'개당 구매 예상가(엔)',maxQty:'주문당 최대 수량',tax:'주문당 세금(엔)',shipping:'주문당 배송비(엔)',minPayment:'네이버 최소 결제액(원)'}
const status:Record<string,string>={accepted:'아마존 접수',unknown:'결제 결과 확인 중',partial:'일부 접수 · 확인 필요',rejected:'구매 거절',SHIPPED:'출고',DELIVERED:'배달 완료',IN_TRANSIT:'운송 중',OUT_FOR_DELIVERY:'배달 출발',pre_transit:'인수 전',in_transit:'운송 중',out_for_delivery:'배달 출발',delivered:'배달 완료',failure:'배송 문제',return_to_sender:'반송',cancelled:'취소'}
const time=(at:number)=>new Date(at).toLocaleString('ko-KR')
type Props={preview?:any;accountId:string;api:(path:string,body:any)=>Promise<any>;disabled:boolean;row?:any;onChanged?:(r:any)=>Promise<void>}
export default function JapanBuyingPanel({preview,accountId,api,disabled,row,onChanged}:Props){
    const [data,setData]=useState<any>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
    const [buyer,setBuyer]=useState<Record<string,string>>({}),[safe,setSafe]=useState(false),[remove,setRemove]=useState('')
    const [automatic,setAuto]=useState(!row),[values,setValues]=useState<Record<string,string>>({maxQty:'1',shipping:'0',tax:'0',count:'1'})
    const [parcel,setParcel]=useState({number:'',carrier:''}),[allow,setAllow]=useState(false)
    const code=row?.items?.[0]?.sku?.match(/^amazon-jp-([A-Z0-9]{10})$/)?.[1]
    const asin=code||values.asin||'',jp=row?.jp,buy=jp?.buy,tracking=jp?.parcel
    const policy={asin,...Object.fromEntries(Object.keys(limits).map(k=>[k,Number(values[k])]))}
    const qty=automatic?Number(values.maxQty):row?.items[0]?.quantity
    const total=Number(values.unit||0)*qty+Number(values.tax)+Number(values.shipping)
    if(row&&!code)return null
    async function call(mode:string,more:Record<string,unknown>={}){
        if(disabled||busy)return
        setBusy(true);setNotice('');setError('')
        try{
            const result=await api('japan',{account_id:accountId,mode,id:row?.id,expected_revision:row?.revision,revision:data?.revision,...more})
            if(result.item){
                await onChanged?.(result.item)
                setNotice('주문 처리 내역을 갱신했습니다. 구매 결과와 송장을 확인하세요.')
            }else{
                setData(result)
                if(mode==='connect'){setBuyer({});setNotice('구매 계정 인증을 확인했습니다. 자동 구매는 별도로 설정하세요.')}
                if(mode==='enable')setNotice('새로 결제되는 해당 상품의 자동 구매를 설정했습니다.')
                if(mode==='remove')setNotice('자동 구매 규칙을 해제했습니다. 이미 접수된 구매는 유지됩니다.')
                if(mode==='disconnect')setNotice('구매 계정과 자동 구매 규칙을 삭제했습니다.')
            }
        }catch(e){setError(e instanceof Error?e.message:'연결 설정과 주문 상태를 확인하세요.')}
        finally{setSafe(false);setAllow(false);setRemove('');setBusy(false)}
    }
    const confirmRemove=(id:string,label:string,mode:string)=><button type="button" className={button+' text-rose-200'} onClick={()=>remove===id?void call(mode,{confirmed:true,asin:id}):setRemove(id)}>{remove===id?'다시 눌러 해제 확정':label}</button>
    return <details className="my-3 rounded-xl border border-amber-300/30 bg-amber-300/[0.035] p-4 text-xs leading-6 text-gray-300" onToggle={e=>{if(e.currentTarget.open&&!data)void call('state')}}>
        <summary className="cursor-pointer text-sm font-semibold text-amber-100">{row?'일본 아마존 주문 구매 · 해외 송장 추적 · 입고 신청':'일본 아마존 비즈니스 연결 · 자동 구매 규칙 · 배송대행지'}</summary>
        <fieldset className="mt-3 min-w-0 space-y-3" disabled={busy||disabled}>
        <button className={button} type="button" onClick={()=>void call('state')}>구매 설정 새로고침</button>
        {data&&!data.connected&&row&&<p>주문 목록 위의 일본 아마존 비즈니스 연결에서 구매 계정과 수령지를 먼저 설정하세요.</p>}
        {data&&!row&&<details open={!data.connected} className="rounded-lg bg-white/5 p-3">
            <summary className="cursor-pointer">{data.connected?'구매 계정 다시 연결':'구매 계정 연결'}</summary>
            <p className="my-3">Amazon Business 일본 Ordering 및 Package Tracking 권한과 그룹 저장 결제수단이 필요합니다. 판매자 조직의 일본 수령지만 입력하세요. 고객 주소는 전송하지 않습니다. 재연결하면 구매 규칙과 배송대행 연결이 해제됩니다.</p>
            <div className={grid}>{Object.entries(buyerLabels).map(([k,label])=><label key={k}>{label}<input type={['clientSecret','refreshToken','easyKey'].includes(k)?'password':'text'} autoComplete="off" className={field} value={buyer[k]||''} onChange={e=>{setBuyer({...buyer,[k]:e.target.value});setSafe(false)}}/></label>)}</div>
            <label className="my-3 block"><input type="checkbox" checked={safe} onChange={e=>setSafe(e.target.checked)}/> 판매자 소속 수령지이며 구매 그룹의 단가·소계·주문 총액 초과 허용률을 0%로 설정했습니다. 인증 정보와 주소를 암호화 저장합니다.</label>
            <button type="button" className={button} disabled={!safe} onClick={()=>void call('connect',{buyer,confirmed:true,safeguards:true})}>인증 확인 후 연결</button>
        </details>}
        {data?.connected&&<p className="break-words">일본 수령지 · {data.destination}　{!row&&confirmRemove('disconnect','연결·전체 규칙 삭제','disconnect')}</p>}
        {!row&&data?.rules?.map((r:any)=><div key={r.limits.asin} className="flex flex-wrap items-center gap-2 rounded-lg bg-white/5 p-2">
            <strong>{r.limits.asin}</strong> · 개당 ¥{r.limits.unit} · 최대 {r.limits.maxQty}개 · {r.remaining}건 남음 · {time(r.until)}까지
            {confirmRemove(r.limits.asin,'규칙 해제','remove')}</div>)}
        {data?.connected&&!jp&&(!row||!row.purchase||row.purchase.state==='approved')&&<div className="space-y-3 rounded-lg bg-black/15 p-3">
            <strong>{automatic?'신규 결제 주문 자동 구매':'선택 주문 1회 구매'}</strong>
            {row&&<label className="block"><input type="checkbox" checked={automatic} onChange={e=>{setAuto(e.target.checked);setAllow(false)}}/> 이 상품의 향후 주문에만 자동 구매 적용</label>}
            {automatic?<p>네이버 자동 수집을 켜세요. 등록 시점 이후 7일간 결제된 단일 상품 주문만 적용합니다. 결제 시도마다 잔여 횟수를 차감합니다.</p>:
                <p>상품주문 {row.remote_id} · 수량 {qty}개 · 결제액 {row.gross?.toLocaleString()??'미확인'}원</p>}
            <div className={grid}>
            <label>아마존 상품번호(ASIN)<input className={field} value={asin} readOnly={!!code} maxLength={10} onChange={e=>{setValues({...values,asin:e.target.value.toUpperCase()});setAllow(false)}}/></label>
            {Object.entries({...limits,...(automatic?{count:'총 구매 횟수(1~50)'}:{})}).map(([k,label])=><label key={k}>{label}<input className={field} type="number" min={0} value={values[k]??''} onChange={e=>{setValues({...values,[k]:e.target.value});setAllow(false)}}/></label>)}
            </div>
            <p className="text-sm text-amber-200">예상 한도 · 1건 ¥{total.toLocaleString()}{automatic?' / 전체 ¥'+(total*Number(values.count)).toLocaleString():''}</p>
            <p>아마존이 선택하는 판매자의 상품으로 구매합니다. 실제 가격 제한은 구매 그룹의 주문 보호 설정에 따릅니다. API에서 이 설정을 검증할 수 없습니다.</p>
            <label className="block"><input type="checkbox" checked={allow} onChange={e=>setAllow(e.target.checked)}/> 상품·수량·주소와 가격 초과 허용률 0%를 확인했으며 저장된 결제수단으로 {automatic?'향후 주문 자동 결제':'이 주문 실제 결제'}에 동의합니다.</label>
            <button type="button" className={button+' bg-amber-300 font-semibold text-black'} disabled={!allow||!total||!values.minPayment} onClick={()=>void call(automatic?'enable':'buy',{confirmed:true,safeguards:true,limits:policy,count:Number(values.count)})}>{automatic?'7일간 자동 구매 켜기':'아마존에 실제 구매 요청'}</button>
        </div>}

        {buy&&<div className="space-y-1 rounded-lg bg-black/20 p-3">
            <strong>일본 수령지까지 · {status[buy.state]||buy.state}</strong>
            <p className="break-all">요청 {buy.ref} · 주문 {buy.orders.join(', ')||'확인 중'}</p>
            <p>요청 {buy.quantity}개 · 접수 {buy.accepted??'확인 중'} · 실제 응답 금액 {buy.yen==null?'미확인':'¥'+buy.yen.toLocaleString()}</p>
            {buy.boxes.map((x:any,i:number)=><p key={i} className="break-all">{x.carrier} {x.number} · {status[x.status]||x.status}</p>)}
            {buy.checked&&<p>최근 조회 {time(buy.checked)}</p>}
            {jp.warning&&<p className="text-amber-200">{jp.warning}</p>}
            {(row.claim||['CANCELED','RETURNED'].includes(row.status))&&<p className="text-rose-200">네이버 주문 변경 감지 · 아마존 취소·반품은 별도로 확인하세요.</p>}
        </div>}
        {row&&<div className="space-y-2 rounded-lg border border-white/10 p-3">
            <strong>한국행 국제배송</strong>
            <p>일본 수령 후 발급된 국제 송장을 연결하세요. 약 1시간 간격으로 순차 조회하며 네이버 송장 전송은 아래에서 별도로 확인합니다.</p>
            {tracking?<><p className="break-all">{tracking.carrier} {tracking.number} · {status[tracking.status]||tracking.status} · {time(tracking.checked)}</p>
            {tracking.error&&<p>{tracking.error}</p>}{confirmRemove('untrack','국제 송장 추적 해제','untrack')}</>:data?.easy?<>
            <div className={grid}><label>국제 운송사 코드<input className={field} placeholder="EasyPost 운송사 코드" value={parcel.carrier} onChange={e=>{setParcel({...parcel,carrier:e.target.value});setAllow(false)}}/></label>
            <label>국제 송장 번호<input className={field} value={parcel.number} onChange={e=>{setParcel({...parcel,number:e.target.value});setAllow(false)}}/></label></div>
            <button type="button" className={button} disabled={!parcel.number||!parcel.carrier} onClick={()=>void call('parcel',{parcel,confirmed:true})}>EasyPost에 송장 전송 및 추적 시작 · 요금 발생 가능</button></>:<p>연결 설정에서 EasyPost 운영 키를 추가하세요.</p>}
        </div>}
        {(buy||tracking)&&<button type="button" className={button} disabled={!data?.connected} onClick={()=>void call('sync')}>구매 결과·송장 지금 조회</button>}
        {data?.connected&&(!row||buy)&&<Warehouse key={data.revision} row={row} data={data} call={call} preview={preview}/>}
        </fieldset>
        {busy&&<p role="status">처리 중입니다…</p>}{notice&&<p role="status" className="text-emerald-200">{notice}</p>}{error&&<p className="text-rose-200" role="alert">{error}</p>}
    </details>
}

type WarehouseProps={preview?:any;row?:any;data:any;call:(mode:string,more?:Record<string,unknown>)=>Promise<void>}
function Warehouse({preview,row,data,call}:WarehouseProps){
    const c=data.forward,f=row?.jp?.forward,buy=row?.jp?.buy
    const [fields,set]=useState<Record<string,string>>({
        account:c?.account||'',warehouse:c?.warehouse||'',days:String(c?.days??2),inspection:c?.inspection||'BARCODE',
        items:c?.items.map((x:any)=>x.asin+' '+x.id).join('\n')||'',year:String(new Date().getFullYear())
    })
    const [auto,automatic]=useState(false),[same,direct]=useState(false),[ok,agree]=useState(false)
    const change=(k:string,v:string)=>{set({...fields,[k]:v});agree(false)}
    const input=(k:string,label:string,secret=false)=><label className="block">{label}<input className={field} autoComplete="off" type={secret?'password':'text'} value={fields[k]||''} onChange={e=>change(k,e.target.value)}/></label>
    const confirmed=<label className="block"><input type="checkbox" checked={ok} onChange={e=>agree(e.target.checked)}/> {row?'해당 상품·수량과 창고행 송장을 확인했습니다. 입고를 1회 신청합니다.':'해당 창고의 송장 식별 입고 승인을 받았습니다. 선택한 자동 처리와 비용 발생에 동의합니다.'}</label>
    function connect(){
        const items=fields.items.trim().split(/\r?\n/).map(line=>{
            const [asin,id,...extra]=line.trim().split(/\s+/)
            return {asin,id:extra.length?'':id}
        })
        void call('forwardConnect',{forward:{...fields,days:Number(fields.days),auto,sameAddress:same,items},
            safeguards:true,confirmed:true,allowTracking:!!fields.carrier})
        set({...fields,token:'',customsKey:''});agree(false)
    }
    if(!row)return <section className="space-y-2 rounded-lg border border-sky-300/25 p-3">
        <strong className="text-sky-100">배송대행지 · OPENLOGI</strong>
        {c&&<><p>{c.account} / {c.warehouse} · {c.items.length}개 상품 · {c.auto?'신규 주문 자동 신청':'주문별 신청'} · {c.customs?'통관 조회 연결':'통관 미연결'} {c.carrier&&' · 자동 추적 '+c.carrier}</p>
        <button className={button} type="button" onClick={()=>{if(window.confirm('자동 입고와 조회를 중지하고 물류 설정을 삭제할까요? 이미 신청된 건은 유지됩니다.'))void call('forwardDisconnect',{confirmed:true})}}>배송대행 연결 해제</button></>}
        <details><summary className="cursor-pointer text-sky-200">{c?'설정 교체 · 인증 키 재입력':'배송대행지 연결'}</summary>
        <div className="mt-3 space-y-3">
        <p>송장번호로 입고를 식별할 수 있는 창고만 지원합니다. 계정 키는 암호화 저장하며 설정을 교체하면 기존 키와 자동 신청 조건을 덮어씁니다.</p>
        <div className={grid}>{input('account','계정 코드')}{input('warehouse','창고 코드')}{input('token','OPENLOGI 운영 토큰',true)}
        {input('days','입고 예상 소요일 (0~30일)')}
        <label>검품 기준<select className={field} value={fields.inspection} onChange={e=>change('inspection',e.target.value)}>
            <option value="BARCODE">바코드</option><option value="CODE">상품 코드</option><option value="ID">상품 ID</option><option value="NAME">상품명</option></select></label>
        {input('customsKey','유니패스 화물 조회 키 (선택)',true)}{data.easy&&input('carrier','EasyPost 자동 추적 운송사 코드 (선택 · 유료 가능)')}</div>
        <label className="block">아마존 ASIN과 창고 상품 ID · 한 줄에 한 쌍<textarea className={field} rows={3} value={fields.items} placeholder="B012345678 TS001-I00001" onChange={e=>change('items',e.target.value)}/></label>
        <label className="block"><input type="checkbox" checked={same} onChange={e=>{direct(e.target.checked);automatic(false);agree(false)}}/> 판매자 조직의 승인된 일본 수령지와 입고 창고가 같아 아마존 송장으로 입고할 수 있습니다.</label>
        {same&&<label className="block"><input type="checkbox" checked={auto} onChange={e=>{automatic(e.target.checked);agree(false)}}/> 설정 이후 결제된 연결 상품은 전량 출고 시 자동 입고 신청</label>}
        <p>수령 후 재발송하는 경우 주문별로 새 송장을 입력하세요. 운송사 코드 입력 시 단일 국제 송장이 EasyPost로 자동 전송됩니다.</p>
        {confirmed}<button className={button} type="button" disabled={!ok||!fields.token||!fields.items.trim()||!fields.days} onClick={connect}>입고 조회 권한 확인 후 저장</button>
        </div></details></section>
    const item=c?.items.find((i:any)=>i.asin===buy.asin)
    return <section className="space-y-2 break-words rounded-lg border border-sky-300/25 p-3">
        <strong className="text-sky-100">배송대행 입고 · 국제 송장</strong>
        <p>한국행 출고는 OPENLOGI에서 별도로 신청하고 출고 식별번호에 아래 연결 번호를 사용하세요.</p>
        <p>연결 번호　<code className="select-all">{buy.ref}</code></p>
        {f?.warning&&<p role="alert" className="text-amber-200">{f.warning}</p>}
        {f?.attempted&&<><p>{f.payload.warehouse} · {f.payload.items[0].id} · 입고 예정 {f.payload.arrival_date} · {f.receipt?f.receipt.id+' · 입고 '+f.receipt.received+'/'+buy.quantity+'개 · '+f.receipt.status:'접수 확인 대기'}</p>
            <p>창고행 송장　{f.payload.tracking_codes.join(', ')}</p>
            {f.shipment&&<p className="text-emerald-200">국제 송장　{f.shipment.numbers.join(', ')} · 한국행 출고 {f.shipment.id}</p>}
            {f.customs&&<p>통관 {f.customs.year} · {f.customs.hbl} · {f.customs.status||'조회 대기'} {f.customs.error&&' · 조회 실패, 번호와 연도를 확인하세요.'}</p>}
            <p>최근 확인 {time(f.checked)} · {f.next?'다음 조회 예정 '+time(f.next):'자동 처리 중지'}</p></>}
        {f?.release==='waiting'?<div className="space-y-2 text-sky-100">
            <p>통관 반출 완료 후 국내 송장 등록 예약 중 · 새 송장을 직접 전송하면 예약이 해제됩니다.</p>
            <button type="button" className={button} onClick={()=>void call('stopWaiting',{confirmed:true})}>국내 송장 예약 해제</button>
        </div>:<>
            {f?.release==='stopped'&&<p>국내 송장 자동 등록 예약이 해제됐습니다.</p>}
            {f?.release==='review'&&<p>전송 대기열 접수 여부를 주문 처리 내역에서 확인하세요.</p>}
            {f?.release==='queued'&&<p>네이버 송장 전송 요청을 접수했습니다. 주문 처리 내역을 확인하세요.</p>}
            {c?.customs&&f?.customs&&!f.hold&&f.shipment?.numbers.length===1&&row.status==='PAYED'&&
                (preview?.ready&&preview.input.kind==='dispatch'&&row.revision===preview.item.revision?<div className="rounded-lg bg-sky-900/30 p-3">
                    <p>국내 택배 {preview.input.carrier} · {preview.input.tracking} · 실제 발송 {new Date(preview.input.dispatch_at).toLocaleString('ko-KR')}</p>
                    <button className={button} type="button" onClick={()=>{
                        if(window.confirm('국내 택배 인계와 실제 국내 송장을 확인했습니까? 관세청 반출완료 확인 후 이 송장을 네이버에 자동 등록합니다.'))
                            void call('waitForCustoms',{confirmed:true,domesticConfirmed:true,preview_hash:preview.preview_hash})
                    }}>반출 확인 후 네이버 송장 등록 예약</button>
                </div>:<p>국내 택배 인계 후 아래에서 국내 송장 등록 요약을 열면 반출 확인 후 자동 등록을 예약할 수 있습니다.</p>)}
        </>}
        {!c?<p>주문 목록 위의 일본 아마존 설정에서 배송대행지를 연결하세요.</p>:f?.attempted?<>
            {!f.receipt&&input('receiptId','OPENLOGI 입고 ID (접수 결과가 없을 때 선택 입력)')}
            <button type="button" className={button} onClick={()=>void call('forwardSync',{receiptId:fields.receiptId,confirmed:true})}>입고·국제 송장 지금 조회</button>
            {f.shipment&&c.customs&&f.release!=='waiting'&&<><div className={grid}>{input('hbl','실제 발급된 H B/L 번호')}{input('year','통관 연도')}</div>
            <button type="button" className={button} disabled={!fields.hbl} onClick={()=>void call('customs',{confirmed:true,customs:{hbl:fields.hbl,year:Number(fields.year)}})}>관세청에 번호 전송 및 자동 조회</button></>}
        </>:!item?<p>창고 상품 ID를 먼저 연결하세요.</p>:buy.state!=='accepted'||buy.shipped!==buy.quantity?<p>아마존 전량 출고 대기 중</p>:<>
            <p>{c.warehouse} · {item.id} · {buy.quantity}개 · 입고 예정 {c.days}일 후</p>
            {c.sameAddress?<p>아마존 송장 {buy.boxes.map((x:any)=>x.number).join(', ')}</p>:input('numbers','일본 재발송 송장번호 (여러 건은 쉼표로 구분)')}
            {confirmed}<button className={button} type="button" disabled={!ok||!c.sameAddress&&!fields.numbers} onClick={()=>{
                agree(false);void call('inbound',{confirmed:true,...(!c.sameAddress?{numbers:fields.numbers.split(',')}: {})})
            }}>입고 신청 전송</button></>}
    </section>
}
