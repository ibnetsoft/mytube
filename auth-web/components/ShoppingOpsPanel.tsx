'use client'
import {useEffect,useRef,useState} from 'react'
import {CalendarClock,CheckCircle2,Film,PackageSearch,Settings2,Wallet,RefreshCw,Plus,Store,ChartColumn,Copy,ExternalLink} from 'lucide-react'
import {availableForProfile,profileItems,validSource,type ShopProfile,type Performance,blocked,day,defaults,noticeFor,formats,looks,rank,times,current,type Board,type Job,type Offer} from '@/lib/shoppingOps'
import {nextPlan,pickId,planningReport,strategyFor,winners} from '@/lib/shoppingPlanner'
import {ShoppingAnalytics} from './ShoppingAnalytics'
import {PartnerSettings,PartnerFinder,PartnerReport,PartnerLink} from './ShoppingCoupang'
import styles from './ShoppingOpsPanel.module.css'

const tabs=[['제작 편성',CalendarClock],['상품 발굴',PackageSearch],['제작 · 검수',Film],['예약 · 게시',CheckCircle2],['프로필 페이지',Store],['정산',Wallet],['운영 설정',Settings2],['성과 분석',ChartColumn]] as const
const labels:Record<string,string>={queued:'제작 대기',hold:'보류',running:'제작 중',waiting_input:'입력 필요',failed:'제작 오류',review:'검수 대기',publishing:'게시 대기',sent:'업로드 확인',publish_cancelled:'전송 취소',publish_failed:'게시 확인 필요',cancelled:'제작 취소'}
const vis:Record<string,string>={private:'비공개',unlisted:'일부 공개',public:'즉시 공개',schedule:'예약 공개'}
const won=(n:number)=>n.toLocaleString('ko-KR')+'원'
const local=(at:string)=>new Date(Date.parse(at)+32400000).toISOString().slice(0,16)
const stamp=(at:string)=>local(at).replace('T',' ')
const sample={id:'',name:'',category:'',model:'',url:'',link:'',rights:'',expires:'',facts:'',stock:'unknown',commission:0,demand:50}
const fields={id:'상품번호',name:'상품명',category:'상품군',model:'브랜드 · 모델 · 옵션',url:'원본 상품 URL',link:'제휴 구매 URL',rights:'사용 허가 증빙 번호 / 위치',expires:'사용 만료일',commission:'건당 예상 수수료 (원)',demand:'수요 지수 (0~100)'}
const headersCsv=['id','name','category','model','url','link','rights','expires','commission','demand','stock','facts']
function parse(text:string){
    const data=text.replace(/^\uFEFF/,'').trim()
    if(data.startsWith('['))return JSON.parse(data)
    const rows:string[][]=[];let row:string[]=[],s='',quote=false
    for(let i=0;i<=data.length;i++){
        const c=data[i]??'\n'
        if(c==='"'){if(quote&&data[i+1]==='"'){s+='"';i++}else quote=!quote}
        else if(!quote&&(c===','||c==='\n')){row.push(s.trim());s='';if(c==='\n'){rows.push(row);row=[]}}
        else s+=c
    }
    if(quote||rows.length<2)throw Error('열 이름과 데이터 행을 확인하세요.')
    return rows.slice(1).map(r=>Object.fromEntries(rows[0].map((k,i)=>[k,['commission','demand','amount'].includes(k)?Number(r[i]):r[i]||''])))
}
function download(name:string,text:string){
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));a.download=name;a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
type Account={id:string;name:string;enabled:boolean}
type Send=(action:string,body?:any,done?:(b:Board)=>void)=>Promise<void>
export default function ShoppingOpsPanel({headers,connect}:{headers:Record<string,string>;connect:()=>void}){
    const [tab,setTab]=useState(0),[board,set]=useState<Board>(),[draft,edit]=useState<Board>(),[accounts,setAccounts]=useState<Account[]|null>([])
    const [date,setDate]=useState(()=>day(Date.now()+86400000)),[naver,setNaver]=useState(false),[busy,wait]=useState(false),[msg,note]=useState('')
    const [product,change]=useState<any>(sample),[selected,select]=useState<string[]>([]),[approved,approve]=useState<string[]>([])
    const version=useRef(0),working=useRef(false),request=useRef(headers);request.current=headers
    const send:Send=async(action,body={},done)=>{
        if(working.current)return
        working.current=true;wait(true);note('')
        try{
            const r=await fetch('/api/std/shopping-ops',{headers:{...request.current,'Content-Type':'application/json'},cache:'no-store',
                ...(action?{method:'POST',body:JSON.stringify({...body,version:version.current,action})}:{})})
            const data=await r.json()
            if(!r.ok)throw Error(data.error)
            version.current=data.version;set(data.board)
            if(!action||action==='config')edit(data.board)
            if(action==='naver')setNaver(data.naver)
            if(!action){setAccounts(data.accounts);setNaver(data.naver)}
            if(action)note(action==='cpVideoIds'?data.board.cp?.message:action==='discover'?data.board.notice:action==='publish'?'영상별 접수 결과와 게시 대기열을 확인하세요.':action==='reserve'?'선택한 제작을 접수했습니다.':'처리했습니다.')
            done?.(data.board)
        }catch(e:any){note(e.message||'요청 실패. 새로고침해 주세요.')}
        finally{working.current=false;wait(false)}
    }
    useEffect(()=>{void send('')},[])
    function go(i:number){setTab(i);note('');select([]);approve([])}
    const b=board,d=draft!
    if(!b||!d)return <section className={styles.ops}><h1>쇼핑쇼츠</h1><p role="status">{msg||'운영 정보를 불러오는 중입니다.'}</p>{msg&&<button onClick={()=>send('')}>다시 연결</button>}</section>
    const active=b.channels.filter(c=>c.active)
    const strategy=strategyFor(b),picks=nextPlan(b,date,Date.now(),strategy)
    const selectedJobs=picks.filter(x=>selected.includes(pickId(x)))
    const best=winners(b,picks,picks.length),report=planningReport(b)
    const standout=b.products.filter(p=>strategy.products.get(p.id)?.winner).sort((a,b)=>strategy.products.get(b.id)!.bonus-strategy.products.get(a.id)!.bonus)
    const jobs=b.jobs.slice().reverse(),review=jobs.filter(j=>j.state==='review'),count=active.reduce((s,c)=>s+times(c.slots).length,0)
    const dailyCost=jobs.filter(j=>j.state!=='cancelled'&&day(j.created)===day()).reduce((s,j)=>s+j.cost,0)
    const toggle=(a:string[],s:string)=>a.includes(s)?a.filter(k=>k!==s):[...a,s]
    const update=(i:number,patch:any)=>edit({...d,channels:d.channels.map((c,n)=>i===n?{...c,...patch}:c)})
    async function load(file:File,mode:string){
        try{
            if(file.size>256000)throw Error('256KB 이하 파일을 선택하세요.')
            const text=await file.text()
            if(mode==='config'){
                const json=JSON.parse(text)
                if(!Array.isArray(json.channels))throw Error('channels 배열이 필요합니다.')
                const next=json.channels.map((c:any,i:number)=>c.air_fragment?{...defaults()[i%3],id:c.id,name:c.name,category:c.category,keywords:c.keywords.join(','),tone:c.tone,angle:c.angle,account:'',slots:c.slots_kst.join(','),active:c.daily_limit>0,format:c.air_fragment.web_brief.shopping_production.format,seconds:c.air_fragment.shorts_production.target_seconds}:c)
                edit({...d,channels:next,unit:json.assumptions?.unit??json.unit??d.unit});note('설정 초안을 불러왔습니다. 계정과 시각 확인 후 저장하세요.')
            }else await send(mode,{items:parse(text)})
        }catch(e:any){note(e.message)}
    }
    const file=(mode:string)=><label className={styles.file}>{mode==='config'?'채널 JSON 열기':'CSV · JSON 등록'}<input type="file" accept={mode==='config'?'.json':'.json,.csv'} onChange={e=>{const f=e.target.files?.[0];if(f)void load(f,mode);e.target.value=''}}/></label>
    return <section className={styles.ops} aria-label="쇼핑쇼츠 통합 관리">
        <div className={styles.row}><div><small>COMMERCE / SHORTS</small><h1>쇼핑쇼츠</h1></div>
            <div className={styles.actions}><button onClick={connect}>YouTube 연결</button><button disabled={busy} onClick={()=>send('')}><RefreshCw size={14}/>새로고침</button>
            <button disabled={busy} onClick={()=>send('pause',{paused:!b.paused})}>{b.paused?'운영 재개':'신규 처리 중지'}</button></div></div>
        {b.paused&&<p role="alert">새 제작과 전송을 중지했습니다. 이미 시작된 작업과 YouTube에 접수된 예약은 따로 관리하세요.</p>}
        <div className={styles.stats}>{[['활성 채널',active.length+'개'],['하루 편성',count+'편'],['검수 대기',review.length+'편'],['오늘 예상 제작비',won(dailyCost)]].map(([k,v])=><div key={k}><span>{k}</span><strong>{v}</strong></div>)}</div>
        <nav>{tabs.map(([title,Icon],i)=><button key={title} aria-current={tab===i?'page':undefined} onClick={()=>go(i)}><Icon size={16}/>{title}</button>)}</nav>
        {(busy||msg)&&<p role="status" className={styles.message}>{busy?'처리 중입니다…':msg}</p>}
        <fieldset disabled={busy}>
        {tab===0&&<>
            <div className={styles.row}><h2>제작할 상품 선택</h2><div className={styles.actions}><label>편성일 · 한국 시간<input aria-label="편성일" type="date" min={day()} max={day(Date.now()+604800000)} value={date} onChange={e=>{if(e.target.value){setDate(e.target.value);select([])}}}/></label><button onClick={()=>go(1)}>상품 관리 →</button></div></div>
            <article>
                <div className={styles.row}><h3>성과 우선 편성 · {best.length}편</h3><div className={styles.actions}>
                    <button onClick={()=>go(7)}>성과 분석 열기</button>
                    <button disabled={!best.length} onClick={()=>select(best.map(pickId))}>예산 내 우수 상품 선택</button>
                </div></div>
                <p>{report?'쿠팡 '+report.start+' ~ '+report.end+' · 전용 ID가 있는 상품 '+strategy.products.size+'개 비교':'최근 30일 실적이 없어 상품 적합도로 편성합니다. 쿠팡 실적 자동 갱신을 켜거나 어제까지 30일을 조회하세요.'}</p>
                <p>전용 링크 클릭 20회·주문 2건 이상인 상품의 전환율과 클릭당 수수료를 채널 평균과 비교합니다. 취소와 음수 수수료도 반영합니다. 같은 모델은 30일간 다시 배정하지 않습니다.</p>
                {standout.length>0&&<details><summary>우수 상품 {standout.length}개 · 배정 결과</summary>
                    {standout.map(p=>{
                        const pick=picks.find(x=>x.product.id===p.id),selected=best.some(x=>x.product.id===p.id)
                        const why=pick?stamp(pick.at)+' KST'+(selected?'':' · 예산 또는 작업 한도 초과'):
                            blocked(p,Date.parse(date+'T00:00:00+09:00'))||
                            (b.jobs.some(j=>j.state!=='cancelled'&&j.product.cp?.productId===p.cp?.productId&&Date.parse(j.at)>Date.now()-30*86400000)?'30일 중복 방지':'채널 활성 상태·중복 모델·빈 시간 확인')
                        return <div key={p.id} className={styles.metricRow}><strong>{b.channels.find(c=>c.id===p.cp?.channel)?.name} · {p.name}</strong>
                            <p>{why}</p><Evidence data={strategy.products.get(p.id)!} preferred={pick?.preferred}/></div>
                    })}
                </details>}
                <RecurringSettings {...{b,send}}/>
            </article>
            {!active.length&&<button onClick={()=>go(6)}>운영 설정에서 채널 활성화</button>}
            <div className={styles.cards}>{active.map(c=><article key={c.id}><small>{c.id}　{c.category}</small><h3>{c.name}</h3><p>{c.seconds}초 · {(formats as any)[c.format]} · {(looks as any)[c.look]}</p>
            <p>{c.angle} · {c.tone}</p>
            {times(c.slots).map(t=>{
                const x=picks.find(x=>x.channel.id===c.id&&local(x.at).slice(11)===t),j=jobs.find(j=>j.channel.id===c.id&&local(j.at)===date+'T'+t&&j.state!=='cancelled')
                if(!x)return <div className={styles.slot} key={t}>{t}　{j?j.product.name+' · '+labels[j.state]:'배정할 상품 없음'}</div>
                const id=[c.id,x.product.id,x.at].join('|')
                return <div key={id} className={styles.slot}><label><input type="checkbox" checked={selected.includes(id)} onChange={()=>select(toggle(selected,id))}/>{t} · {x.product.name} <strong>{x.score}점</strong></label>
                {x.performance&&<Evidence data={x.performance} preferred={x.preferred}/>}
                <a href={x.product.url} target="_blank" rel="noreferrer">{x.product.model} ↗</a><p>{x.product.facts}</p><p>{x.product.rights} · {x.product.expires}까지</p></div>
            })}</article>)}</div>
            {!picks.length&&<p>후보 {b.products.length}개 중 추가로 편성할 상품이 없습니다. 상품 발굴에서 재고와 증빙, 채널 검색어를 확인하세요.</p>}
            <article><h3>최종 제작 설정</h3><p>한국 · 현대 · 한국어 / 세로 9:16 / 원본 상품 사진과 세부 확대 / 장면별 세부 설명 / 패럴럭스·레이어 분리·AI 동작 영상 없음 / 자동 내레이션과 자막 / 음악·유료 음성 검수 없음 / MP4 저장 전용</p>
            <p>첫 화면 제휴 고지 · 마지막에 프로필 상품번호 안내. 각 상품 원본과 사용 허가를 확인한 뒤 시작하세요. 업로드는 최종 검수 후 별도 승인합니다.</p>
            <div className={styles.row}><button onClick={()=>select(picks.map(x=>[x.channel.id,x.product.id,x.at].join('|')))}>추천 전체 선택</button>
            <button className={styles.primary} disabled={b.paused||!selectedJobs.length} onClick={()=>send('reserve',{confirmed:true,date,ids:selected},()=>{go(2)})}>{selectedJobs.length}편 설정 확인 · 제작 시작 ({won(selectedJobs.length*b.unit)})</button></div></article>
            <details><summary>최근 처리 기록</summary>{b.log.map((v,i)=><p key={i}>{stamp(v.slice(0,24))} {v.slice(25)}</p>)}</details>
        </>}
        {tab===1&&<>
            <PartnerFinder b={b} send={send} setup={()=>go(6)}/>
            <div className={styles.row}><h2>상품 후보 {b.products.length}개</h2><div className={styles.actions}><button onClick={()=>download('products.csv','\ufeff'+headersCsv.join(',')+'\r\n')}>CSV 양식</button>{file('products')}<button className={styles.primary} disabled={b.paused} onClick={()=>send('discover')}>판매자 · 네이버 발굴</button></div></div>
            <p>{b.notice||'운영 설정에서 판매자 피드를 연결하거나 직접 등록하세요.'} · 네이버 검색 {naver?'연결됨':'키 미설정'}</p>
            <form id="shopping-ops-product" onSubmit={e=>{e.preventDefault();void send('products',{items:[product]},()=>change(sample))}}>
            <div className={styles.grid}>{Object.entries(fields).map(([k,title])=><label key={k}>{title}<input readOnly={!!product.cp&&['id','url','link'].includes(k)} required={['id','name','category','url'].includes(k)} value={product[k]} type={k==='expires'?'date':['commission','demand'].includes(k)?'number':['url','link'].includes(k)?'url':'text'} onChange={e=>change({...product,[k]:e.target.type==='number'?+e.target.value:e.target.value})}/></label>)}
            <label>재고<select value={product.stock} onChange={e=>change({...product,stock:e.target.value})}><option value="unknown">미확인</option><option value="in_stock">판매 중</option><option value="out_of_stock">품절</option></select></label></div>
            <label>확인된 사양 및 근거<textarea value={product.facts} onChange={e=>change({...product,facts:e.target.value})}/></label>
            <p>같은 번호로 저장하면 재고 확인 시각과 상품 정보가 갱신됩니다. 사용권에는 상업적 편집·게시가 허용된 자료의 증빙만 입력하세요.</p>
            <div className={styles.actions}><button type="button" onClick={()=>change(sample)}>입력 초기화</button><button className={styles.primary}>재고 확인 · 상품 저장</button></div></form>
            {b.products.slice().sort((x,y)=>y.checked-x.checked).map(p=><article key={p.id}><div className={styles.row}><div><small>{p.id} · {p.cp?'쿠팡 파트너스':p.source} · {p.category}</small><h3><a href={p.url} target="_blank" rel="noreferrer">{p.name} ↗</a></h3><p>{!validSource(b,p)?'연결 재확인':blocked(p)||'최고 적합도 '+Math.max(0,...active.map(c=>rank(c,p,b.products,[])))+'점'} · {p.model}</p><PartnerLink p={p} b={b}/></div>
            <div className={styles.actions}><button onClick={e=>{change(p);e.currentTarget.closest('fieldset')?.querySelector('#shopping-ops-product')?.scrollIntoView()}}>수정</button><button onClick={()=>{if(confirm('후보에서 삭제할까요?'))void send('remove',{id:p.id})}}>삭제</button></div></div></article>)}
        </>}
        {(tab===2||tab===3)&&<>
        <div className={styles.row}><h2>{tab===2?'제작 및 최종본 확인':'YouTube 전송 내역'}</h2><button onClick={()=>send('tick')}>진행 상태 동기화</button></div>
        <p>서버가 5분 간격으로 대기열을 확인합니다. 예약은 공개 약 1시간 전부터 전송하며 30분 미만으로 남으면 신규 전송을 멈춥니다. 전송 후 예약 변경은 YouTube Studio에서 확인하세요.</p>
        <p>쿠팡 파트너스 상품은 공개 또는 예약 공개가 확인되면 해당 채널의 프로필 페이지에 자동 등록됩니다. 비공개·일부 공개 영상은 제외됩니다.</p>
        {tab===2&&<div className={styles.row}><p>미리보기는 10분 동안 유효합니다. 광고 표시, 권리, 구매 링크, 영상과 채널을 확인한 건만 선택하세요.</p>
        <button disabled={!approved.length||b.paused} className={styles.primary} onClick={()=>{
            if(confirm('선택한 '+approved.length+'건을 표시된 채널, 문구, 공개 범위와 시각으로 YouTube에 실제 전송할까요?'))void send('publish',{confirmed:true,items:approved.map(preview=>({preview,id:review.find(j=>j.preview?.preview_id===preview)?.id}))},next=>{approve([]);if(!next.jobs.some(j=>j.state==='review'&&approved.includes(j.preview?.preview_id)))setTab(3)})
        }}>선택 {approved.length}건 승인 · 실제 게시 요청</button></div>}
        {!jobs.some(j=>!!j.post===(tab===3))&&<article>아직 내역이 없습니다.</article>}
        {jobs.filter(j=>!!j.post===(tab===3)).map(j=><JobCard key={j.id+'-'+j.preview?.preview_id} {...{b,j,send,approved}} toggle={id=>approve(toggle(approved,id))} clear={()=>approve([])}/>)}
        </>}
        {tab===7&&<><div className={styles.row}><p>최근 30일 실적으로 다음 편성을 정합니다. 분석 필터는 편성에 영향을 주지 않습니다.</p><button onClick={()=>go(0)}>성과 반영 편성 보기</button></div><ShoppingAnalytics {...{b,send,headers}}/></>}
        {tab===4&&<ProfilePages b={b} send={send}/>}
        {tab===5&&<>
        <PartnerReport b={b} send={send} setup={()=>go(6)}/>
        <div className={styles.row}><h2>채널별 확정 정산</h2><div className={styles.actions}><button onClick={()=>download('settlements.csv','\ufeffref,job,amount\r\n')}>정산 양식</button>{file('receipts')}</div></div>
        <p>ref는 제휴사 정산 행 번호, job은 아래 영상 작업 ID, amount는 확정 수수료(원)입니다. 반품은 음수로 등록합니다. 같은 번호를 재등록하면 금액을 수정합니다.</p>
        {Array.from(new Set([...b.channels.map(c=>c.id),...jobs.map(j=>j.channel.id)])).map(id=>{
            const rows=jobs.filter(j=>j.channel.id===id&&j.state!=='cancelled'),receipts=b.receipts.filter(v=>rows.some(j=>j.id===v.job))
            const cost=rows.reduce((s,j)=>s+j.cost,0),actual=receipts.reduce((s,x)=>s+x.amount,0)
            return <article key={id}><div className={styles.row}><h3>{b.channels.find(c=>c.id===id)?.name||id}</h3><strong>{receipts.length?'예상 제작비 차감 후 '+won(actual-cost):'정산 대기'}</strong></div><p>제작 요청 {rows.length}편 · 예상 비용 {won(cost)} · 정산 {receipts.length}건 · 확정 수수료 {won(actual)}</p>
            {rows.map(j=><p key={j.id}>{j.product.name}　<code>{j.id}</code>　{won(receipts.filter(r=>r.job===j.id).reduce((s,v)=>s+v.amount,0))}</p>)}</article>
        })}</>}
        {tab===6&&<>
        <PartnerSettings b={b} send={send}/>
        <p>채널을 저장하면 프로필 페이지 주소가 생성됩니다. 연결된 YouTube 계정을 해제하거나 교체하면 기존 주소가 닫히고 새 주소가 발급됩니다.</p>
        <div className={styles.row}><h2>채널과 제작 기준</h2><div className={styles.actions}>{file('config')}<button onClick={()=>download('channels.json',JSON.stringify({channels:d.channels,unit:d.unit},null,2))}>JSON 저장</button>
        <button disabled={d.channels.length>=50} onClick={()=>edit({...d,channels:[...d.channels,{...defaults()[0],id:'C'+crypto.randomUUID().slice(0,8),name:'새 채널 '+(d.channels.length+1),category:'',keywords:'',angle:'구매 전 확인 사항'}]})}><Plus size={15}/>채널 추가</button></div></div>
        <details><summary>네이버 쇼핑 검색 · {naver?'연결됨':'연결하기'}</summary>
        <p>쇼핑 검색 권한이 있는 개인 앱 키를 검증한 뒤 암호화해 저장합니다. 채널별로 검색어 하나를 매일 순환해 최대 10개씩 가져옵니다.</p>
        <form onSubmit={e=>{e.preventDefault();const form=e.currentTarget;void send('naver',Object.fromEntries(new FormData(form)),()=>form.reset())}}><div className={styles.grid}>
        <label>Client ID<input required autoComplete="off" name="appId"/></label><label>Client Secret<input type="password" autoComplete="new-password" required name="secret"/></label></div>
        <div className={styles.actions}><button>연결 확인 · 키 저장</button>{naver&&<button type="button" onClick={()=>{if(confirm('개인 검색 키를 제거할까요?'))void send('naver',{remove:true})}}>개인 키 제거</button>}</div></form></details>
        <article><div className={styles.grid}><label>편당 예상 비용 (원)<input type="number" min="0" value={d.unit} onChange={e=>edit({...d,unit:+e.target.value})}/></label>
        <label>일일 예상 비용 한도 (원)<input type="number" min="0" value={d.budget} onChange={e=>edit({...d,budget:+e.target.value})}/></label>
        <label>판매자 JSON 피드 URL<input type="url" value={d.feed} placeholder="https://" onChange={e=>edit({...d,feed:e.target.value})}/></label></div>
        <label><input type="checkbox" checked={d.daily} onChange={e=>edit({...d,daily:e.target.checked})}/>매일 오전 6시 이후 자동 발굴 (한국 시간)</label>
        <p>피드는 CSV 양식과 같은 필드의 JSON 배열을 반환하는 HTTPS 주소입니다. 접근 키를 넣지 마세요. 재고는 in_stock, out_of_stock, unknown 중 하나입니다. 실물·상업적 사용 권한은 원본과 증빙을 대조해 확인하세요.</p>
        {accounts===null&&<p>계정 조회 실패 · 새로고침 후 다시 확인하세요.</p>}</article>
        {d.channels.map((c,i)=><article key={c.id}><div className={styles.row}><label><input type="checkbox" checked={c.active} onChange={e=>update(i,{active:e.target.checked})}/>{c.id}　운영</label>
        <button onClick={()=>edit({...d,channels:d.channels.filter((_,k)=>i!==k)})}>목록에서 제외</button></div>
        <div className={styles.grid}>{Object.entries({name:'채널 이름',category:'상품군',keywords:'검색어 (쉼표로 구분)',angle:'기획 방향',tone:'말투',seconds:'영상 길이 (초)',slots:'공개 시각 (한국 시간)'}).map(([k,title])=><label key={k}>{title}<input type={k==='seconds'?'number':'text'} value={(c as any)[k]} onChange={e=>update(i,{[k]:k==='seconds'?+e.target.value:e.target.value})}/></label>)}
        <label>구성<select value={c.format} onChange={e=>update(i,{format:e.target.value})}>{Object.entries(formats).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <label>화면<select value={c.look} onChange={e=>update(i,{look:e.target.value})}>{Object.entries(looks).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <label>YouTube 계정<select value={c.account} onChange={e=>update(i,{account:e.target.value})}><option value="">제작만 · 연결 안 함</option>{c.account&&!accounts?.some(a=>a.id===c.account)&&<option value={c.account}>연결 확인 필요</option>}{accounts?.map(a=><option key={a.id} value={a.id}>{a.name} {a.enabled?'':'(사용 꺼짐)'} · {a.id}</option>)}</select></label></div>
        </article>)}
        <div className={styles.sticky}><button className={styles.primary} onClick={()=>send('config',{channels:d.channels,unit:d.unit,budget:d.budget,daily:d.daily,feed:d.feed})}>운영 설정 저장</button><button onClick={connect}>계정 관리</button></div>
        </>}
        </fieldset>
    </section>
}
function JobCard({b,j,send,approved,toggle,clear}:{b:Board;j:Job;send:Send;approved:string[];toggle:(s:string)=>void;clear:()=>void}){
    const v=j.preview,p=j.product
    const [title,setTitle]=useState<string>(v?.content.title||p.name),[body,setBody]=useState<string>(v?.content.body||noticeFor(p)+'\n프로필 상품번호 '+p.id+' · '+p.name)
    const [privacy,scope]=useState<string>(v?.privacy||'private'),[at,time]=useState(local(j.at))
    const issue=current(b,j),same=v&&v.content.title===title&&v.content.body===body&&v.privacy===privacy&&at===local(j.at)
    const control=(cmd:string)=>send('control',{cmd,id:j.id},clear)
    return <article><div className={styles.row}><div><small>{j.channel.name}　{stamp(j.at)} KST</small><h3>{p.name} · {p.id}</h3></div>
    <strong>{labels[j.state]} {j.publication==='verified_public'?'· 공개 확인':j.publication?.startsWith('verified_')?'· 공개 제외':j.state==='sent'&&v?.privacy==='schedule'?'· 예약 접수 확인':''}</strong></div>
    {j.performance&&<Evidence data={j.performance} preferred={j.preferred}/>}
    {j.automatic&&<small>승인된 반복 제작 · 최초 편성 {stamp(j.plannedAt||j.at)} KST</small>}
    <p>{j.detail}</p>{!!j.post&&<p>{v?.account.name} · {vis[v?.privacy]} · {v?.content.title}</p>}
    <div className={styles.actions}>
    {j.project&&<a href={'/std?tab=render&projectId='+encodeURIComponent(j.project)}>제작 프로젝트 ↗</a>}
    {j.remote&&<a href={j.remote} target="_blank" rel="noreferrer">YouTube ↗</a>}
    {['failed','waiting_input','hold','publish_failed','publish_cancelled'].includes(j.state)&&<button onClick={()=>control('retry')}>{j.post?'다시 검수':'재시도'}</button>}
    {['queued','running','review','hold','failed','waiting_input','publishing'].includes(j.state)&&<button onClick={()=>{if(confirm('선택한 작업을 취소할까요?'))void control('cancel')}}>작업 취소</button>}</div>
    {j.state==='review'&&<div className={styles.review}>
        <video controls preload="metadata" src={'/api/std/projects/'+j.project+'/assets/file?assetId='+j.asset}/>
        <div><p>{p.model} · {p.facts}</p><p>{p.rights} · {p.expires}까지　<a href={p.link} target="_blank" rel="noreferrer">구매 링크 확인 ↗</a></p>
        {j.notes?.map((n,i)=><p key={i}>{n}</p>)}{issue&&<p role="alert">{issue}</p>}
        <label>게시 제목<input maxLength={100} value={title} onChange={e=>{clear();setTitle(e.target.value)}}/></label>
        <label>설명<textarea value={body} maxLength={5000} onChange={e=>{clear();setBody(e.target.value)}}/></label>
        {j.performance?.winner&&j.plannedAt&&<button disabled={Date.parse(j.plannedAt)<Date.now()+1800000} onClick={()=>{clear();scope('schedule');time(local(j.plannedAt!))}}>편성 시각 적용 · {stamp(j.plannedAt)} KST</button>}
        <div className={styles.grid}><label>공개 범위<select value={privacy} onChange={e=>{clear();scope(e.target.value)}}>{Object.entries(vis).map(([k,t])=><option key={k} value={k}>{t}</option>)}</select></label>
        {privacy==='schedule'&&<label>예약 시각 · KST<input type="datetime-local" value={at} onChange={e=>{clear();time(e.target.value)}}/></label>}</div>
        <button disabled={!!issue} onClick={()=>send('preview',{id:j.id,title,body,privacy,at},clear)}>게시 조건 검증 · 미리보기</button>
        {same&&<div className={styles.slot}><strong>{v.account.name} · {v.account.id} · {vis[privacy]} {privacy==='schedule'?stamp(j.at):''}</strong>
        <p>아동용 {v.settings.made_for_kids?'예':'아니요'} · 합성 표시 {v.settings.synthetic_media?'예':'아니요'} · {stamp(new Date(v.expires_at).toISOString())}까지 승인 가능</p>
        <label><input type="checkbox" disabled={!!issue||v.expires_at<=Date.now()} checked={approved.includes(v.preview_id)} onChange={()=>toggle(v.preview_id)}/>영상·권리·프로필 연결·고지 확인, 게시 대상 선택</label></div>}
        </div>
    </div>}
    </article>
}

function ProfilePages({b,send}:{b:Board;send:Send}){
    const [message,report]=useState({id:'',text:''})
    async function copy(id:string,url:string){
        try{await navigator.clipboard.writeText(url);report({id,text:'주소를 복사했습니다.'})}
        catch{report({id,text:'주소를 선택해서 직접 복사하세요.'})}
    }
    return <>
        <div className={styles.row}><h2>채널별 상품 페이지</h2><button onClick={()=>send('tick')}><RefreshCw size={14}/>진행 상태 동기화</button></div>
        <article>
            <h3>채널마다 처음 한 번만 연결하세요</h3>
            <p>아래 주소를 복사해 <a target="_blank" rel="noopener noreferrer" href="https://studio.youtube.com/">YouTube Studio ↗</a>의 맞춤설정 → 프로필 → 링크에 추가하고 게시하세요. <a target="_blank" rel="noopener noreferrer" href="https://partners.coupang.com/">쿠팡 파트너스 ↗</a>에도 활동 사이트를 등록하세요.</p>
            <p>쇼핑쇼츠에서 쿠팡 상품 영상을 승인하면 공개 확인 후 상품번호와 발급된 제휴 링크가 표시됩니다. 예약 대기·비공개·일부 공개 영상은 제외됩니다. 기존 쇼츠도 채널별로 조회합니다. 삭제·비공개·일부 공개로 바뀐 영상은 다음 확인 때 제외합니다.</p>
        </article>
        {!b.profiles?.length&&<p>처리가 끝나면 새로고침해 주세요.</p>}
        {b.profiles?.map(page=>{
            const c=b.channels.find(x=>x.id===page.id)!
            const url=window.location.origin+'/shop/'+b.directory+page.token
            const items=profileItems(b,page),visible=items.filter(x=>!page.hidden.includes(x.id)).length
            const toggle=(hidden:boolean,product?:string)=>send('profileVisibility',{channel:page.id,hidden,product})
            return <article key={page.token}>
                <div className={styles.row}><div><small>{c.id} · {page.account?'YouTube 연결':'계정 지정 전'}</small><h3>{c.name}</h3></div>
                <strong>{page.disabled?'페이지 숨김':'공개 상품 '+visible+'개'}</strong></div>
                <input aria-label={c.name+' 상품 페이지 주소'} readOnly value={url} onFocus={e=>e.target.select()}/>
                <div className={styles.actions}>
                    <button className={styles.primary} onClick={()=>copy(page.id,url)}><Copy size={15}/>주소 복사</button>
                    {!page.disabled&&<a target="_blank" rel="noopener noreferrer" href={url}>페이지 열기 <ExternalLink size={14}/></a>}
                    <button onClick={()=>toggle(!page.disabled)}>{page.disabled?'페이지 다시 공개':'페이지 숨기기'}</button>
                    {message.id===page.id&&<span role="status">{message.text}</span>}
                </div>
                {page.account&&<ProfileHistory {...{b,page,send}}/>}
                {items.length===0?<p>노출 가능한 상품이 없습니다. 공개 상태와 재고, 사용 기한, 쿠팡 연결을 확인하세요.</p>:
                <details><summary>등록 상품 {items.length}개 · 숨김 {items.length-visible}개</summary>
                    {items.map(item=>{
                        const hidden=page.hidden.includes(item.id)
                        return <div key={item.id} className={styles.row}>
                            <div><small>{item.id} · {day(item.published)}</small><h3>{item.name}</h3></div>
                            <div className={styles.actions}><a target="_blank" rel="noopener noreferrer" href={'https://www.youtube.com/shorts/'+item.video}>영상 ↗</a>
                            <a target="_blank" rel="noopener noreferrer sponsored nofollow" href={item.link}>제휴 링크 ↗</a>
                            <button onClick={()=>toggle(!hidden,item.id)}>{hidden?'상품 다시 표시':'상품 숨기기'}</button></div>
                        </div>
                    })}
                </details>}
            </article>
        })}
    </>
}

function ProfileHistory({b,page,send}:{b:Board;page:ShopProfile;send:Send}){
    const h=page.history,rows=h?.videos||[]
    const products=b.products.filter(x=>availableForProfile(b,page,x))
    const [video,pick]=useState(''),[product,select]=useState(''),[confirmed,confirm]=useState(false)
    const list=rows.filter(v=>v.state==='public'),review=list.filter(v=>!v.product)
    const removed=rows.filter(v=>v.product&&v.state!=='public').length
    const choose=(value:string)=>{
        pick(value);select(list.find(v=>v.video===value)?.product||'');confirm(false)
    }
    const videoId=/^[\w-]{11}$/.test(video)?video:''
    return <div className={styles.history}>
        <div className={styles.row}>
            <h3>기존 쇼츠 연결</h3>
            <button onClick={()=>send('profileScan',{channel:page.id})}><RefreshCw size={14}/>{h?.cursor?'다음 50개 조회':'기존 쇼츠 동기화'}</button>
        </div>
        <p>{h?.scanned||0}편 조회{h?.cursor?' · 이어서 조회 중':h?.finished?' · 목록 확인 완료':''} · 외부 영상 연결 {list.length-review.length}편 · 검토 {review.length}편 · 공개 제외 {removed}편</p>
        <p>{h?.lastCheck?'최근 상태 확인 '+stamp(new Date(h.lastCheck).toISOString())+' KST':'채널에 쿠팡 상품이 있으면 자동으로 조회합니다.'} · 승인한 영상은 게시 기록을 우선합니다.</p>
        {h?.error&&<p role="alert">{h.error} 24시간 동안 확인하지 못한 상품은 다시 확인할 때까지 숨깁니다.</p>}
        {h?.limited&&<p>최근 연결 500편과 검토 후보 50편까지 보관합니다. 목록에 없는 쇼츠는 영상 ID를 입력하세요.</p>}
        <details><summary>영상 검토 및 직접 연결{review.length?' · '+review.length+'편 확인 필요':''}</summary>
            <p>상품번호·쿠팡 링크·상품명으로 하나의 상품을 확인할 수 있을 때 자동 연결합니다. 사용권과 재고 등 상품 조건을 충족해야 페이지에 표시됩니다.</p>
            <label>기존 영상 선택<select value={list.some(x=>x.video===video)?video:''} onChange={e=>choose(e.target.value)}>
                <option value="">영상 선택 또는 아래에 ID 입력</option>
                {[...review,...list.filter(x=>x.product)].map(v=><option key={v.video} value={v.video}>[{v.method}] {v.title||v.video} {v.product||''}</option>)}
            </select></label>
            <label>쇼츠 영상 ID<input maxLength={11} placeholder="11자리 YouTube ID" value={video} onChange={e=>choose(e.target.value.trim())}/></label>
            {videoId&&<a href={'https://www.youtube.com/shorts/'+videoId} target="_blank" rel="noopener noreferrer">쇼츠 확인 ↗</a>}
            <label>연결할 쿠팡 상품<select value={product} onChange={e=>{select(e.target.value);confirm(false)}}>
                <option value="">상품 선택</option>
                {products.map(p=><option value={p.id} key={p.id}>{p.id} · {p.name}</option>)}
            </select></label>
            {!products.length&&<p>상품 발굴에서 해당 채널의 쿠팡 상품, 재고, 사용권과 기한을 먼저 확인하세요.</p>}
            <label><input type="checkbox" checked={confirmed} onChange={e=>confirm(e.target.checked)}/>공개 쇼츠의 상품과 옵션, 제휴 고지, 사용권을 확인했습니다.</label>
            <button disabled={!confirmed||!videoId||!product} onClick={()=>send('profileBind',{channel:page.id,video:videoId,product,confirmed},()=>choose(''))}>상품 연결 저장</button>
        </details>
    </div>
}

const pct=(orders:number,clicks:number)=>clicks?(orders*100/clicks).toFixed(1)+'%':'—'
function Evidence({data:x,preferred}:{data:Performance;preferred?:boolean}){
    return <div className={styles.signal}>
        <strong>{x.winner?'성과 우수 · +'+x.bonus+'점':x.bonus<0?'성과 감점 · '+x.bonus+'점':x.click<20?'표본 수집 중':'일반 편성'}{preferred?' · 우수 시간대':''}</strong>
        <p>영상 {x.videos}편 · 클릭 {x.click}회 · 주문 {x.order}건 · 취소 {x.cancel}건</p>
        <p>전환 {pct(x.order,x.click)} · 수수료 {won(x.commission)} · 클릭당 {x.click?won(Math.round(x.commission/x.click)):'—'}</p>
        <small>채널 전환 {pct(x.channelOrder,x.channelClick)} · 수수료 {won(x.channelCommission)}</small>
    </div>
}
function RecurringSettings({b,send}:{b:Board;send:Send}){
    const a=b.recurring,allowed=b.channels.filter(c=>c.active&&c.account)
    return <details className={styles.recur}>
        <summary>우수 상품 반복 제작 · {a?.enabled?'사용 중':'꺼짐'}</summary>
        {a?.message&&<p role="status">{a.message}</p>}
        {a?.enabled?<><p>{a.channels.map(c=>c.name).join(', ')} · 하루 최대 {a.limit}편 · 예상 한도 {won(a.unit*a.limit)}</p>
            <button onClick={()=>send('performancePlan',{enabled:false})}>다음 회차부터 중지</button></>:
        !b.cp?.autoReport||!allowed.length?<p>운영 설정에서 YouTube 계정과 쿠팡 파트너스를 연결하고 실적 자동 갱신을 켜세요.</p>:
        <form onSubmit={e=>{
            e.preventDefault()
            const data=new FormData(e.currentTarget)
            void send('performancePlan',{enabled:true,confirmed:data.get('approved')==='on',channels:data.getAll('channels'),limit:Number(data.get('limit'))})
        }}>
            <p>매일 15시 30분 이후 한국 시간 기준으로 다음 날의 빈 시간에 우수 상품만 편성합니다. 어제까지의 실적, 상품 정보, 재고, 사용권과 잔여 예산을 확인합니다. 적합한 상품이 없으면 건너뜁니다.</p>
            {allowed.map(c=><label key={c.id}><input type="checkbox" name="channels" value={c.id}/>{c.name} · {c.slots} · {c.seconds}초 · {(formats as any)[c.format]} · {(looks as any)[c.look]} · {c.angle} · {c.tone}</label>)}
            <label>하루 자동 제작 상한 (편)<input name="limit" type="number" defaultValue={1} min={1} max={50} required/></label>
            <p>편당 예상 {won(b.unit)} · 수동 제작 포함 하루 한도 {won(b.budget)}. 현재 운영 설정과 아래 최종 제작 설정으로 대본부터 완성본까지 제작합니다. 제작 비용이 발생할 수 있습니다.</p>
            <label><input type="checkbox" name="approved" required/>선택한 채널의 반복 제작을 승인합니다. 업로드는 완성본 검수 후 개별 승인합니다.</label>
            <button disabled={b.paused} className={styles.primary}>반복 제작 승인 및 시작</button>
        </form>}
    </details>
}
