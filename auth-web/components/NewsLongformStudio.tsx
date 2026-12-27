'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import {newsLongformSettings} from '@/lib/newsLongform'
import type {CategorySelection} from '@/lib/videoCategories'
import ForeignShortsVideo from './ForeignShortsVideo'

const input='mt-2 block w-full rounded-xl border border-white/15 bg-[#111723] px-4 py-3 text-sm text-white'
const states:Record<string,string>={queued:'제작 대기',running:'제작 중',cancelling:'취소 확인 중',cancelled:'취소됨',failed:'처리 확인 필요',completed:'완성본 저장 완료'}

export default function NewsLongformStudio({headers,selection}:{headers:Record<string,string>;selection?:CategorySelection}) {
    const [urls,setUrls]=useState(''),[topic,setTopic]=useState(''),[language,setLanguage]=useState('ko'),[localMinutes,setMinutes]=useState(2),[style,setStyle]=useState('briefing')
    const [localVisualMode,setVisualMode]=useState('media_first'),[mediaUrls,setMediaUrls]=useState('')
    const [music,setMusic]=useState('elevenlabs')
    const [date,setDate]=useState(()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10)),[jobs,setJobs]=useState<any[]>([])
    const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
    const lock=useRef(false),request=useRef({id:'',settings:''})
    const refresh=useCallback(async()=>{
        try {const r=await fetch('/api/std/news-longform',{headers,cache:'no-store'}),d=await r.json();if(!r.ok)throw Error(d.error);setJobs(d.items||[])}
        catch(e){setError((e as Error).message)}
    },[headers])
    useEffect(()=>{void refresh();const t=setInterval(()=>{if(!document.hidden)void refresh()},15000);return()=>clearInterval(t)},[refresh])
    const minutes=selection?.length ?? localMinutes
    const visualMode=selection?.style ?? localVisualMode
    let settings:any,validation=''
    try {settings=newsLongformSettings({...(visualMode==='media_first'?{automation:'news_auto_v1',font_scale:1.5,edit_profile:'explainer_news_v1'}:{}),voice_id:language==='ko'?'aiUUgjHa4mpHf6UenZuf':'FGY2WhTYpPnrIDTdsKH5',source_urls:urls.split('\n').map(s=>s.trim()).filter(Boolean),topic,language,target_seconds:minutes*60,as_of:date,style,visual_mode:visualMode,media_source_urls:mediaUrls.split('\n').map(s=>s.trim()).filter(Boolean),music:visualMode==='media_first'?music:'none',publish:'save_only',output_format:{version:1,mode:'longform',aspect_ratio:'16:9'}})}
    catch(e){validation=(e as Error).message}
    const fingerprint=settings?JSON.stringify([settings,selection]):''
    async function act(body:any) {
        if(lock.current)return;lock.current=true;setBusy(true);setError('')
        try {const r=await fetch('/api/std/news-longform',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)}),d=await r.json();if(!r.ok)throw Error(d.error);request.current={id:'',settings:''};setNotice(body.action==='start'?'뉴스 롱폼 제작을 접수했습니다. 기사 확인부터 최종 MP4 저장까지 자동으로 진행합니다.':'작업 상태를 변경했습니다.');await refresh()}
        catch(e){setError((e as Error).message)}finally{lock.current=false;setBusy(false)}
    }
    return <section aria-label="뉴스 URL 롱폼 자동 제작" className="space-y-6">
        <div className="rounded-2xl border border-cyan-400/25 bg-cyan-500/5 p-6">
            <p className="text-xs text-cyan-200">AIR STUDIO · NEWS LONGFORM</p><h2 className="mt-2 text-2xl font-bold">뉴스 기사에서 가로형 해설 영상까지</h2>
            <p className="mt-3 text-sm leading-6 text-gray-300">뉴스 URL을 넣으면 비교 자료 조사, 보도 문체 대본 보정, 자료영상 선정·재검수와 긴 정지 구간 자동 재편집, ElevenLabs 내레이션·배경음악과 음량 조절을 거쳐 완성 영상을 저장합니다.</p>
            <fieldset disabled={busy} className="mt-6 space-y-5">
                <label className="block text-sm">뉴스 기사 URL<textarea aria-label="뉴스 기사 URL" className={input} rows={4} value={urls} onChange={e=>setUrls(e.target.value)} placeholder="로그인 없이 읽을 수 있는 뉴스 기사 주소 · 한 줄에 하나씩 최대 5개"/></label>
                <details><summary className="cursor-pointer text-sm text-cyan-200">세부 설정 · 언어와 화면 구성</summary><div className="mt-4 space-y-5">
                <label hidden={!!selection} className={selection?'hidden':'block text-sm'}>화면 제작<select aria-label="뉴스 자료화면 모드" className={input} value={visualMode} onChange={e=>setVisualMode(e.target.value)}><option value="media_first">실사 영상 위 반투명 정보·비교 그래픽</option><option value="graphics">설명 카드 전용</option></select></label>
                <label className="block text-sm">자료화면 참고 URL · 선택<textarea aria-label="뉴스 자료화면 참고 URL" className={input} rows={3} value={mediaUrls} onChange={e=>setMediaUrls(e.target.value)} placeholder="공식 사진·영상 배포 페이지 · 최대 5개"/></label>
                <label className="block text-sm">다루고 싶은 질문 · 선택<input aria-label="뉴스 추가 설명" className={input} maxLength={200} value={topic} onChange={e=>setTopic(e.target.value)} placeholder="예: 무엇이 바뀌었고 일상에는 어떤 영향을 주나?"/></label>
                <div className="grid gap-4 sm:grid-cols-2">
                    <label className="text-sm">뉴스 기준일<input aria-label="롱폼 뉴스 기준일" type="date" className={input} value={date} onChange={e=>setDate(e.target.value)}/></label>
                    <label className="text-sm">대본·내레이션 언어<select aria-label="뉴스 롱폼 언어" className={input} value={language} onChange={e=>setLanguage(e.target.value)}><option value="ko">한국어</option><option value="ja">일본어 · 시니어 해설</option></select></label>
                    <label hidden={!!selection} className="text-sm">목표 분량 · 2~60분<input aria-label="뉴스 롱폼 분량" type="number" min={2} max={60} step={1} className={input} value={minutes} onChange={e=>setMinutes(Number(e.target.value))}/></label>
                    <label className="text-sm">구성<select aria-label="뉴스 롱폼 구성" className={input} value={style} onChange={e=>setStyle(e.target.value)}><option value="briefing">핵심 해설</option><option value="timeline">진행 경과·타임라인</option><option value="compare">변경 전후·쟁점 비교</option></select></label>
                </div>
                <label className="block text-sm">배경음악<select aria-label="뉴스 배경음악" className={input} value={music} onChange={e=>setMusic(e.target.value)}><option value="elevenlabs">ElevenLabs 자동 생성 · 나레이션에 맞춰 음량 조절</option><option value="none">음악 없이 제작</option></select></label>
                </div></details>
                <div aria-label="뉴스 롱폼 최종 설정" className="rounded-xl bg-black/20 p-4 text-sm leading-7 text-gray-300">
                    <p>{language==='ja'?'일본어 · 시니어 해설':'한국어'} · {minutes}분 목표 · 기준일 {date}</p>
                    <p>가로 16:9 · 1920×1080 · {visualMode==='media_first'?'30fps · 글자 150% · 짧은 디졸브':'24fps'} · 도입·본문 4장·결론</p>
                    <p>ElevenLabs {language==='ko'?'Mina':'Laura'} · 진행자 없이 내레이션 · {visualMode==='media_first'?'비교·배경 취재와 움직이는 자료영상·반투명 정보·숫자 날짜 자막':'자체 정보 그래픽·자막'} · {visualMode==='media_first'&&music==='elevenlabs'?'배경음악 자동 생성·믹싱':'음악 없음'}</p>
                    <p>기사 {settings?.source_urls.length||0}개 · 원문의 실제 국가·사건 유지 · 출처·작성일 표시</p>
                    <p>이용 근거와 실제 화면을 확인한 자료를 사용하고 출처를 표시합니다. 자료가 부족하면 추가 자료가 필요한 이유를 알려 줍니다. 게시·YouTube 업로드는 별도입니다.</p>
                </div>
                {urls&&validation&&<p className="text-sm text-amber-200">{validation}</p>}
                <button type="button" disabled={busy||!fingerprint} className="w-full rounded-xl bg-cyan-600 p-4 font-semibold disabled:opacity-40" onClick={()=>{if(request.current.settings!==fingerprint)request.current={id:crypto.randomUUID(),settings:fingerprint};void act({action:'start',id:request.current.id,settings,category_selection:selection,confirmed:true})}}>위 설정으로 뉴스 URL 자동 제작 시작</button>
            </fieldset>
        </div>
        {error&&<p role="alert" className="rounded-xl bg-red-500/10 p-4 text-red-300">{error}</p>}{notice&&<p role="status" className="rounded-xl bg-emerald-500/10 p-4 text-emerald-200">{notice}</p>}
        <div className="rounded-2xl border border-white/10 p-5"><div className="flex justify-between"><h3 className="font-semibold">내 뉴스 롱폼</h3><button type="button" onClick={()=>void refresh()} className="text-sm text-cyan-200">새로고침</button></div>
            {!jobs.length&&<p className="mt-4 text-sm text-gray-400">뉴스 기사 URL과 제작 설정을 확인하고 시작하세요.</p>}
            {jobs.map(j=><article key={j.id} className="mt-5 space-y-3 border-t border-white/10 pt-5"><div className="flex flex-wrap justify-between gap-2"><strong>{j.output?.title||j.settings.topic||'뉴스 기사 롱폼'}</strong><span className="text-sm text-cyan-200">{states[j.state]||j.state}</span></div><p className="text-sm text-gray-400">{j.detail}</p>
                {j.output?.asset_id&&<><ForeignShortsVideo landscape headers={headers} endpoint={`/api/std/projects/${j.output.project_id}/assets/file?assetId=${j.output.asset_id}`} downloadName="news-longform.mp4"/><p className="text-xs text-gray-400">{(j.output.duration/60).toFixed(1)}분 · 1920×1080 · {j.output.fps||24}fps · 글자 {Math.round((j.output.font_scale||1)*100)}% · {j.output.media_scenes?`자료 영상 ${j.output.video_shots}컷 · 사진 ${j.output.photo_shots}컷 · 인포그래픽 ${j.output.infographic_shots||0}컷`:`정보 그래픽 ${j.output.graphic_scenes}장면`}</p><a className="text-sm text-cyan-200 underline" href={`/std?tab=render&projectId=${j.output.project_id}`}>제작 프로젝트 열기</a></>}
                {(j.output?.sources?.length>0||j.quality_notes?.length>0)&&<details className="text-sm text-gray-400"><summary>출처·제작 기록</summary><ul className="mt-3 space-y-2">{j.output?.sources?.map((s:any)=><li key={s.id}><a className="text-cyan-200 underline" href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a> · {s.published_at||'작성일 미확인'}</li>)}{j.quality_notes?.map((n:string,i:number)=><li key={i}>{n}</li>)}</ul></details>}
                {j.output?.media_credits?.length>0&&<details className="text-xs text-gray-400"><summary>자료화면 출처</summary>{j.output.media_credits.map((a:any)=><p key={a.id}><a href={a.page_url} target="_blank" rel="noopener noreferrer" className="underline">{a.credit}</a></p>)}</details>}
                <div className="flex gap-4 text-sm">{j.state==='completed'&&<button type="button" disabled={busy} onClick={()=>void act({id:crypto.randomUUID(),action:'recut',parent_id:j.id,expected_revision:j.revision,media_source_urls:mediaUrls.split('\n').map(s=>s.trim()).filter(Boolean)})}>기존 대본·녹음으로 자료화면 재편집</button>}{j.state==='failed'&&<button type="button" disabled={busy} onClick={()=>void act({id:j.id,action:'retry',expected_revision:j.revision})}>저장된 단계부터 재시도</button>}{['queued','running'].includes(j.state)&&<button type="button" disabled={busy} onClick={()=>void act({id:j.id,action:'cancel',expected_revision:j.revision})}>제작 취소</button>}</div>
            </article>)}
        </div>
    </section>
}
