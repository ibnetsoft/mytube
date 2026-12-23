'use client'
import { useCallback, useEffect, useState } from 'react'
import { denyPollingSession, pollingSessionAllowed, startVisiblePolling } from '@/lib/stdVisiblePolling'
import { modelNames, modelLabels, speakerFor, type Actor } from '@/lib/stdBlenderCast'

type Job={id:string;scene_number:number;status:string;title:string;error?:string;file_url?:string;sha256?:string;asset_id?:string;storyboard?:{intent:string;fps:number;shots:{start:number;action:string}[]};review_url?:string;review_sha256?:string;capture?:{channels:number;motion:number;credits:string};cinema?:boolean;exchanges?:number;physics?:{engine:string;checked:number;inspect:number[]};actors?:(Actor&{moves:string[];speaking_frames:number;korean_lines?:number})[]}
function Candidate({job,headers,busy,onApply}:{job:Job;headers:Record<string,string>;busy:boolean;onApply:()=>void}) {
    const [url,setUrl]=useState(''),[played,setPlayed]=useState(false),[checked,setChecked]=useState(false),[error,setError]=useState('')
    const headerKey=JSON.stringify(headers)
    useEffect(()=>{
        const abort=new AbortController();let local='';setPlayed(false);setChecked(false);setUrl('');setError('')
        void(async()=>{try{
            const r=await fetch(job.review_url||job.file_url!,{headers:JSON.parse(headerKey),signal:abort.signal,cache:'no-store'})
            if(!r.ok)throw Error('영상 파일을 불러오지 못했습니다.')
            const bytes=await r.arrayBuffer(),sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
            if(sha!==(job.review_sha256||job.sha256))throw Error('영상 파일 검증값이 일치하지 않습니다.')
            if(!abort.signal.aborted){local=URL.createObjectURL(new Blob([bytes],{type:'video/mp4'}));setUrl(local)}
        }catch(e:any){if(!abort.signal.aborted)setError(e.message)}})()
        return()=>{abort.abort();if(local)URL.revokeObjectURL(local)}
    },[job.file_url,job.sha256,job.review_url,job.review_sha256,headerKey])
    return <div className="space-y-2">{url&&<><video controls playsInline src={url} onEnded={()=>setPlayed(true)} className="max-h-80 w-full rounded"/><a href={url} download={`blender-scene-${job.scene_number}.mp4`} className="text-sky-300 underline">영상 다운로드</a></>}{error&&<p role="alert">{error}</p>}
        {job.status==='needs_review'&&<><label className="block text-xs"><input type="checkbox" disabled={!played} checked={checked} onChange={e=>setChecked(e.target.checked)}/> 전체 영상을 재생하고 장면 내용과 움직임을 확인했습니다.</label><button type="button" disabled={busy||!played||!checked} onClick={onApply} className="rounded bg-cyan-700 px-3 py-2 disabled:opacity-40">검수한 영상을 장면에 적용</button></>}
    </div>
}
export default function StdBlenderSceneGeneration({projectId,scenes,subtitles=[],headers,onSceneReady}:{projectId:string;scenes:any[];subtitles?:any[];headers:Record<string,string>;onSceneReady?:(job:Job)=>void}) {
    const [open,setOpen]=useState(false),[data,setData]=useState<any>(null),[busy,setBusy]=useState(false),[error,setError]=useState('')
    const [number,setNumber]=useState(Number(scenes[0]?.scene_number)||1),[template,setTemplate]=useState('script_3d'),[title,setTitle]=useState(''),[facts,setFacts]=useState(''),[motion,setMotion]=useState('hold'),[director,setDirector]=useState(false),[bars,setBars]=useState('')
    const [note,setNote]=useState(''),[count,setCount]=useState(1)
    const [acting,setActing]=useState(false),[narrate,setNarrate]=useState(false),[custom,setCustom]=useState<Actor[]|null>(null)
    const [cinema,setCinema]=useState(true),[duel,setDuel]=useState(false),[physical,setPhysical]=useState(true)
    const story=template==='script_3d'
    const index=scenes.findIndex(s=>Number(s.scene_number)===number)
    const range=index<0?[]:scenes.slice(index,index+Math.min(8,count))
    const known:Actor[]=data?.cast||[]
    const names=Array.from(new Set(subtitles.filter(r=>range.some(s=>Number(s.scene_number)===Number(r.scene_number??r.scene??r.sceneNumber))).map(speakerFor).filter(Boolean)))
    const reserved=known.filter(a=>names.includes(a.role))
    const free=modelNames.filter(m=>!reserved.some(a=>a.model===m))
        .sort((a,b)=>Number(known.some(k=>k.model===a))-Number(known.some(k=>k.model===b)))
    const defaults:Actor[]=names.length?names.slice(0,3).map(role=>known.find(a=>a.role===role)||{role,model:free.shift()!}):[known[0]||{role:'주인공',model:'mei_casual'}]
    const cast=custom||defaults
    const scan=cast.some(a=>a.model==='jun_scan')
    const [capture,setCapture]=useState(true)
    const edit=(i:number,patch:Partial<Actor>)=>setCustom(cast.map((a,k)=>i===k?{...a,...patch}:a))
    const endpoint=`/api/std/projects/${projectId}/blender-scene`,headerKey=JSON.stringify(headers)
    const read=useCallback(async(signal?:AbortSignal)=>{
        const session=JSON.parse(headerKey)
        if(!pollingSessionAllowed(session))throw denyPollingSession(session)
        const r=await fetch(endpoint,{headers:session,signal,cache:'no-store'})
        if(r.status===401)throw denyPollingSession(session)
        const j=await r.json()
        if(!r.ok)throw Error(j.error||'블렌더 제작 상태를 읽을 수 없습니다.')
        if(!signal?.aborted)setData(j)
        return j
    },[endpoint,headerKey])
    useEffect(()=>{if(!open)return;return startVisiblePolling(async signal=>{try{const j=await read(signal);return j.jobs.some((v:Job)=>['queued','processing'].includes(v.status))?5000:20000}catch(e:any){if(!signal.aborted)setError(e.message);throw e}},5000)},[open,read])
    async function request(body:any) {
        setBusy(true);setError('')
        try {
            const requests=body.action==='generate'&&story?range.map(s=>({...body,scene_number:Number(s.scene_number)})):[body]
            for(const item of requests){
                const r=await fetch(endpoint,{method:'POST',headers:{...JSON.parse(headerKey),'Content-Type':'application/json'},body:JSON.stringify(item)}),j=await r.json()
                if(!r.ok)throw Error((item.scene_number?`${item.scene_number}번 장면 · `:'')+(j.error||'제작 요청을 처리하지 못했습니다.'))
                if(body.action==='apply'&&j.job.status==='completed')onSceneReady?.(j.job)
            }
            await read()
        }catch(e:any){setError(e.message);await read().catch(()=>{})}finally{setBusy(false)}
    }
    const jobs=(data?.jobs||[]).filter((j:Job)=>j.scene_number===number)
    const pending=(data?.jobs||[]).filter((j:Job)=>['queued','processing','needs_review'].includes(j.status)&&j.scene_number!==number)
    return <details className="rounded-xl border border-sky-500/30 bg-[#141b25] p-4 text-white" onToggle={e=>setOpen(e.currentTarget.open)}><summary className="cursor-pointer font-semibold text-sky-200">블렌더 · 대본 3D 연출과 제품·그래프 영상</summary>{open&&<div className="mt-4 space-y-3 text-sm">
        <p className="text-xs text-gray-300">{story?'아스트라 6.3이 저장된 대본과 앞뒤 장면을 읽고 블렌더로 배경·동작·카메라를 연출합니다. 확정 음성이 있는 장면당 최대 60초의 스타일화된 3D 애니메이션을 제작합니다.':'제품 소개는 업로드한 원본 이미지를 사용합니다. 그래프 수치는 직접 입력합니다. 장면당 최대 15초입니다.'} 기존 음성·자막은 유지되며 검수한 영상만 적용됩니다.</p>
        <p role="status" className="text-xs">{data?.worker_online?'제작 워커 연결됨':'제작 워커 연결 대기'}{data?.director_ready?' · 아스트라 6.3 연출 사용 가능':data?.worker_online?' · 아스트라 6.3 연결 대기':''}</p>
        <fieldset disabled={busy||data?.editable!==true} className="space-y-3">
            <label className="block">영상 종류 <select value={template} onChange={e=>{setTemplate(e.target.value);setCount(1)}} className="max-w-full rounded bg-slate-800 p-2"><option value="script_3d">일반 영상 · 대본 3D 연출</option><option value="product_card">제품 이미지 + 특징 소개</option><option value="bar_chart">수치 비교 막대 그래프</option></select></label>
            <label className="block">장면 <select value={number} onChange={e=>{setNumber(Number(e.target.value));setCount(1);setNote('')}} className="max-w-full rounded bg-slate-800 p-2">{scenes.map(s=><option key={s.id||s.scene_number} value={s.scene_number}>{s.scene_number} · {s.scene_title||'장면'}</option>)}</select></label>
            {story?<><label className="block">제작 범위 <select value={count} onChange={e=>setCount(Number(e.target.value))} className="max-w-full rounded bg-slate-800 p-2">{scenes.slice(index,index+8).map((s,i)=><option key={s.scene_number} value={i+1}>{i?`${s.scene_number}번까지 · 총 ${i+1}개 장면`:'이 장면만'}</option>)}</select></label>
                <label className="block rounded bg-sky-950 p-3"><input type="checkbox" checked={acting} onChange={e=>setActing(e.target.checked)}/> 인물 연기 · 배역 고정과 립싱크</label>
                {acting&&<div className="space-y-3 rounded border border-sky-300/30 p-3">
                    <label className="block"><input type="checkbox" checked={cinema||duel||scan} disabled={duel||scan} onChange={e=>setCinema(e.target.checked)}/> 영화 조명 · 얼굴 디테일 · 한국어 발음 정렬</label>
                    {(cinema||duel||scan)&&<div className="space-y-1">
                        <label className="block"><input type="checkbox" checked={physical||scan} disabled={scan} onChange={e=>setPhysical(e.target.checked)}/> 머리카락·의상 물리와 피부 광원 효과</label>
                        {(physical||scan)&&<label className="block"><input type="checkbox" checked={capture||scan} disabled={scan} onChange={e=>setCapture(e.target.checked)}/> 정밀 얼굴 연기 · 격투 모션 캡처</label>}
                        {scan?<p className="text-xs text-sky-200">준은 4K 머리 스캔을 적용한 배역입니다. 게시할 때 결과에 표시되는 스캔 출처를 포함해 주세요.</p>:<p className="text-xs text-slate-300">4K 얼굴 스캔은 새 배역에서 ‘준’을 선택하세요. 정밀 연기를 켜면 2인 격투에서 실제 잽·스트레이트·앞차기 기록을 사용합니다.</p>}
                        {physical&&<p className="text-xs text-slate-300">움직임에 따라 머리카락과 옷자락이 흔들립니다. 2인 격투에서는 타격 시점의 표면 접촉도 보정합니다. 렌더링 시간이 늘어날 수 있습니다.</p>}
                    </div>}
                    <p className="text-xs text-slate-300">한국어 대사는 녹음과 자막을 자모 단위로 맞춥니다. 혼합 언어나 정렬이 어려운 대사는 음성 분석을 사용합니다.</p>
                    <label className="block"><input type="checkbox" checked={duel} disabled={!duel&&cast.length!==2} onChange={e=>{setDuel(e.target.checked);if(e.target.checked)setCustom(cast)}}/> 2인 격투 안무</label>
                    <p className="text-xs text-slate-300">{duel?'1초 이상 장면에서 두 인물의 공방을 연출합니다. 예) 주인공이 잽을 날리고 상대가 막은 뒤 앞차기로 반격한다.':'격투는 배역을 2명으로 맞추면 선택할 수 있습니다.'}</p>
                    <p className="text-xs text-slate-300">실사풍 3D 인물 최대 3명이 선택한 장면마다 출연합니다. 대사 화자 이름과 배역을 맞춰 주세요. 같은 프로젝트의 같은 배역은 모델과 의상을 유지합니다.</p>
                    {cast.map((actor,i)=><div key={i} className="flex flex-wrap gap-2">
                        <input aria-label={`배역 ${i+1}`} className="w-32 max-w-full rounded bg-slate-800 p-2" value={actor.role} maxLength={64} list="actor-names" onChange={e=>edit(i,{role:e.target.value,model:known.find(a=>a.role===e.target.value)?.model||actor.model})}/>
                        <select aria-label={`인물 모델 ${i+1}`} className="max-w-full rounded bg-slate-800 p-2" value={actor.model} disabled={known.some(a=>a.role===actor.role&&a.model===actor.model)} onChange={e=>edit(i,{model:e.target.value as Actor['model']})}>
                            {modelNames.map(m=><option key={m} value={m}>{modelLabels[m]}</option>)}
                        </select>
                        {!duel&&cast.length>1&&<button type="button" className="px-1 text-xs" onClick={()=>setCustom(cast.filter((_,k)=>k!==i))}>배역 빼기</button>}
                    </div>)}
                    <datalist id="actor-names">{Array.from(new Set([...names,...known.map(a=>a.role)])).map(n=><option key={n} value={n}/>)}</datalist>
                    {!duel&&cast.length<3&&<button type="button" className="text-sky-200" onClick={()=>setCustom([...cast,{role:'',model:free.find(m=>!cast.some(a=>a.model===m))||modelNames.find(m=>!cast.some(a=>a.model===m))!}])}>＋ 배역 추가</button>}
                    <label className="block text-xs"><input type="checkbox" checked={narrate} onChange={e=>setNarrate(e.target.checked)}/> 내레이션도 첫 번째 배역이 말하도록 설정</label>
                    <p className="text-xs text-slate-300">확정 음성에서 화자별 입 모양을 추출합니다. 추가 연출 요청에 달리기, 점프, 몸 낮추기, 피하기, 펀치, 발차기 등의 순서를 적을 수 있습니다.</p>
                </div>}
                {range.map(s=><p key={s.scene_number} className="max-h-24 overflow-auto whitespace-pre-wrap break-words rounded bg-black/20 p-3 text-xs text-gray-200">{s.scene_number}번 · {s.scene_text||s.scene_title||'확정 자막에서 대본을 읽습니다.'}</p>)}
                <label className="block">추가 연출 요청 (선택)<textarea value={note} maxLength={500} rows={2} onChange={e=>setNote(e.target.value)} placeholder="예) 해 질 무렵, 주인공을 따라가다 문 앞에서 멈추는 순간을 가까이 보여 줘." className="mt-1 block w-full rounded bg-slate-800 p-2"/></label>
                <p className="text-xs text-slate-300">장면마다 아스트라를 호출합니다. 각 장면의 결과를 재생한 뒤 적용해 주세요.</p>
            </>:<>
            <label className="block">제목<input value={title} maxLength={60} onChange={e=>setTitle(e.target.value)} className="mt-1 block w-full rounded bg-slate-800 p-2"/></label>
            <label className="block">확인된 특징·설명 (한 줄에 하나)<textarea value={facts} maxLength={2000} rows={3} onChange={e=>setFacts(e.target.value)} className="mt-1 block w-full rounded bg-slate-800 p-2"/></label>
            {template==='bar_chart'&&<label className="block">항목과 수치 (한 줄에 ‘항목 = 숫자’)<textarea value={bars} rows={4} placeholder={'항목 A = 10\n항목 B = 20'} onChange={e=>setBars(e.target.value)} className="mt-1 block w-full rounded bg-slate-800 p-2"/></label>}
            <label className="block">카메라 <select value={motion} onChange={e=>setMotion(e.target.value)} className="rounded bg-slate-800 p-2"><option value="hold">고정</option><option value="push_in">천천히 가까이</option></select></label>
            <label className="block text-xs"><input type="checkbox" checked={director} disabled={!data?.director_ready&&!director} onChange={e=>setDirector(e.target.checked)}/> 아스트라 6.3으로 특징과 강조색 선택</label>
            </>}
            <button type="button" disabled={!data?.worker_online||(story?(!data?.director_ready||!range.length):((director&&!data?.director_ready)||!title.trim()||!facts.trim()))||jobs.some((j:Job)=>['queued','processing'].includes(j.status))} onClick={()=>{
                if(story){void request({action:'generate',scene_number:number,settings:{template,director:true,note,...(acting?{cast,narrate,cinema:scan||cinema||duel,duel,physical:scan||(physical&&(cinema||duel)),capture:scan||(capture&&physical&&(cinema||duel))}:{})}});return}
                const values=template==='bar_chart'?bars.split('\n').filter(s=>s.trim()).map(s=>{const i=s.lastIndexOf('=');return {label:i>0?s.slice(0,i).trim():'',value:Number(i>0?s.slice(i+1).replaceAll(',',''):NaN)}}):[]
                void request({action:'generate',scene_number:number,settings:{template,title,facts,motion,director,bars:values}})
            }} className="rounded bg-sky-700 px-4 py-2 disabled:opacity-40">{story?`대본으로 ${range.length}개 장면 제작`:'장면 영상 제작'}</button>
        </fieldset>
        {pending.length>0&&<div className="flex flex-wrap gap-2">{pending.map((j:Job)=><button key={j.id} type="button" disabled={busy} className="rounded bg-slate-700 p-2 text-xs" onClick={()=>{setNumber(j.scene_number);setCount(1);setNote('')}}>{j.scene_number}번 · {j.status==='needs_review'?'검수':j.status==='processing'?'제작 중':'대기'}</button>)}</div>}
        {error&&<p role="alert" className="text-rose-200">{error}</p>}
        {jobs.slice(0,5).map((job:Job)=><div key={job.id} className="space-y-2 rounded border border-white/10 p-3"><p>{job.title} · {({queued:'제작 대기',processing:'장면 제작 중',needs_review:'영상 검수 필요',completed:'장면 적용 완료',failed:'제작 확인 필요',cancelled:'취소됨'} as Record<string,string>)[job.status]}</p>{job.error&&<p role="alert" className="text-xs text-rose-200">{job.error}</p>}
            {job.storyboard&&<div className="space-y-1 text-xs text-sky-100"><p>아스트라 6.3 · {job.storyboard.intent}</p>{job.storyboard.shots.map(s=><p key={s.start}>{((s.start-1)/job.storyboard!.fps).toFixed(2)}초 · {s.action}</p>)}</div>}
            {job.cinema&&<p className="text-xs">영화 조명 · 얼굴 디테일 적용{job.exchanges?` · 격투 공방 ${job.exchanges}회`:''}</p>}
            {job.capture&&<div className="text-xs text-sky-100">얼굴 제어 {job.capture.channels}채널{job.capture.motion>0&&` · 격투 모션 캡처 ${job.capture.motion}프레임`}
                {job.capture.credits&&<p className="mt-1 select-text break-words text-slate-300">게시용 출처 · {job.capture.credits}</p>}
            </div>}
            {job.physics&&<p className="text-xs text-sky-100">{job.physics.engine} · 머리카락과 의상 물리 적용{job.physics.checked>0&&` · 접촉·회피 검사 ${job.physics.checked}회`}</p>}
            {job.physics?.inspect?.length?<p className="text-xs text-amber-200">손발의 간격이나 겹침을 확인해 주세요. {job.physics.inspect.map(f=>((f-1)/24).toFixed(2)+'초').join(', ')}</p>:null}
            {job.actors?.map(a=><p key={a.role} className="text-xs">{a.role} · {modelLabels[a.model]} · {a.speaking_frames?`립싱크 ${a.speaking_frames}프레임`:'대사 없음'}{a.korean_lines?` · 한국어 발음 정렬 ${a.korean_lines}개 구간`:''}</p>)}
            {job.review_url&&<p className="text-xs text-amber-200">소리를 켜고 입 모양을 확인해 주세요. 검수본에는 음성이 들어 있으며 최종 편집은 기존 확정 음성을 사용합니다.</p>}
            {job.file_url&&<Candidate job={job} headers={headers} busy={busy} onApply={()=>void request({action:'apply',job_id:job.id,sha256:job.sha256,review_sha256:job.review_sha256,actual_playback_reviewed:true})}/>}
            {['queued','processing','needs_review'].includes(job.status)&&<button disabled={busy} type="button" onClick={()=>void request({action:'cancel',job_id:job.id})}>작업 취소</button>}
            {job.status==='failed'&&<button disabled={busy} type="button" onClick={()=>void request({action:'retry',job_id:job.id})}>같은 설정으로 다시 제작</button>}
        </div>)}
    </div>}</details>
}
