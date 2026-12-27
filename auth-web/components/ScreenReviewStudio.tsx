'use client'

import ScreenReviewProduction from './ScreenReviewProduction'
import {useEffect,useRef,useState} from 'react'
import type {CategorySelection} from '@/lib/videoCategories'
import {arrange,editList,validCut,type ReviewAsset,type ReviewCollection,type ReviewCut} from '@/lib/screenReview'
import type {TopicYoutubeVideo} from '@/lib/topicYoutube'

const input='block min-w-0 w-full rounded-xl border border-white/15 bg-slate-950 p-3 text-sm text-white'
const button='rounded-xl border border-white/20 px-4 py-2 text-sm hover:bg-white/10 disabled:opacity-40'
const primary='rounded-xl bg-teal-300 px-5 py-3 font-semibold text-slate-950 hover:bg-teal-200 disabled:opacity-40'
const clock=(s:number)=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0')
const empty:ReviewCollection={name:'',source:'',summary:'',assets:[]}

function download(blob:Blob,name:string) {
    const a=document.createElement('a')
    a.href=URL.createObjectURL(blob)
    a.download=name
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}

async function localAsset(file:File):Promise<ReviewAsset> {
    const url=URL.createObjectURL(file)
    const video=file.type.startsWith('video/')
    let duration=0
    try {
        if (video) {
            const el=document.createElement('video')
            el.preload='metadata'
            await new Promise<void>((resolve,reject)=>{
                el.onloadedmetadata=()=>resolve()
                el.onerror=()=>reject()
                el.src=url
            })
            duration=el.duration
            if (!el.videoWidth || !Number.isFinite(duration) || duration<1) throw Error()
        } else {
            const picture=new Image()
            picture.src=url
            await picture.decode()
        }
    } catch {URL.revokeObjectURL(url);throw Error(file.name+' 파일을 읽을 수 없습니다.')}
    return {kind:video?'video':'image',url,poster:'',label:file.name,description:file.name,source:'',duration,credit:'직접 추가'}
}

function Preview({asset,cut,captions,playing,advance,stop}:{captions:boolean;asset:ReviewAsset;cut:ReviewCut;playing:boolean;advance:()=>void;stop:()=>void}) {
    const video=useRef<HTMLVideoElement>(null)
    const [failed,setFailed]=useState(false)
    const latest=useRef({advance,stop})
    latest.current={advance,stop}
    useEffect(()=>{
        const el=video.current
        setFailed(false)
        if (!el) {
            if (!playing) return
            const timer=setTimeout(()=>latest.current.advance(),cut.seconds*1000)
            return ()=>clearTimeout(timer)
        }
        let live=true
        el.currentTime=cut.start
        if (playing) el.play().catch(()=>{if(live) latest.current.stop()})
        else el.pause()
        return ()=>{live=false;el.pause()}
    },[asset,cut,playing])
    const fail=()=>{setFailed(true);stop()}
    return <div className="relative aspect-video overflow-hidden rounded-xl bg-black">
        {failed ? <p role="alert" className="p-5">자료를 읽지 못했습니다. 다시 검색하거나 다른 자료를 선택하세요.</p> :
        asset.kind==='image'? <img className="h-full w-full object-contain" src={asset.url} alt={asset.label} onError={fail}/> :
        <video ref={video} className="h-full w-full" muted playsInline preload="auto" src={asset.url} onError={fail}
            onEnded={advance} onTimeUpdate={e=>{if (playing && e.currentTarget.currentTime>=cut.start+cut.seconds){e.currentTarget.pause();advance()}}}/>}
        {captions && cut.text && <div className="absolute inset-x-4 bottom-[10%] text-center"><span className="bg-black/75 px-2 text-sm text-white">{cut.text}</span></div>}
        <small className="absolute bottom-1 right-2 bg-black/70 px-1 text-[10px]">{asset.credit}</small>
    </div>
}

