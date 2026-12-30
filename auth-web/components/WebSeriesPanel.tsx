'use client'
import {useState,useEffect,useCallback} from 'react'
import StudioMcpLink from './StudioMcpLink'
import VideoCategoryInputs from './VideoCategoryInputs'
import type {CategorySelection,VideoCategory} from '@/lib/videoCategories'
import type {Schedule} from '@/lib/webSeriesStore'

type Item=Omit<Schedule,'owner'|'binding'|'appRevision'>&{next:string|null}
type State={account:null|{id:string;name:string};categories:VideoCategory[];schedules:Item[];jobs:{id:string;day:string;category:string;phase:string;detail:string;done:number;total:number;video?:string}[]}
const field='mt-1 block w-full rounded-lg border border-white/20 bg-slate-900 px-3 py-2'
const fresh=(c:VideoCategory)=>({name:c.name,format:c.format,revision:c.revision,style:c.form!.styles[0],length:c.form!.lengths[0],answers:c.form!.fields.map(()=>'')})
export default function WebSeriesPanel({request=fetch,headers,editable}:{request?:typeof fetch;headers?:Record<string,string>;editable:boolean}){
    const [state,setState]=useState<State|null>(null),[draft,setDraft]=useState<Partial<Item>>({}),[busy,setBusy]=useState(false),[notice,setNotice]=useState('')
    const api=useCallback(async(body?:unknown,signal?:AbortSignal)=>{
        const res=await request('/api/std/web-series',{method:body?'PUT':'GET',headers:{...headers,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal,cache:'no-store'}),data=await res.json()
        if(!res.ok)throw Error(data.error||'예약을 읽지 못했습니다.')
        if(!signal?.aborted)setState(data)
        return data as State
    },[request,headers])
    useEffect(()=>{const ctl=new AbortController();api(undefined,ctl.signal).catch(e=>{if(!ctl.signal.aborted)setNotice(e.message)});return ()=>ctl.abort()},[api])
    function select(c:VideoCategory){
        const saved=state?.schedules.find(s=>s.category===c.name&&s.format===c.format)
        setDraft(saved?{...saved,selection:saved.selection.revision===c.revision?saved.selection:fresh(c)}:{selection:fresh(c),category:c.name,format:c.format,enabled:true,language:c.name.includes('일본')?'ja':c.name.includes('미국')?'en':'ko',production:'09:00',publication:'18:00',days:0,brief:'',channel:state?.account?.id||'',revision:'initial'})
        setNotice('')
    }
    const cat=state?.categories.find(c=>c.name===draft.category&&c.format===draft.format)
    const patch=(change:Partial<Item>)=>setDraft(d=>({...d,...change}))
    async function save(body:Partial<Item>&{pause?:boolean}){
        if(busy)return
        setBusy(true);setNotice('')
        try{await api(body);setDraft({});setNotice(body.enabled?'예약을 저장했습니다. 다음 제작 시각부터 자동 실행됩니다.':'예약을 중지했습니다.')}
        catch(e){setNotice((e as Error).message)}finally{setBusy(false)}
    }
    return <section className="space-y-4 rounded-2xl border border-teal-400/25 bg-slate-900 p-6">
        <h2 className="text-xl font-bold">웹 자동 제작 · 유튜브 예약</h2>
        {state&&<><p className="text-sm text-slate-300">제작 시각에 서버가 영상을 만들고 연결한 채널에 업로드합니다. 모든 시각은 한국 시간입니다. 유튜브에 이미 등록한 영상은 유튜브 스튜디오에서 관리하세요.</p>
        {editable&&<StudioMcpLink request={request} headers={headers}/>}
        {state.schedules.map(s=><div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/15 p-3">
            <div><b>{s.category}</b> · {s.enabled?'켜짐':'꺼짐'}<div className="text-sm text-slate-300">{s.next?'다음 제작 '+new Date(s.next).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'예약 중지'} · {s.publication?(s.days?'다음 날 ':'당일 ')+s.publication+' 공개':'완성 후 공개'}</div></div>
            <div className="flex gap-3"><button type="button" disabled={busy||!editable} onClick={()=>{const c=state.categories.find(c=>c.name===s.category&&c.format===s.format);if(c)select(c)}}>편집</button>{s.enabled&&<button type="button" disabled={busy||!editable} onClick={()=>void save({...s,enabled:false,pause:true})}>중지</button>}</div></div>)}
        <form className="space-y-4" onSubmit={e=>{e.preventDefault();void save({...draft,channel:state.account?.id,enabled:true})}}><fieldset disabled={busy||!editable} className="space-y-4">
        <label className="block">게시 채널<select className={field} value={state.account?.id||''} onChange={()=>{}}>{state.account?<option value={state.account.id}>{state.account.name} · {state.account.id}</option>:<option value="">연결된 채널 없음</option>}</select></label>
        <a className="inline-block mb-4 text-sm underline" href="/std?tab=settings&settings_tab=publishing">내 유튜브 채널 연결·변경</a>
        <label className="block">예약할 카테고리<select className={field} value={cat?state.categories.indexOf(cat):''} onChange={e=>{const c=state.categories[Number(e.target.value)];if(c&&e.target.value!=='')select(c);else setDraft({})}}><option value="">카테고리 선택</option>{state.categories.map((c,i)=><option key={c.format+c.name} value={i}>{c.format==='longform'?'롱폼':'쇼츠'} · {c.name}</option>)}</select></label>
        {cat&&draft.selection&&<><p className="text-sm text-slate-300">장면 이미지를 새로 생성해 내레이션과 자막으로 편집합니다.</p><VideoCategoryInputs labels={{stills:'장면 일러스트',trailers:'예고편풍 장면 구성',mixed:'일러스트·시네마틱 혼합',media_first:'보도용 재현 일러스트'}} category={cat} selection={draft.selection} onChange={(selection:CategorySelection)=>patch({selection})}/>
        {draft.category==='드라마·영화 리뷰' && <label className="block text-sm">
            {draft.language==='ja' && <span className="block mb-1 text-teal-200">일본어 남성 JUN · 해설 1.2배속 · 일본어 자막</span>}
            <input type="checkbox" checked={draft.dialogue!==false} onChange={e=>patch({dialogue:e.target.checked})}/> 주요 인물의 실제 대사 자동 삽입
            <span className="block text-xs leading-5 text-gray-300">예고편의 음성과 화면을 Gemini로 분석해 해설 사이에 {draft.language==='ja'?'원속도 대사와 일본어 번역 자막':'원음과 자막'}을 넣습니다. 사용량과 영상 길이가 늘어날 수 있습니다. 게시할 자료의 이용 근거를 확인하세요.</span>
        </label>}
        <label className="block">매일 제작할 내용<textarea className={field} required maxLength={1800} rows={3} value={draft.brief} placeholder="소재 선택 기준, 시청자, 말투와 회차마다 달라질 내용을 적어주세요." onChange={e=>patch({brief:e.target.value})}/></label>
        <div className="grid gap-3 sm:grid-cols-2"><label>영상 언어<select className={field} value={draft.language} onChange={e=>patch({language:e.target.value})}><option value="ko">한국어</option><option value="en">영어</option><option value="ja">일본어</option></select></label>
        <label>제작 시각<input type="time" required className={field} value={draft.production} onChange={e=>patch({production:e.target.value})}/></label>
        <label>공개 방식<select className={field} value={draft.publication===null?'now':String(draft.days)} onChange={e=>patch({days:e.target.value==='1'?1:0,publication:e.target.value==='now'?null:draft.publication||'18:00'})}><option value="0">당일 지정 시각</option><option value="1">다음 날 지정 시각</option><option value="now">완성 후 즉시 공개</option></select></label>
        {draft.publication!==null&&<label>공개 시각<input type="time" required className={field} value={draft.publication} onChange={e=>patch({publication:e.target.value})}/></label>}</div>
        <button disabled={!state.account} className="rounded-lg bg-teal-700 px-4 py-2 disabled:opacity-40">이 조건으로 매일 제작·업로드 예약</button></>}
        </fieldset></form>
        {state.jobs.length>0&&<div><h3 className="font-semibold">최근 회차</h3>{state.jobs.map(j=><div className="mt-2 text-sm" key={j.id}>{j.day} · {j.category} · {j.phase} {j.phase==='장면 제작'&&j.total>0&&('('+j.done+'/'+j.total+')')} {j.detail} {j.video&&<a href={'https://www.youtube.com/watch?v='+encodeURIComponent(j.video)} target="_blank" rel="noreferrer" className="underline">영상 보기</a>}</div>)}</div>}
        </>}<button type="button" disabled={busy} className="text-sm underline" onClick={()=>api().catch(e=>setNotice(e.message))}>예약·회차 새로고침</button><p role="status">{notice}</p>
    </section>
}
