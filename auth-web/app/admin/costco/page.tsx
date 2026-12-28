'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import {ArrowUpRight,ChevronDown,RefreshCw,Search,Settings2} from 'lucide-react'
import {authedFetch,useAuthToken} from '../referrals/_hooks'
import {supabase} from '@/lib/supabaseClient'
import ManualEntry from './ManualEntry'
import type {overview} from '@/lib/costcoService'

type Data=Awaited<ReturnType<typeof overview>>
const won=(n?:number|null)=>n==null?'—':n.toLocaleString('ko-KR')+'원'
const time=(n?:number|null)=>n?new Date(n).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'short',timeStyle:'short'}):'—'
const field='w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white'
const button='rounded-lg border border-slate-700 px-3 py-2 text-sm font-medium hover:bg-slate-800 disabled:opacity-40'
const filters=[['all','전체 기록'],['profit','수익 후보'],['priced','비교가 확보'],['change','변동 알림'],['ending','70·700원 끝자리']] as const

// A catalog pass can outlast the access token captured when the page opened.
async function requestCatalog(path:string,init?:RequestInit){
    const {data:{session}}=await supabase.auth.getSession()
    if(!session?.access_token)throw Error('로그인 세션이 만료되었습니다. 다시 로그인한 후 수집을 이어가세요.')
    return authedFetch(session.access_token,'/api/admin/costco'+path,init)
}

