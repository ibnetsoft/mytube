'use client'
import type {CategorySelection} from '@/lib/videoCategories'
import {useCallback,useEffect,useRef,useState} from 'react'
import {SHOPPING_CATALOG} from '@/lib/shoppingShorts'
import {defaultAssetSelection} from '@/lib/shoppingAssetLibrary'
import {SHOPPING_AUTOMATION_CONTRACT,SHOPPING_LOOKS,automaticShoppingDuration,shoppingSettingsSummary,type ShoppingVideoSettings} from '@/lib/stdShoppingSettings'
import ShoppingAssetLibrary from './ShoppingAssetLibrary'
import CommerceShoppingConnections from './CommerceShoppingConnections'
import CommerceAutopilotPanel from './CommerceAutopilotPanel'

type Run={id:string;plan_id:string;state:string;stage:string;revision:number;title:string;detail:string;project_id:string|null;video_url:string|null;quality_notes:string[]}
const stages=[['script','상품 분석·대본'],['images','이미지'],['voice','음성·자막'],['postproduction','영상·커버'],['render','최종 MP4'],['done','완료']]
const stateLabels:Record<string,string>={completed:'제작 완료',failed:'현재 단계 확인 필요',waiting_input:'현재 설정 확인 필요',cancelled:'취소됨',cancelling:'취소 확인 중',queued:'제작 대기',running:'제작 진행 중'}
export default function ShoppingShortsStudio({headers,locale='ko',selection}:{headers:Record<string,string>;locale?:string;selection?:CategorySelection}) {
    const [url,setUrl]=useState(''),[audience,setAudience]=useState(''),[points,setPoints]=useState('')
    const [format,setFormat]=useState('auto'),[look,setLook]=useState<keyof typeof SHOPPING_LOOKS>('clean_studio')
    const [sourceStrategy,setSourceStrategy]=useState<'product_originals'|'ai_tryon'>('product_originals')
    const [lengthMode,setLengthMode]=useState<'auto'|'fixed'>('auto'),[seconds,setSeconds]=useState(30)
    const [busy,setBusy]=useState(false),[error,setError]=useState(''),[runs,setRuns]=useState<Run[]>([]),[notice,setNotice]=useState('')
    const request=useRef({id:'',body:''}),inFlight=useRef(false)
    const selectedSeconds=selection?.length ?? (lengthMode==='auto'?automaticShoppingDuration(points):seconds)
    const settings:ShoppingVideoSettings={contract:SHOPPING_AUTOMATION_CONTRACT,product_url:url.trim(),audience,selling_points:points,product_details:'',format,
        visual_style:'auto',look:(selection?.style as keyof typeof SHOPPING_LOOKS) || look,length_mode:selection?'fixed':lengthMode,target_seconds:selectedSeconds,source_strategy:format==='ugc_review'?'ugc_auto':sourceStrategy,publication_scope:'save_only',assets:defaultAssetSelection(),paid_voice_review:false,music:'none'}
    const summary=shoppingSettingsSummary(settings)
    const refresh=useCallback(async()=>{
        try{const r=await fetch('/api/std/shopping-videos',{headers});const data=await r.json();if(!r.ok)throw Error(data.error);setRuns(data.items||[])}
        catch(e){setError(e instanceof Error?e.message:'제작 목록을 불러오지 못했습니다.')}
    },[headers])
    useEffect(()=>{void refresh();const timer=setInterval(refresh,10000);return()=>clearInterval(timer)},[refresh])
    useEffect(()=>{if(runs.some(r=>r.plan_id===request.current.id&&['completed','cancelled'].includes(r.state)))request.current={id:'',body:''}},[runs])
    async function start(event:React.FormEvent<HTMLFormElement>) {
        event.preventDefault();if(inFlight.current)return
        const form=new FormData(event.currentTarget)
        let payload
        try{payload={...settings,product_details:String(form.get('product_details')||''),assets:JSON.parse(String(form.get('shopping_asset_selection')||JSON.stringify(defaultAssetSelection())))}}
        catch{setError('모델·템플릿 설정을 확인하세요.');return}
        const body=JSON.stringify({settings:payload,category_selection:selection,title:String(form.get('shopping_title')||''),confirmed:true,locale})
        if(request.current.body!==body)request.current={id:crypto.randomUUID(),body}
        inFlight.current=true;setBusy(true);setError('');setNotice('')
        try{
            const r=await fetch('/api/std/shopping-videos',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({...JSON.parse(body),id:request.current.id})})
            const data=await r.json();if(!r.ok)throw Error(data.error)
            setNotice('제작을 시작했습니다. 아래에서 진행 상태와 최종 MP4를 확인할 수 있습니다.');await refresh()
        }catch(e){setError(e instanceof Error?e.message:'제작을 시작하지 못했습니다.')}
        finally{inFlight.current=false;setBusy(false)}
    }
    async function control(run:Run,action:'cancel'|'retry'){
        if(inFlight.current)return;inFlight.current=true;setBusy(true);setError('')
        try{const r=await fetch('/api/std/shopping-videos',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({id:run.id,action,expected_revision:run.revision})});const data=await r.json();if(!r.ok)throw Error(data.error);await refresh()}
        catch(e){setError(e instanceof Error?e.message:'작업 요청을 확인하세요.')}
        finally{inFlight.current=false;setBusy(false)}
    }
    const input='mt-2 w-full rounded-2xl border border-white/10 bg-white/[.045] px-4 py-3 text-sm text-white outline-none focus:border-violet-400'
    return <section aria-label="쇼핑쇼츠 자동 제작" className="space-y-6">
        {!selection && <CommerceAutopilotPanel headers={headers}/>}
        <details open={selection ? true : undefined} className="rounded-2xl border border-white/10 p-4"><summary className="cursor-pointer font-semibold">영상만 제작 · 기존 쇼핑쇼츠 설정</summary>
        <div className="overflow-hidden rounded-[26px] border border-white/10 bg-[#101217] lg:grid lg:grid-cols-[.85fr_1fr]">
            <div className="relative flex flex-col items-center justify-between gap-6 bg-gradient-to-br from-[#353447] via-[#202331] to-[#12151d] p-7 text-center sm:p-10">
                <div><p className="text-xs font-semibold tracking-[.2em] text-violet-200">AIR STUDIO · SHOPPING SHORTS</p><h2 className="mt-3 text-3xl font-bold sm:text-4xl">상품 링크로<br/><span className="text-violet-300">쇼츠 만들기</span></h2><p className="mt-3 text-sm text-gray-300">상품에 맞는 구성으로, 최종 영상까지 한 번에.</p></div>
                <div aria-label="자동 제작 구성 미리보기" className="relative w-full max-w-[235px] rounded-[24px] border border-white/15 bg-[#171b25] p-4 shadow-2xl">
                    <div className="flex aspect-[9/16] flex-col items-center justify-center rounded-xl bg-gradient-to-b from-violet-400/15 to-cyan-400/10 px-5">
                        <span className="rounded-full border border-violet-300/25 px-3 py-1 text-[10px] tracking-wider text-violet-200">9:16 · 1080×1920</span>
                        <div className="my-7 flex h-24 w-24 items-center justify-center rounded-3xl border border-white/15 bg-white/5 text-4xl" aria-hidden="true">✦</div>
                        <p className="text-lg font-semibold">상품을 보여주고</p><p className="mt-2 text-sm text-gray-300">특징을 설명하고<br/>선택 포인트를 정리합니다.</p>
                    </div><div className="mt-3 flex justify-between text-xs text-gray-400"><span>{summary.format}</span><span>{selectedSeconds}초</span></div>
                </div>
                <p className="max-w-xs text-xs leading-6 text-gray-400">상품 분석 → 대본 → 이미지·영상 → 음성·자막 → 커버 → MP4</p>
            </div>
            <form onSubmit={start} className="space-y-6 p-6 sm:p-8">
                <fieldset disabled={busy} className="min-w-0 space-y-5">
                    <label className="block text-sm font-semibold">상품 페이지 URL *<input aria-label="상품 페이지 URL" type="url" required maxLength={2048} value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://your-store.com/products/example" className={input}/></label>
                    <label className="block text-sm font-semibold">타깃 시청자 <span className="ml-1 text-xs font-normal text-gray-500">선택</span><input aria-label="타깃 시청자" maxLength={300} value={audience} onChange={e=>setAudience(e.target.value)} placeholder="예: 출근룩을 찾는 30대, 집을 꾸미는 1인 가구" className={input}/></label>
                    <label className="block text-sm font-semibold">핵심 판매 포인트 <span className="ml-1 text-xs font-normal text-gray-500">선택</span><textarea aria-label="핵심 판매 포인트" value={points} onChange={e=>setPoints(e.target.value)} maxLength={2000} rows={3} placeholder="비워두면 상품 페이지에서 확인한 특징으로 구성합니다." className={input}/></label>
                    <label className="block text-sm font-semibold">상품 표현 방식<select aria-label="상품 표현 방식" disabled={format==='ugc_review'} value={format==='ugc_review'?'ugc_auto':sourceStrategy} onChange={e=>setSourceStrategy(e.target.value as typeof sourceStrategy)} className={input}>{format==='ugc_review'&&<option value="ugc_auto">상품에 맞춰 소개·착장·디테일 자동 구성</option>}<option value="product_originals">원본 영상 우선 · 없으면 상품 사진으로 제작</option><option value="ai_tryon">AI 모델 착장 활용</option></select><span className="mt-2 block text-xs font-normal text-gray-400">상품 카테고리·특성·검수한 자료에 맞춰 훅을 자동 선택하고 첫 화면·첫 발화·후속 설명에 연결합니다. 원본 사진의 구도·디테일을 영상으로 구성하고, 필요한 생성 영상 수는 상품 자료에 맞춰 정합니다.</span></label>
                    <label className="block text-sm font-semibold">영상 유형<select aria-label="영상 유형" value={format} onChange={e=>setFormat(e.target.value)} className={input}><option value="auto">상품에 맞춰 자동 선택</option>{Object.entries(SHOPPING_CATALOG.formats).map(([key,v])=><option key={key} value={key}>{v.label}</option>)}</select></label>
                    {format==='ugc_review'&&<p className="rounded-xl bg-violet-500/10 p-4 text-sm leading-6 text-violet-100">자연스러운 관찰·소개 말투와 생활 공간의 제품 장면을 자동 구성합니다. 실제 구매·사용 경험과 효능 후기는 만들지 않으며 AI 연출 표시를 포함합니다.</p>}<fieldset hidden={!!selection}><legend className="text-sm font-semibold">비주얼 스타일</legend><div className="mt-3 flex flex-wrap gap-2">{Object.entries(SHOPPING_LOOKS).map(([key,v])=><button type="button" key={key} aria-pressed={look===key} onClick={()=>setLook(key as typeof look)} className={`rounded-xl border px-3 py-2.5 text-xs transition ${look===key?'border-violet-400 bg-violet-500/20 text-violet-100':'border-white/10 bg-white/5 text-gray-300 hover:border-white/30'}`}>{v.label}</button>)}</div></fieldset>
                    <div hidden={!!selection}><div className="flex items-center justify-between"><label htmlFor="shopping-length" className="text-sm font-semibold">영상 길이</label><button type="button" aria-pressed={lengthMode==='auto'} onClick={()=>setLengthMode(lengthMode==='auto'?'fixed':'auto')} className={`rounded-lg px-3 py-1 text-xs ${lengthMode==='auto'?'bg-violet-500/25 text-violet-200':'bg-white/5 text-gray-400'}`}>자동 추천</button></div>
                        <div className="mt-3 flex items-center gap-4 rounded-2xl bg-white/5 p-4"><input id="shopping-length" aria-label="영상 길이" type="range" min={10} max={180} step={5} value={selectedSeconds} onChange={e=>{setLengthMode('fixed');setSeconds(Number(e.target.value))}} className="min-w-0 flex-1 accent-violet-400"/><output className="w-14 text-right text-sm font-bold">{selectedSeconds}초</output></div><p className="mt-2 text-xs text-gray-500">{lengthMode==='auto'?'판매 포인트 분량에 따라 30초 또는 45초를 추천합니다.':'목표 분량입니다. 실제 길이는 녹음한 발화 기준으로 맞춥니다.'}</p>
                    </div>
                    <details className="rounded-xl border border-white/10 p-3"><summary className="cursor-pointer text-sm text-gray-300">상품 자료·모델·템플릿 설정</summary><div className="mt-4 space-y-4"><label className="block text-sm">프로젝트 제목<input name="shopping_title" maxLength={200} placeholder="비워두면 상품 URL로 제목을 만듭니다." className={input}/></label><label className="block text-sm">추가 상품 자료<textarea name="product_details" maxLength={12000} rows={3} className={input}/></label>{(sourceStrategy==='ai_tryon'||format==='ugc_review')&&<ShoppingAssetLibrary locale={locale} disabled={busy} inferredKind={null} inferredGender={null} seed={url}/>}</div></details>
                    <div aria-label="최종 제작 설정" className="rounded-xl border border-violet-400/20 bg-violet-500/5 p-4 text-xs leading-6 text-gray-300"><p className="font-semibold text-violet-100">이 설정으로 최종 영상까지 제작합니다</p><p>{selectedSeconds}초 · {summary.format} · {summary.style}</p><p>{summary.language} · {summary.country} · {summary.era} · {summary.aspect}</p><p>{summary.source_strategy} · 생성 영상 수 자동 구성</p><p>{summary.camera} · {summary.layers}</p><p>도입 → 특징·사용 정보 → 선택 포인트 · 내레이션 약 0.17초 간격</p><p>{summary.sound}</p><p>{summary.publication}</p></div>
                    <button type="submit" disabled={busy||!url.trim()} className="w-full rounded-2xl bg-violet-600 px-5 py-4 text-sm font-bold text-white shadow-lg shadow-violet-950/30 transition hover:bg-violet-500 disabled:opacity-40">{busy?'제작 요청 중…':'제작 시작 → 최종 MP4'}</button>
                </fieldset>
            </form>
        </div>
        {error&&<p role="alert" className="rounded-xl bg-red-500/10 p-4 text-sm text-red-300">{error}</p>}{notice&&<p role="status" className="rounded-xl bg-emerald-500/10 p-4 text-sm text-emerald-200">{notice}</p>}
        </details>
        <CommerceShoppingConnections headers={headers}/>
        <section aria-label="내 쇼핑쇼츠 제작" className="rounded-2xl border border-white/10 p-5"><div className="flex items-center justify-between"><h3 className="font-semibold">내 쇼핑쇼츠 제작</h3><button type="button" onClick={()=>void refresh()} className="text-sm text-violet-300">새로고침</button></div>
            {!runs.length&&<p className="py-5 text-sm text-gray-500">상품 URL을 입력하고 첫 쇼핑쇼츠를 만들어보세요.</p>}
            {runs.map(run=><article key={run.id} className="mt-5 space-y-3 border-t border-white/10 pt-5"><div className="flex flex-wrap justify-between gap-2"><strong className="text-sm">{run.title}</strong><span className="text-xs text-violet-200">{stateLabels[run.state]||run.state}</span></div><div className="flex flex-wrap gap-2">{stages.map(([key,label],i)=><span key={key} className={`rounded-full px-2 py-1 text-[10px] ${stages.findIndex(s=>s[0]===(run.stage==='registration'?'script':run.stage))>=i?'bg-violet-500/20 text-violet-200':'bg-white/5 text-gray-500'}`}>{label}</span>)}</div><p className="break-words text-xs text-gray-400">{run.detail}</p>
                {run.video_url&&<><video controls preload="metadata" src={run.video_url} aria-label={`${run.title} 최종 MP4`} className="mx-auto max-h-[520px] w-full max-w-[292px] rounded-xl bg-black"/><a href={run.video_url} download className="inline-block rounded-lg bg-violet-600 px-4 py-2 text-sm">최종 MP4 다운로드</a></>}
                {run.quality_notes?.length>0&&<details className="text-xs text-gray-400"><summary className="cursor-pointer">제작·검수 기록</summary><ul className="mt-2 list-disc space-y-1 pl-4">{run.quality_notes.map((note,i)=><li key={i}>{note}</li>)}</ul></details>}
                <div className="flex gap-4 text-xs">{run.project_id&&<a href={`/std?tab=render&projectId=${run.project_id}`} className="text-violet-200">프로젝트 열기</a>}{['failed','waiting_input'].includes(run.state)&&<button disabled={busy} type="button" onClick={()=>void control(run,'retry')} className="text-violet-200">저장된 단계부터 재시도</button>}{!['completed','cancelled'].includes(run.state)&&<button disabled={busy} type="button" onClick={()=>void control(run,'cancel')} className="text-gray-400">제작 취소</button>}</div>
            </article>)}
        </section>
    </section>
}
