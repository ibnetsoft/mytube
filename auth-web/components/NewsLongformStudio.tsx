'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import {newsLongformSettings} from '@/lib/newsLongform'
import ForeignShortsVideo from './ForeignShortsVideo'

const input='mt-2 block w-full rounded-xl border border-white/15 bg-[#111723] px-4 py-3 text-sm text-white'
const states:Record<string,string>={queued:'제작 대기',running:'제작 중',cancelling:'취소 확인 중',cancelled:'취소됨',failed:'처리 확인 필요',completed:'완성본 저장 완료'}

export default function NewsLongformStudio({headers}:{headers:Record<string,string>}) {
    const [urls,setUrls]=useState(''),[topic,setTopic]=useState(''),[language,setLanguage]=useState('ja'),[minutes,setMinutes]=useState(20),[style,setStyle]=useState('briefing')
    const [date,setDate]=useState(()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10)),[jobs,setJobs]=useState<any[]>([])
    const [confirmed,setConfirmed]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
    const lock=useRef(false),request=useRef({id:'',settings:''})
    const refresh=useCallback(async()=>{
        try {const r=await fetch('/api/std/news-longform',{headers,cache:'no-store'}),d=await r.json();if(!r.ok)throw Error(d.error);setJobs(d.items||[])}
        catch(e){setError((e as Error).message)}
    },[headers])
    useEffect(()=>{void refresh();const t=setInterval(()=>{if(!document.hidden)void refresh()},15000);return()=>clearInterval(t)},[refresh])
    let settings:any,validation=''
    try {settings=newsLongformSettings({source_urls:urls.split('\n').map(s=>s.trim()).filter(Boolean),topic,language,target_seconds:minutes*60,as_of:date,style,visual_mode:'graphics',music:'none',publish:'save_only',output_format:{version:1,mode:'longform',aspect_ratio:'16:9'}})}
    catch(e){validation=(e as Error).message}
    const fingerprint=settings?JSON.stringify(settings):''
    async function act(body:any) {
        if(lock.current)return;lock.current=true;setBusy(true);setError('')
        try {const r=await fetch('/api/std/news-longform',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)}),d=await r.json();if(!r.ok)throw Error(d.error);request.current={id:'',settings:''};setNotice(body.action==='start'?'뉴스 롱폼 제작을 접수했습니다. 기사 확인부터 최종 MP4 저장까지 자동으로 진행합니다.':'작업 상태를 변경했습니다.');await refresh()}
        catch(e){setError((e as Error).message)}finally{lock.current=false;setBusy(false)}
    }
    return <section aria-label="뉴스 URL 롱폼 자동 제작" className="space-y-6">
        <div className="rounded-2xl border border-cyan-400/25 bg-cyan-500/5 p-6">
            <p className="text-xs text-cyan-200">AIR STUDIO · NEWS LONGFORM</p><h2 className="mt-2 text-2xl font-bold">뉴스 기사에서 가로형 해설 영상까지</h2>
            <p className="mt-3 text-sm leading-6 text-gray-300">기사 원문을 읽고 출처에 근거한 대본·내레이션·정보 그래픽·자막을 제작해 완성 영상을 저장합니다. 설정 확인 후 시작하면 단계별로 자동 진행합니다.</p>
            <fieldset disabled={busy} className="mt-6 space-y-5">
                <label className="block text-sm">뉴스 기사 URL<textarea aria-label="뉴스 기사 URL" className={input} rows={4} value={urls} onChange={e=>setUrls(e.target.value)} placeholder="로그인 없이 읽을 수 있는 뉴스 기사 주소 · 한 줄에 하나씩 최대 5개"/></label>
                <label className="block text-sm">다루고 싶은 질문 · 선택<input aria-label="뉴스 추가 설명" className={input} maxLength={200} value={topic} onChange={e=>setTopic(e.target.value)} placeholder="예: 무엇이 바뀌었고 일상에는 어떤 영향을 주나?"/></label>
                <div className="grid gap-4 sm:grid-cols-2">
                    <label className="text-sm">뉴스 기준일<input aria-label="롱폼 뉴스 기준일" type="date" className={input} value={date} onChange={e=>setDate(e.target.value)}/></label>
                    <label className="text-sm">대본·내레이션 언어<select aria-label="뉴스 롱폼 언어" className={input} value={language} onChange={e=>setLanguage(e.target.value)}><option value="ko">한국어</option><option value="ja">일본어 · 시니어 해설</option></select></label>
                    <label className="text-sm">목표 분량 · 5~60분<input aria-label="뉴스 롱폼 분량" type="number" min={5} max={60} step={1} className={input} value={minutes} onChange={e=>setMinutes(Number(e.target.value))}/></label>
                    <label className="text-sm">구성<select aria-label="뉴스 롱폼 구성" className={input} value={style} onChange={e=>setStyle(e.target.value)}><option value="briefing">핵심 해설</option><option value="timeline">진행 경과·타임라인</option><option value="compare">변경 전후·쟁점 비교</option></select></label>
                </div>
                <div aria-label="뉴스 롱폼 최종 설정" className="rounded-xl bg-black/20 p-4 text-sm leading-7 text-gray-300">
                    <p>{language==='ja'?'일본어 · 시니어 해설':'한국어'} · {minutes}분 목표 · 기준일 {date}</p>
                    <p>가로 16:9 · 1920×1080 · 24fps · 도입·본문 4장·결론</p>
                    <p>진행자 없이 내레이션 · 자체 정보 그래픽·자막 · 음악 없음</p>
                    <p>기사 {settings?.source_urls.length||0}개 · 원문의 실제 국가·사건 유지 · 출처·작성일 표시</p>
                    <p>기사 화면·사진·영상을 복제하지 않으며, 원문이 목표 분량을 뒷받침하지 못하면 이유를 표시합니다. 최종 MP4를 저장하며 게시·YouTube 업로드는 별도입니다.</p>
                </div>
                <label className="flex gap-3 text-sm"><input aria-label="뉴스 롱폼 설정 확인" type="checkbox" disabled={!settings} checked={!!fingerprint&&confirmed===fingerprint} onChange={e=>setConfirmed(e.target.checked?fingerprint:'')}/>위 기사·언어·분량·화면 설정을 확인했습니다.</label>
                {urls&&validation&&<p className="text-sm text-amber-200">{validation}</p>}
                <button type="button" disabled={busy||!fingerprint||confirmed!==fingerprint} className="w-full rounded-xl bg-cyan-600 p-4 font-semibold disabled:opacity-40" onClick={()=>{if(request.current.settings!==fingerprint)request.current={id:crypto.randomUUID(),settings:fingerprint};void act({action:'start',id:request.current.id,settings,confirmed:true})}}>이 설정으로 뉴스 롱폼 자동 제작 시작</button>
            </fieldset>
        </div>
        {error&&<p role="alert" className="rounded-xl bg-red-500/10 p-4 text-red-300">{error}</p>}{notice&&<p role="status" className="rounded-xl bg-emerald-500/10 p-4 text-emerald-200">{notice}</p>}
        <div className="rounded-2xl border border-white/10 p-5"><div className="flex justify-between"><h3 className="font-semibold">내 뉴스 롱폼</h3><button type="button" onClick={()=>void refresh()} className="text-sm text-cyan-200">새로고침</button></div>
            {!jobs.length&&<p className="mt-4 text-sm text-gray-400">뉴스 기사 URL과 제작 설정을 확인하고 시작하세요.</p>}
            {jobs.map(j=><article key={j.id} className="mt-5 space-y-3 border-t border-white/10 pt-5"><div className="flex flex-wrap justify-between gap-2"><strong>{j.output?.title||j.settings.topic||'뉴스 기사 롱폼'}</strong><span className="text-sm text-cyan-200">{states[j.state]||j.state}</span></div><p className="text-sm text-gray-400">{j.detail}</p>
                {j.output?.asset_id&&<><ForeignShortsVideo landscape headers={headers} endpoint={`/api/std/projects/${j.output.project_id}/assets/file?assetId=${j.output.asset_id}`} downloadName="news-longform.mp4"/><p className="text-xs text-gray-400">{(j.output.duration/60).toFixed(1)}분 · 1920×1080 · 정보 그래픽 {j.output.graphic_scenes}장면</p><a className="text-sm text-cyan-200 underline" href={`/std?tab=video&projectId=${j.output.project_id}`}>제작 프로젝트 열기</a></>}
                {(j.output?.sources?.length>0||j.quality_notes?.length>0)&&<details className="text-sm text-gray-400"><summary>출처·제작 기록</summary><ul className="mt-3 space-y-2">{j.output?.sources?.map((s:any)=><li key={s.id}><a className="text-cyan-200 underline" href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a> · {s.published_at||'작성일 미확인'}</li>)}{j.quality_notes?.map((n:string,i:number)=><li key={i}>{n}</li>)}</ul></details>}
                <div className="flex gap-4 text-sm">{j.state==='failed'&&<button type="button" disabled={busy} onClick={()=>void act({id:j.id,action:'retry',expected_revision:j.revision})}>저장된 단계부터 재시도</button>}{['queued','running'].includes(j.state)&&<button type="button" disabled={busy} onClick={()=>void act({id:j.id,action:'cancel',expected_revision:j.revision})}>제작 취소</button>}</div>
            </article>)}
        </div>
    </section>
}