export default function ScreenReviewStudio({headers,selection}:{headers:Record<string,string>;selection:CategorySelection}) {
    const [title,setTitle]=useState(''),[script,setScript]=useState('')
    const [collection,setCollection]=useState(empty)
    const [cuts,setCuts]=useState<ReviewCut[]>([]),[active,setActive]=useState(0)
    const [playing,setPlaying]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState('')
    const [rights,setRights]=useState(false),[progress,setProgress]=useState(0)
    const [projects,setProjects]=useState<{id:string;title:string}[]>()
    const [refs,setRefs]=useState<TopicYoutubeVideo[]>([])
    const [applied,setApplied]=useState('')
    const [captions,setCaptions]=useState(true)
    const operation=useRef<AbortController>(),local=useRef<string[]>([])
    const {assets,name}=collection
    const current=cuts[active],asset=current && assets[current.asset]
    const duration=cuts.reduce((sum,c)=>sum+c.seconds,0)
    const videos=assets.filter(a=>a.kind==='video').length
    const signature=JSON.stringify([script,selection.style,selection.length])
    const invalid=cuts.some(c=>!validCut(c,assets[c.asset]))
    const filename=name.replace(/[\\/:*?"<>|]/g,'_')
    useEffect(()=>()=>{operation.current?.abort();local.current.forEach(url=>URL.revokeObjectURL(url))},[])
    useEffect(()=>{setRights(false)},[cuts])
    async function run(label:string,fn:(signal:AbortSignal)=>Promise<void>) {
        if (operation.current) return
        const controller=new AbortController()
        operation.current=controller
        setPlaying(false);setError('');setBusy(label)
        try {await fn(controller.signal)}
        catch(e) {if(!controller.signal.aborted)setError(e instanceof Error?e.message:'작업을 처리할 수 없습니다.')}
        finally {operation.current=undefined;setBusy('')}
    }
    async function get(url:string,signal:AbortSignal) {
        const response=await fetch(url,{headers,signal,cache:'no-store'})
        const data=await response.json().catch(()=>null)
        if(!response.ok || !data) throw Error(data?.error||'자료를 읽지 못했습니다. 로그인과 연결 상태를 확인하세요.')
        return data
    }
    function apply(next:ReviewCollection) {
        const rows=arrange(next.assets,script,selection.style,selection.length)
        setCollection(next);setCuts(rows);setActive(0);setApplied(signature)
    }
    function search() {
        void run('작품과 공개 자료 검색 중',async signal=>{
            setRefs([])
            let next:ReviewCollection
            try {next=await get('/api/std/screen-review?title='+encodeURIComponent(title.trim()),signal)}
            catch(e) {
                if (!signal.aborted) await references(signal).catch(()=>{})
                throw e
            }
            signal.throwIfAborted()
            if (next.source===collection.source) next.assets.push(...assets.filter(a=>!a.source))
            apply(next)
            if (!next.assets.some(a=>a.kind==='video')) await references(signal).catch(()=>{})
        })
    }
    async function references(signal:AbortSignal) {
        const q=title.trim()+' 공식 예고편'
        const data=await get('/api/std/topic-youtube?q='+encodeURIComponent(q),signal)
        const norm=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
        setRefs(data.videos.filter((v:TopicYoutubeVideo)=>norm(v.title).includes(norm(title)) && /예고편|티저|선공개|클립|trailer|teaser/i.test(v.title)).slice(0,6))
    }
    function choose(i:number) {setPlaying(false);setActive(i)}
    function patch(update:Partial<ReviewCut>) {
        setPlaying(false)
        setCuts(cuts.map((c,i)=>i===active?{...c,...update,reason:'직접 편집'}:c))
    }
    function move(to:number) {
        const next=cuts.slice()
        next.splice(active,1);next.splice(to,0,current)
        setCuts(next);choose(to)
    }
    const exportVideo=()=>void run('영상 출력 중',async signal=>{
        setProgress(0)
        const {renderReview}=await import('@/lib/screenReviewExport')
        const blob=await renderReview(assets,cuts,captions,signal,setProgress)
        signal.throwIfAborted()
        download(blob,filename+(blob.type==='video/mp4'?'.mp4':'.webm'))
    })
    return <section className="space-y-5 text-gray-100" aria-label="드라마·영화 리뷰 편집">
        <fieldset disabled={!!busy} className="space-y-4 rounded-2xl border border-white/15 bg-slate-900 p-5">
            <label className="block font-semibold" htmlFor="review-title">작품 제목</label>
            <div className="flex flex-wrap gap-3">
                <input id="review-title" className={input+' min-w-48 flex-1'} value={title} maxLength={100} placeholder="예) 폭싹 속았수다" onChange={e=>{setTitle(e.target.value);setRefs([])}} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&title.trim()){e.preventDefault();search()}}}/>
                <button className={button} disabled={!title.trim()} onClick={search}>자료 수집 및 가편집</button>
            </div>
            <p className="text-xs leading-5 text-gray-400">넷플릭스 · 디즈니+ · 프라임 비디오 등에서 작품을 찾습니다. 수동 가편집을 다시 시작하면 기존 컷이 교체됩니다.</p>
            <ScreenReviewProduction localVideos={assets.filter(a=>!a.source && a.kind==='video' && a.reviewTitle===title.trim())} title={title} selection={selection} headers={headers} run={run} status={setBusy}/>
            <details><summary className="cursor-pointer text-sm text-teal-200">수동 편집용 대본 연결 · 선택 {script && ' · '+script.length+'자'}</summary>
                <div className="mt-4 space-y-3">
                    <button className={button} onClick={()=>void run('프로젝트 목록 조회 중',async signal=>setProjects((await get('/api/std/projects',signal)).projects))}>AIR Studio 대본 불러오기</button>
                    {projects && <select className={input} aria-label="대본 프로젝트" value="" onChange={e=>{
                        const id=e.target.value
                        if(id) void run('대본 조회 중',async signal=>{
                            const data=await get('/api/std/projects/'+encodeURIComponent(id),signal)
                            const text=data.project?.project_payload?.original_worker_script
                            if(typeof text!=='string'||!text.trim()) throw Error('저장된 원본 대본이 없습니다. 아래에 직접 붙여 넣으세요.')
                            setScript(text)
                        })
                    }}><option value="">프로젝트 선택 · 현재 입력 대본 교체</option>{projects.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select>}
                    <textarea aria-label="리뷰 대본" className={input} rows={6} value={script} placeholder="대본을 붙여 넣으세요. 문장과 줄바꿈에 따라 컷을 나누고 회차 소개 및 영상 제목과 비교합니다." onChange={e=>setScript(e.target.value)}/>
                    <p className="text-xs text-gray-400">대본이 있으면 문장 길이로 시간을 추정합니다. 불러온 원본은 변경되지 않습니다.</p>
                </div>
            </details>
            <label className="block text-sm">직접 자료 추가 · 이미지 또는 영상 {name && ' · '+name}
                <input className="mt-2 block max-w-full text-xs" type="file" disabled={!title.trim()} multiple accept="image/jpeg,image/webp,image/png,video/mp4,video/webm" onChange={e=>{
                    const files=Array.from(e.target.files||[]);e.target.value=''
                    if(!files.length)return
                    void run('파일 확인 중',async signal=>{
                        const extra:ReviewAsset[]=[]
                        for(const file of files){
                            const a=await localAsset(file)
                            if(signal.aborted) {URL.revokeObjectURL(a.url);return}
                            local.current.push(a.url);extra.push({...a,reviewTitle:title.trim()})
                        }
                        if (assets.length) setCollection({...collection,assets:[...assets,...extra]})
                        else apply({...empty,name:title.trim(),assets:extra})
                    })
                }}/>
            </label>
        </fieldset>
        {busy && <div role="status" className="flex items-center gap-4 text-teal-200">{busy} {busy==='영상 출력 중'&&progress+'%'}<button className={button} onClick={()=>operation.current?.abort()}>취소</button></div>}
        {error&&<p role="alert" className="text-amber-300">{error}</p>}
        {!!refs.length && <details open><summary>관련 YouTube 자료 · 원본 링크로 확인</summary>
            <p className="my-2 text-xs">재생 링크는 내보내기에 포함되지 않습니다. 이용 가능한 파일을 직접 추가할 수 있습니다.</p>
            {refs.map(v=><a className="block py-1 text-sm text-teal-200 underline" href={v.url} key={v.id} target="_blank" rel="noreferrer">{v.channel} · {v.title}</a>)}
        </details>}
        {current && <fieldset disabled={!!busy} className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div><h2 className="text-xl font-bold">{name}</h2>
                    <p className="text-sm text-gray-400">이미지 {assets.length-videos}개 · 영상 {videos}개 · {cuts.length}컷 · {clock(duration)}</p></div>
                <button className={button} onClick={()=>void run('배치 중',async()=>apply(collection))}>대본과 설정으로 다시 배치</button>
            </div>
            {collection.source && <a href={collection.source} target="_blank" rel="noreferrer" className="block text-sm text-teal-200 underline">작품 정보와 출처 확인 ↗</a>}
            {applied!==signature && <p className="text-amber-300">변경한 설정이나 대본을 적용하려면 다시 배치하세요. 직접 편집한 컷도 교체됩니다.</p>}
            {(!videos||!assets.some(a=>a.kind==='image')||cuts.some(c=>c.reason==='스틸 재사용')||(!script && duration<selection.length*60))&&
                <p className="text-sm text-amber-200">자료가 한정되어 일부 화면이 반복되거나 목표보다 짧을 수 있습니다. 직접 자료를 추가하거나 구간을 조절하세요.</p>}
            <div className="grid gap-4 md:grid-cols-[1.55fr_1fr]">
                <div className="min-w-0 space-y-3">
                    <Preview key={active+'-'+asset.url} cut={current} captions={captions} asset={asset} playing={playing} stop={()=>setPlaying(false)} advance={()=>{
                        if(active+1<cuts.length)setActive(active+1)
                        else {setPlaying(false);setActive(0)}
                    }}/>
                    <div className="flex flex-wrap items-center gap-2">
                        <button className={button} disabled={invalid} onClick={()=>setPlaying(!playing)}>{playing?'정지':'여기부터 재생'}</button>
                        <button className={button} disabled={!active} onClick={()=>move(active-1)}>앞으로</button>
                        <button className={button} disabled={active===cuts.length-1} onClick={()=>move(active+1)}>뒤로</button>
                        <button className={button} disabled={cuts.length>=600} onClick={()=>{const next=cuts.slice();next.splice(active+1,0,{...current,text:'',reason:'직접 추가'});setCuts(next);choose(active+1)}}>컷 추가</button>
                        <button className={button} disabled={cuts.length===1} onClick={()=>{setCuts(cuts.filter((_,i)=>i!==active));choose(Math.min(active,cuts.length-2))}}>삭제</button>
                    </div>
                    <div className="flex items-center gap-4 text-sm">
                        {asset.kind==='video'&&<label>시작(초)<input className={input} type="number" min="0" step=".1" max={asset.duration-current.seconds} value={current.start} onChange={e=>patch({start:Number(e.target.value)})}/></label>}
                        <label>길이(초)<input className={input} type="number" min="1" max="15" value={current.seconds} onChange={e=>patch({seconds:Number(e.target.value)})}/></label>
                        <div className="min-w-0"><p className="truncate">{asset.label}</p><small className="text-teal-200">{current.reason}</small></div>
                    </div>
                    {asset.kind==='video'&&<input type="range" aria-label="클립 시작점" className="w-full accent-teal-300" min="0" max={Math.max(0,asset.duration-current.seconds)} step=".1" value={current.start} onChange={e=>patch({start:Number(e.target.value)})}/>}
                    <textarea aria-label="컷 자막" className={input} value={current.text} maxLength={56} placeholder="이 컷의 자막" onChange={e=>patch({text:e.target.value.replace(/\n/g,' ')})}/>
                </div>
                <div className="max-h-[520px] space-y-2 overflow-y-auto rounded-xl bg-black/25 p-2" aria-label="편집 순서">
                    {cuts.map((c,i)=><button key={i} aria-current={active===i} onClick={()=>choose(i)} className={'block w-full rounded-lg border p-3 text-left text-sm '+(i===active?'border-teal-300 bg-teal-400/10':'border-transparent bg-white/5')}>
                        <span className="text-xs text-teal-200">{i+1} · {assets[c.asset].kind==='video'?'영상 '+c.start.toFixed(1)+'초부터':'이미지'} · {c.seconds}초 {!validCut(c,assets[c.asset])&&' · 구간 확인'}</span>
                        <span className="mt-1 block">{c.text||assets[c.asset].label}</span>
                    </button>)}
                </div>
            </div>
            <h3 className="font-semibold">자료 선택 · {active+1}번 컷 교체</h3>
            <div className="grid max-h-80 grid-cols-2 gap-3 overflow-auto sm:grid-cols-4">
                {assets.map((a,i)=><button key={i} title={a.description} aria-pressed={current.asset===i} className="overflow-hidden rounded-xl border border-white/10 text-left aria-pressed:border-teal-300" onClick={()=>patch({asset:i,start:0,seconds:a.duration?Math.min(current.seconds,Math.floor(a.duration)):current.seconds})}>
                    {a.poster||a.kind==='image'?<img loading="lazy" className="aspect-video w-full object-cover" src={a.poster||a.url} alt=""/>:<video muted preload="metadata" src={a.url} className="aspect-video w-full"/>}
                    <span className="block truncate p-2 text-xs">{a.kind==='video'?'▶ '+Math.floor(a.duration)+'초 · ':''}{a.label}</span>
                </button>)}
            </div>
            <div className="space-y-3 rounded-xl border border-white/15 p-4 text-sm">
                <label className="block"><input type="checkbox" checked={captions} onChange={e=>setCaptions(e.target.checked)}/> 대본 자막 표시</label>
                <label className="block"><input type="checkbox" checked={rights} onChange={e=>setRights(e.target.checked)}/> 선택한 이미지와 영상의 이용 근거를 확인했습니다.</label>
                <p className="text-xs leading-5 text-gray-400">공개 자료도 재사용 허락이 필요할 수 있습니다. 출처가 표시된 무음 영상으로 저장합니다. 작업은 이 탭에서만 유지됩니다.</p>
                {invalid&&<p role="alert">컷 길이(1~15초)와 영상 끝 시간을 확인하세요.</p>}
                <div className="flex flex-wrap gap-3">
                    <button disabled={invalid||!rights} className={primary} onClick={exportVideo}>무음 영상 저장 · 1080p</button>
                    <button className={button} disabled={invalid} onClick={()=>download(new Blob([JSON.stringify(editList(name,assets,cuts),null,2)],{type:'application/json'}),filename+'.json')}>편집표와 출처 저장</button>
                </div>
            </div>
        </fieldset>}
    </section>
}