export default function Costco(){
    const {ready,token}=useAuthToken()
    const [data,setData]=useState<Data>(),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false)
    const [filter,setFilter]=useState('all'),[page,setPage]=useState(1),[q,setQ]=useState('')
    const [mode,setMode]=useState('playwright')
    const [manual,setManual]=useState(false),[editing,setEditing]=useState<Data['rows'][number]>()
    const [running,setRunning]=useState(false),stop=useRef(false)
    useEffect(()=>()=>{stop.current=true},[])
    function switchView(next:boolean){
        setManual(next);setEditing(undefined);setFilter('all');setPage(1);setQ('');setMsg('')
    }
    const sequence=useRef(0),loaded=useRef(-1)
    const refresh=useCallback(async()=>{
        if(!token)return
        const serial=++sequence.current
        try{
            const response=await requestCatalog('?'+new URLSearchParams({q,page:String(page),filter,view:manual?'manual':'catalog'}))
            const next=await response.json()
            if(serial!==sequence.current)return
            if(!response.ok)throw Error(next.error||'최고 관리자 권한이 필요합니다.')
            if(loaded.current!==next.config.revision){setMode(next.config.mode);loaded.current=next.config.revision}
            setData(next)
        }catch(e){if(serial===sequence.current)setMsg((e as Error).message)}
    },[token,q,page,filter,manual])
    useEffect(()=>{void refresh()},[refresh])
    useEffect(()=>{
        if(manual||running||(!data?.config.enabled&&!data?.config.busy))return
        const id=setInterval(()=>{if(!document.hidden)void refresh()},data.config.busy?12000:120000)
        return ()=>clearInterval(id)
    },[refresh,data?.config.enabled,data?.config.busy,manual,running])
    const c=data?.config
    const feedBlocked=c?.mode==='feed'&&(!c.approved||!c.hasFeed)
    async function send(action:string,values={}){
        setBusy(true);setMsg('')
        try{
            await submit({action,revision:c?.revision,...values})
            setMsg(action==='run'?'다음 예약 실행에서 확인합니다.':action==='stop'?'정기 확인을 중지했습니다.':'설정을 저장했습니다.')
            await refresh()
        }catch(e){setMsg((e as Error).message)}finally{setBusy(false)}
    }
    async function submit(payload:object){
        const response=await requestCatalog('',{method:'POST',body:JSON.stringify(payload)})
        const result=await response.json()
        if(!response.ok)throw Error(result.error||'작업을 완료하지 못했습니다.')
        return result
    }
    async function saveRows(rows:string[][]){
        setBusy(true);setMsg('')
        try{
            const result=await submit({action:'observe',manualRevision:data?.manualRevision,rows})
            setMsg('수동 기록 저장 완료 · 신규 '+result.added+'개 · 갱신 '+result.updated+'개')
            setEditing(undefined);setFilter('all');setQ('');setPage(1)
            await refresh()
            return true
        }catch(e){setMsg((e as Error).message);return false}
        finally{setBusy(false)}
    }
    async function runOnce(){
        if(!c||running||busy||c.enabled||c.busy||feedBlocked)return
        let revision=c.revision
        let action='once'
        stop.current=false;setBusy(true);setRunning(true);setMsg('1회 수집을 시작합니다. 이 화면을 열어 두세요.')
        try{
            do{
                const result=await submit({action,revision})
                if(!result.active)throw Error('다른 작업이 실행 중입니다. 새로고침 후 확인하세요.')
                if(!result.ok)throw Error(result.message||'수집을 중단했습니다.')
                revision=result.revision
                action='continueOnce'
                const p=result.progress
                const summary=p.done+'페이지 · 상품 '+p.count+'개 · 오류 '+p.errors+'건'
                if(!result.more){setMsg((p.errors?'일부 누락 · ':'1회 수집 완료 · ')+summary);break}
                setMsg((p.pricing?'네이버 비교 대기 '+p.pricing+'개':'수집 중 · 남은 분류 '+p.left+'개')+' · '+summary)
                if(stop.current){setMsg('일시정지 · '+summary);break}
            }while(!stop.current)
        }catch(e){setMsg((e as Error).message)}
        finally{setRunning(false);setBusy(false);await refresh()}
    }
    return <main className="min-h-screen bg-[#0b1019] px-4 py-8 text-slate-100 sm:px-8">
        <div className="mx-auto max-w-7xl space-y-6">
            <a className="text-sm text-slate-400 hover:text-white" href="/dashboard">← 관리자 화면</a>
            <header className="flex flex-wrap items-center justify-between gap-4">
                <div><h1 className="text-3xl font-bold tracking-tight">코스트코 소싱센터</h1>
                    <p className="mt-2 text-sm text-slate-400">온라인몰 상품을 비교하고 스마트스토어 판매 시 예상 이익을 검토합니다.</p></div>
                {token&&<div className="flex gap-2"><button className={button} disabled={busy} onClick={()=>{setMsg('');void refresh()}}><RefreshCw className="mr-2 inline" size={15}/>새로고침</button>
                    {!manual&&c?.enabled&&<><button className={button} disabled={busy||c.busy||!!data?.scan} onClick={()=>send('run')}>지금 확인 요청</button>
                        <button className={button} disabled={busy||c.busy} onClick={()=>send('stop')}>중지</button></>}
                </div>}
            </header>
            {token&&<div className="flex flex-wrap gap-2">
                {([false,true] as const).map(v=><button key={String(v)} type="button" disabled={busy} aria-pressed={manual===v}
                    className={button+(manual===v?' border-emerald-400 bg-emerald-400/10 text-emerald-200':'')} onClick={()=>switchView(v)}>
                    {v?'직접 입력 · 엑셀':'온라인몰 전체 수집'}
                </button>)}
            </div>}
            {ready&&!token&&<section className="space-y-4 rounded-2xl border border-slate-800 bg-[#111a28] p-6">
                <h2 className="text-lg font-semibold">로그인 없이 이 PC에서 수집</h2>
                <p className="text-sm leading-6 text-slate-300">로컬 수집기를 실행한 PC에서 열 수 있습니다. 공개 상품 목록을 한 번씩 확인하며 정기 수집은 꺼져 있습니다. 결과는 이 PC에만 저장됩니다.</p>
                <a className="inline-block rounded-lg bg-emerald-300 px-5 py-3 font-bold text-slate-950" href="http://127.0.0.1:41783/" rel="noreferrer">로컬 소싱센터 열기</a>
                <p className="text-sm text-slate-400">화면이 열리지 않으면 이 PC에서 <strong>Start-Costco.cmd</strong>를 실행하세요.</p>
                <a className="block border-t border-slate-800 pt-4 text-sm text-slate-300 underline" href="/dashboard">서버 기록과 연동 설정 관리용 로그인</a>
            </section>}
            {msg&&<p role="status" className="text-amber-200">{msg}</p>}
            {data&&c&&manual===data.manual?<><section className="space-y-3 rounded-2xl border border-slate-800 bg-[#111a28] p-5 text-sm">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                    <strong className={c.enabled?'text-emerald-300':'text-amber-200'}>{!c.enabled?'정기 수집 꺼짐':c.busy?'실행 중':data.scan?'수집 중':c.interval+'시간마다 확인'}</strong>
                    <span>최근 기록 {time(manual?data.manualLast:data.last)}</span>
                    {!manual&&c.enabled&&<span>{data.scan?'남은 분류 '+data.scan.left+'개':c.next?'다음 확인 '+time(c.next):'다음 5분 주기에 시작'}</span>}
                    {data.scan&&<span>{data.scan.done}페이지 · {data.scan.count.toLocaleString()}개 확인 · 오류 {data.scan.errors}건</span>}
                    {!!data.pages&&<span>지난 확인 {data.pages}페이지 · 오류 {data.errors}건 · 미발견 {data.missing}개</span>}
                </div>
                {!manual&&!c.enabled&&<div className="space-y-3 border-t border-slate-800 pt-4">
                    {running?<button className={button} onClick={()=>{stop.current=true;setMsg('현재 묶음을 저장한 뒤 일시정지합니다.')}}>일시정지</button>:
                    <button type="button" className="rounded-lg bg-emerald-300 px-5 py-3 font-bold text-slate-950 disabled:opacity-40"
                        disabled={busy||c.busy||feedBlocked} onClick={()=>void runOnce()}>
                        {c.busy?'처리 중':c.onePhase==='pricing'?'네이버 비교 이어서 진행':c.onePhase||data.scan?'이어서 수집':c.mode==='feed'?'전체 상품 피드 수집':'코스트코 전체 상품 수집'}
                    </button>}
                    <p className="text-sm leading-6 text-slate-300">{c.mode==='feed'?'저장한 피드를 한 번 읽습니다.':'버튼을 누르면 온라인몰의 공개 카테고리별로 첫 페이지부터 마지막 페이지까지 확인합니다.'} 완료될 때까지 이 화면을 열어 두세요. 창을 닫으면 현재 묶음까지만 저장하고 멈춥니다.</p>
                    {feedBlocked?<p className="text-amber-200">피드 주소와 이용 권한을 저장하거나 자료 출처를 온라인몰로 변경하세요.</p>:
                        <p className="text-xs leading-5 text-slate-400">{c.mode==='feed'?'JSON 피드':c.mode==='web'?'HTML':'Playwright'} · 1회 실행 · 텔레그램 발송 없음{c.mode!=='feed'&&<> · 버튼으로 시작해도 자동 조회에 해당합니다. <a className="underline" href="https://www.costco.co.kr/termsAndConditions" target="_blank" rel="noreferrer">코스트코 이용약관</a>과 허용 범위를 확인하세요.</>}</p>}
                </div>}
                {!manual&&c.message&&msg!==c.message&&<p className="text-amber-300">{c.message}</p>}
                {data.held&&<p className="text-amber-300">자료가 오래됐거나 수집 범위를 확인하지 못해 추천을 보류했습니다. 지난 기록을 표시합니다.</p>}
                <div className="flex flex-wrap gap-4 border-t border-slate-800 pt-3 text-slate-300">
                    <span>{manual?'직접 확인한 값만 저장 · 사이트 접속 및 알림 없음':c.hasKey?'네이버 검색 키 연결됨':'네이버 검색 키 연결 시 판매가 비교 가능'}</span>
                    <a href="/admin/commerce-autopilot" className="text-emerald-300 underline underline-offset-4">{data.policy?'목표 마진 '+data.policy.target_margin_rate+'% · 비용 보기':'네이버 수수료·원가·목표 마진 설정'}</a>
                </div>
                {manual?<ManualEntry key={editing?.code||'new'} item={editing} disabled={busy} save={saveRows} cancel={()=>setEditing(undefined)}/>:<>
                <details key={c.revision} open={feedBlocked}>
                    <summary className="cursor-pointer py-2 font-semibold"><Settings2 className="mr-2 inline" size={16}/>자료 연결 및 정기 확인</summary>
                    <form className="mt-3" autoComplete="off" onSubmit={e=>{
                        e.preventDefault()
                        const v=new FormData(e.currentTarget)
                        void send('save',{mode,interval:Number(v.get('interval')),enabled:v.has('enabled'),approved:v.has('approved'),
                            feed:v.get('feed'),id:v.get('id'),secret:v.get('secret'),clear:v.has('clear')})
                    }}>
                        <fieldset disabled={busy||c.busy} className="space-y-4">
                            <div className="grid gap-4 sm:grid-cols-2">
                                <label>자료 출처<select className={field} value={mode} onChange={e=>setMode(e.target.value)}>
                                    <option value="feed">이용 허가된 전체 상품 JSON 피드</option><option value="web">온라인몰 목록 · HTML</option>
                                    <option value="playwright">온라인몰 동적 목록 · Playwright</option>
                                </select></label>
                                <label>전체 확인 주기<select name="interval" className={field} defaultValue={c.interval}>{[6,12,24].map(n=><option value={n} key={n}>{n}시간</option>)}</select></label>
                            </div>
                            {mode==='feed'?<div><label>전체 상품 피드 주소<input className={field} name="feed" type="url" placeholder={c.hasFeed?'저장됨 · 변경 시에만 입력':'https://…'}/></label>
                                <p className="mt-1 text-xs text-slate-400">최근 24시간 내 전체 목록 · HTTPS JSON · 최대 4MB · <a className="underline" href="/costco-feed-example.json" download>예시 파일</a></p></div>
                                :<p className="text-amber-200">{mode==='playwright'&&'Playwright로 동적 상품 목록을 읽고 이미지·미디어·폰트를 차단합니다. '}코스트코의 상업적 상품 목록 이용 및 자동 수집에 대한 서면 승인 범위에서 사용하세요. <a className="underline" href="https://www.costco.co.kr/termsAndConditions" target="_blank" rel="noreferrer">이용약관 제17조</a></p>}
                            <div className="grid gap-4 sm:grid-cols-2">
                                <label>네이버 검색 Client ID<input className={field} name="id" placeholder={c.hasKey?'저장됨':'검색 API용'}/></label>
                                <label>네이버 검색 Client Secret<input className={field} name="secret" autoComplete="new-password" type="password" placeholder={c.hasKey?'변경 시 두 값 모두 입력':'서버에서 암호화하여 저장'}/></label>
                            </div>
                            <div className="text-xs text-slate-400"><a className="underline" href="https://developers.naver.com/docs/serviceapi/search/shopping/shopping.md" target="_blank" rel="noreferrer">네이버 쇼핑 검색 API 안내</a> · 키가 없으면 매입가 변동과 목표 판매가만 확인합니다.</div>
                            {c.hasKey&&<label className="block"><input type="checkbox" name="clear"/> 검색 키 연결 해제</label>}
                            <label className="block pr-14 sm:pr-0" key={mode}><input type="checkbox" name="approved" defaultChecked={mode===c.mode&&c.approved}/> 선택한 자료의 상업적 이용과 선택한 방식의 자동 수집 권한을 확인했습니다.</label>
                            <label className="block"><input type="checkbox" name="enabled" defaultChecked={c.enabled}/> 정기 확인 켜기</label>
                            <button className="rounded-lg bg-emerald-300 px-5 py-2 font-bold text-slate-950">연결 설정 저장</button>
                        </fieldset>
                    </form>
                </details>
                <details key={'telegram'+c.revision} className="border-t border-slate-800 pt-3">
                    <summary className="cursor-pointer py-2 font-semibold">텔레그램 알림 설정
                        <span className="ml-3 text-xs font-normal text-slate-300">{!c.hasTelegram?'미연결':!c.alerts.enabled?'알림 꺼짐':!c.enabled?'수집 중지로 대기':'알림 켜짐'}</span>
                    </summary>
                    <form className="mt-3" autoComplete="off" onSubmit={e=>{
                        e.preventDefault()
                        const v=new FormData(e.currentTarget)
                        void send('telegram',{bot:v.get('bot'),chat:v.get('chat'),clearTelegram:v.has('clearTelegram'),
                            alertsEnabled:v.has('alertsEnabled'),changes:v.has('changes'),profit:v.has('profit'),onlyProfit:v.has('onlyProfit')})
                    }}>
                        <fieldset disabled={busy||c.busy} className="space-y-4">
                            <p className="text-xs leading-6 text-slate-400">BotFather에서 만든 봇과 대화를 시작한 후 수신할 채팅 ID를 입력하세요. 두 값은 암호화해 저장하며 설정 저장 시 메시지를 보내지 않습니다.</p>
                            <div className="grid gap-4 sm:grid-cols-2">
                                <label>봇 토큰<input className={field} type="password" name="bot" maxLength={120} autoComplete="new-password" placeholder={c.hasTelegram?'저장됨 · 변경 시 두 값 모두 입력':'BotFather에서 받은 토큰'}/></label>
                                <label>채팅 ID<input className={field} type="text" name="chat" maxLength={20} placeholder={c.hasTelegram?'저장됨':'개인 또는 그룹의 숫자 ID'}/></label>
                            </div>
                            <div className="space-y-3">
                                <label className="block"><input type="checkbox" name="changes" defaultChecked={c.alerts.changes}/> 가격 하락 · 재입고 · 신규 70원/700원 끝자리</label>
                                <label className="block"><input type="checkbox" name="profit" defaultChecked={c.alerts.profit}/> 목표 마진을 새로 충족한 상품</label>
                                <label className="block"><input type="checkbox" name="onlyProfit" defaultChecked={c.alerts.onlyProfit}/> 모든 알림을 목표 마진 충족 상품으로 제한</label>
                            </div>
                            <p className="text-xs leading-6 text-slate-400">수익 조건에는 네이버 검색 연결과 확정한 마진 정책이 필요합니다. 한 번에 최대 8개 상품을 요약하며 나머지는 소싱센터에서 확인할 수 있습니다.</p>
                            {c.hasTelegram&&<label className="block"><input type="checkbox" name="clearTelegram"/> 봇과 채팅 연결 삭제</label>}
                            <label className="block"><input type="checkbox" name="alertsEnabled" defaultChecked={c.alerts.enabled}/> 정기 수집 중 텔레그램 알림 켜기</label>
                            <button className="rounded-lg bg-emerald-300 px-5 py-2 font-bold text-slate-950">알림 설정 저장</button>
                            {c.alerts.sent>0&&<p>최근 전송 {time(c.alerts.sent)}</p>}
                        </fieldset>
                    </form>
                </details>
                {c.alerts.message&&<p className="text-amber-300">{c.alerts.message}</p>}
                </>}
            </section>
            <nav className="grid grid-cols-2 gap-2 sm:grid-cols-5">{filters.map(([key,label])=><button key={key} aria-pressed={filter===key}
                onClick={()=>{setFilter(key);setPage(1)}} className={'rounded-xl border p-4 text-left last:col-span-2 sm:last:col-span-1 '+(filter===key?'border-emerald-400 bg-emerald-400/10':'border-slate-800 bg-slate-900')}>
                <span className="text-xs text-slate-300">{label}</span><b className="mt-1 block text-2xl tabular-nums">{data.counts[key].toLocaleString()}</b></button>)}</nav>
            <form key={q+manual} className="flex max-w-md gap-2" onSubmit={e=>{e.preventDefault();setQ(String(new FormData(e.currentTarget).get('q')||''));setPage(1)}}>
                <input name="q" defaultValue={q} className={field} placeholder="상품명 또는 상품번호" maxLength={100}/><button className={button} aria-label="검색"><Search size={18}/></button>
            </form>
            <section className="overflow-hidden rounded-xl border border-slate-800">
                {data.rows.map(i=><details className="border-b border-slate-800 p-4 last:border-0" key={i.code}>
                    <summary className="grid cursor-pointer list-none grid-cols-2 items-center gap-3 text-sm sm:grid-cols-[minmax(190px,2fr)_1fr_1fr_1fr_1fr_auto]">
                        <div className="col-span-2 sm:col-span-1"><div className="text-xs text-slate-400">{['#'+i.code,...i.signals,...(i.ending&&!i.signals.includes('신규 끝자리')?['끝자리 후보']:[])].join(' · ')}</div><strong>{i.name}</strong></div>
                        <div><p className="text-xs text-slate-400">매입가</p>{won(i.price)}</div><div><p className="text-xs text-slate-400">목표 판매가</p>{won(i.target)}</div>
                        <div><p className="text-xs text-slate-400">{manual?'입력 비교가':'네이버 비교가'}</p>{won(i.market)}</div>
                        <div className={i.qualified?'font-bold text-emerald-300':''}>{i.status}<br/>{i.profit!==null&&won(i.profit)+' · '+i.margin+'%'}</div><ChevronDown size={16}/>
                    </summary>
                    <div className="mt-4 space-y-2 text-sm text-slate-300">
                        {manual&&<button disabled={busy} type="button" className={button} onClick={()=>{setEditing(i);setMsg('');window.scrollTo({top:0,behavior:'smooth'})}}>가격·재고 다시 입력</button>}
                        <p>직전 매입가 {won(i.previous)} · 관측 최저 {won(i.low)} · 최근 확인 {time(i.at)}</p>
                        {i.match&&<p>가격 근거 · {i.match.title} · {i.match.mall} · {time(i.match.at)}</p>}
                        <a className="mr-4 text-emerald-300" href={i.url} target="_blank" rel="noreferrer">코스트코 상품 <ArrowUpRight size={14} className="inline"/></a>
                        <a className="text-emerald-300" href={'https://search.shopping.naver.com/search/all?query='+encodeURIComponent(i.name)} target="_blank" rel="noreferrer">네이버 검색 ↗</a>
                        <div className="max-h-48 overflow-auto">{i.history.slice().reverse().map(([at,p,s])=><p key={at}>{time(at)} · {won(p)} · {s==='inStock'?'구매 가능':s==='outOfStock'?'품절':'재고 확인 필요'}</p>)}</div>
                    </div></details>)}
                {!data.rows.length&&<p className="p-10 text-center text-sm text-slate-400">{manual?(data.manualLast?'조건에 맞는 상품이 없습니다.':'직접 입력하거나 엑셀에서 붙여넣은 상품이 여기에 표시됩니다.'):data.last?'조건에 맞는 상품이 없습니다.':'전체 수집이 끝나면 여기에 상품과 가격이 표시됩니다.'}</p>}
            </section>
            {data.total>40&&<div className="flex items-center justify-center gap-4"><button className={button} disabled={data.page<=1} onClick={()=>setPage(data.page-1)}>이전</button>{data.page} / {Math.ceil(data.total/40)}<button className={button} disabled={data.page*40>=data.total} onClick={()=>setPage(data.page+1)}>다음</button></div>}
            <p className="pb-12 text-xs leading-6 text-slate-400">{manual?'직접 입력한 매입가와 비교가로 수익을 추정합니다. 비교가는 24시간, 매입가는 36시간 이내의 값만 계산에 사용합니다.':'수익 후보는 네이버 검색 상위 결과 중 규격을 포함한 이름이 일치하는 상품의 최저 표시가로 추정합니다.'} 옵션·배송 조건은 판매 전에 확인하세요. 예상 이익은 1개 판매 기준으로 배송 수입을 더하고 매입비·수수료·배송비·포장비·기타 설정 비용을 뺀 값입니다. 세금 정산과 반품 비용은 별도입니다. 가격 끝자리는 할인 보장이 아닙니다. 이 화면에서는 등록이나 판매 상태 변경을 실행하지 않습니다.</p>
            </>:token&&!msg&&<p>소싱 기록 확인 중…</p>}
        </div>
    </main>
}
