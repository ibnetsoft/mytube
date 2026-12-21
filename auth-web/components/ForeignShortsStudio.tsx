'use client'
import {useCallback,useEffect,useRef,useState} from 'react'
import {FOREIGN_SHORTS_CONTRACT,foreignShortsSettings,youtubeSource} from '@/lib/foreignShorts'
type Result={video_id:string;title:string;project_id:string;asset_id:string;duration:number;quality_notes:string[]}
type Job={id:string;state:string;stage:string;revision:number;detail:string;settings:{language:string;source_url:string};outputs:Result[];created_at:string}
const labels:Record<string,string>={queued:'제작 대기',running:'제작 중',completed:'완료',failed:'처리 확인 필요',cancelling:'취소 확인 중',cancelled:'취소됨'}
const stages:Record<string,string>={discover:'영상 목록 확인',download:'원본 다운로드',transcript:'자막·음성 전사',plan:'번역·쇼츠 편집 구성',voice:'내레이션·자막',render:'세로 영상 편집',verify:'출력 확인',done:'완료'}
export default function ForeignShortsStudio({headers}:{headers:Record<string,string>}) {
 const [url,setUrl]=useState(''),[language,setLanguage]=useState<'ko'|'ja'>('ko'),[seconds,setSeconds]=useState(60),[count,setCount]=useState(1),[framing,setFraming]=useState<'contain'|'center_crop'>('contain')
 const [jobs,setJobs]=useState<Job[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('')
 const request=useRef({id:'',body:''}),inFlight=useRef(false)
 const refresh=useCallback(async()=>{try{const r=await fetch('/api/std/foreign-shorts',{headers,cache:'no-store'}),d=await r.json();if(!r.ok)throw Error(d.error);setJobs(d.items||[])}catch(e){setError(e instanceof Error?e.message:'제작 목록 조회 실패')}},[headers])
 useEffect(()=>{void refresh();const timer=setInterval(()=>{if(!document.hidden)void refresh()},15000);return()=>clearInterval(timer)},[refresh])
 let kind='';try{kind=youtubeSource(url).kind}catch{}
 const input='mt-2 block w-full rounded-xl border border-white/15 bg-[#111723] px-4 py-3 text-sm text-white'
 async function start(e:React.FormEvent){
  e.preventDefault();if(inFlight.current)return;setError('');let settings
  try{settings=foreignShortsSettings({contract:FOREIGN_SHORTS_CONTRACT,source_url:url,language,target_seconds:seconds,video_count:count,framing,original_audio:'mute',publish:'save_only'})}catch(e){setError((e as Error).message);return}
  const body=JSON.stringify({settings,confirmed:true});if(request.current.body!==body)request.current={id:crypto.randomUUID(),body}
  inFlight.current=true;setBusy(true)
  try{const r=await fetch('/api/std/foreign-shorts',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({...JSON.parse(body),id:request.current.id})}),d=await r.json();if(!r.ok)throw Error(d.error);request.current={id:'',body:''};setNotice(d.reused?'같은 설정의 기존 작업을 열었습니다.':'재편집을 접수했습니다. 이 화면을 닫아도 연결된 워커가 진행합니다.');await refresh()}
  catch(e){setError(e instanceof Error?e.message:'재편집 요청 실패')}finally{inFlight.current=false;setBusy(false)}
 }
 async function control(job:Job,action:string){if(inFlight.current)return;inFlight.current=true;setBusy(true);setError('');try{const r=await fetch('/api/std/foreign-shorts',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({id:job.id,expected_revision:job.revision,action})}),d=await r.json();if(!r.ok)throw Error(d.error);await refresh()}catch(e){setError((e as Error).message)}finally{inFlight.current=false;setBusy(false)}}
 return <section aria-label="해외 영상 쇼츠 재편집" className="space-y-6">
  <div className="rounded-2xl border border-sky-400/25 bg-sky-500/5 p-6"><p className="text-xs tracking-wider text-sky-200">AIR STUDIO · VIDEO RE-EDIT</p><h2 className="mt-2 text-2xl font-bold">해외 영상 → 한국어·일본어 쇼츠</h2><p className="mt-3 text-sm text-gray-300">사용 권한이 있는 YouTube 원본에서 핵심 구간을 골라 새 내레이션·자막과 세로 영상으로 재편집합니다.</p>
   <form onSubmit={start} className="mt-6 space-y-5"><fieldset disabled={busy} className="space-y-5">
    <label className="block text-sm">채널 또는 영상 URL<input aria-label="해외 채널 또는 영상 URL" type="url" required maxLength={2048} value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://www.youtube.com/@channel 또는 영상 주소" className={input}/></label>
    <div className="grid gap-4 sm:grid-cols-2"><label className="text-sm">출력 언어<select aria-label="재편집 출력 언어" value={language} onChange={e=>setLanguage(e.target.value as 'ko'|'ja')} className={input}><option value="ko">한국어 · 한국</option><option value="ja">일본어 · 일본</option></select></label>
     <label className="text-sm">목표 길이 (초)<input aria-label="재편집 목표 길이" type="number" min={15} max={180} step={1} required value={seconds} onChange={e=>setSeconds(Number(e.target.value))} className={input}/></label>
     {kind==='channel'&&<label className="text-sm">최신 영상 처리 개수<select aria-label="채널 처리 개수" value={count} onChange={e=>setCount(Number(e.target.value))} className={input}>{[1,2,3,4,5].map(n=><option key={n} value={n}>{n}개 · 영상별 쇼츠 1편</option>)}</select></label>}
     <label className="text-sm">세로 화면 배치<select aria-label="재편집 화면 배치" value={framing} onChange={e=>setFraming(e.target.value as typeof framing)} className={input}><option value="contain">원본 전체 보존 · 여백</option><option value="center_crop">화면 중앙을 세로로 자르기</option></select></label>
    </div>
    <div aria-label="재편집 최종 설정" className="rounded-xl border border-white/10 bg-black/15 p-4 text-sm leading-7 text-gray-300"><p>{language==='ko'?'한국어 내레이션·자막':'일본어 내레이션·자막'} · {seconds}초 목표 · 9:16 · 1080×1920</p><p>{kind==='channel'?`최신 공개 영상 최대 ${count}개 · 각각 1편`:'입력 영상 1개 → 쇼츠 1편'} · 원본 시간·출처·실제 배경 보존</p><p>원본 음성 제외 · 기본 설명 내레이션과 자막 · 녹음 속도 유지 · 발화 사이 약 0.17초</p><p>{framing==='contain'?'원본 전체가 보이도록 배치':'중앙 세로 크롭 · 가장자리 일부 제외'} · 패럴랙스·새 이미지 생성 없음</p><p>새 음악·효과음 없음 · 원본 속 외국어 글자는 보존 · 최종 MP4 저장</p><p>원본 최대 30분·500MB · 외부 업로드 없음 · 실제 분량은 새 내레이션 길이에 따라 결정</p></div>
    <button type="submit" disabled={busy||!url.trim()} className="w-full rounded-xl bg-sky-600 px-5 py-4 font-semibold text-white disabled:opacity-40">{busy?'요청 중…':'이 설정으로 쇼츠 재편집 시작'}</button>
   </fieldset></form>
  </div>
  {error&&<p role="alert" className="rounded-xl bg-red-500/10 p-4 text-red-300">{error}</p>}{notice&&<p role="status" className="rounded-xl bg-emerald-500/10 p-4 text-emerald-200">{notice}</p>}
  <div className="rounded-2xl border border-white/10 p-5"><div className="flex justify-between"><h3 className="font-semibold">내 해외 영상 재편집</h3><button type="button" onClick={()=>void refresh()} className="text-sm text-sky-200">새로고침</button></div>
   {!jobs.length&&<p className="mt-5 text-sm text-gray-400">URL과 출력 언어를 선택해 첫 재편집을 시작하세요.</p>}
   {jobs.map(job=><article key={job.id} className="mt-5 space-y-3 border-t border-white/10 pt-5"><div className="flex justify-between text-sm"><strong>{job.settings.language==='ja'?'일본어':'한국어'} 쇼츠 재편집</strong><span>{labels[job.state]||job.state}</span></div><a href={job.settings.source_url} target="_blank" rel="noopener noreferrer" className="block break-all text-xs text-sky-200 underline">{job.settings.source_url}</a><p className="text-sm text-gray-400">{stages[job.stage]||job.stage} · {job.detail}</p>
    {job.outputs.map(result=><div key={result.video_id} className="space-y-2 rounded-xl bg-white/5 p-3"><p>{result.title}</p><video controls preload="metadata" src={`/api/std/projects/${result.project_id}/assets/file?assetId=${result.asset_id}`} className="mx-auto max-h-[500px] w-full max-w-[280px] rounded-xl bg-black"/><a className="inline-block text-sm text-sky-200 underline" href={`/api/std/projects/${result.project_id}/assets/file?assetId=${result.asset_id}`} download>최종 MP4 다운로드 · {result.duration.toFixed(1)}초</a>{result.quality_notes?.length>0&&<details className="text-xs text-gray-400"><summary>편집·검토 기록</summary><ul className="mt-2 space-y-1">{result.quality_notes.map((n,i)=><li key={i}>{n}</li>)}</ul></details>}</div>)}
    <div className="flex gap-4 text-sm">{job.state==='failed'&&<button type="button" disabled={busy} onClick={()=>void control(job,'retry')} className="text-sky-200">저장된 단계부터 재시도</button>}{['queued','running'].includes(job.state)&&<button type="button" disabled={busy} onClick={()=>void control(job,'cancel')}>재편집 취소</button>}</div>
   </article>)}
  </div>
 </section>
}
