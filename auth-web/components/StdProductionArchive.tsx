'use client'
import { useEffect, useId, useMemo, useState } from 'react'
import { productionArchiveRef, productionAssetUrl, productionAttachmentUrl, productionRecordIsCurrent, validProductionArchive,
    type ArchiveSound, type ProductionArchive, type ProductionArchiveRef, type ProductionSceneRecord } from '@/lib/stdProductionArchive'

const requests = new Map<string, Promise<ProductionArchive>>()
async function loadArchive(projectId: string, ref: ProductionArchiveRef, headers: Record<string,string>) {
    const key = `${projectId}:${ref.asset_id}:${ref.sha256}:${JSON.stringify(headers)}`
    if (!requests.has(key)) {
        const promise = (async () => {
            const response = await fetch(productionAssetUrl(projectId, ref.asset_id)!, { headers })
            if (!response.ok) throw Error('제작 기록을 불러오지 못했습니다. 다시 시도해 주세요.')
            const bytes = await response.arrayBuffer()
            if (bytes.byteLength > 30_000_000) throw Error('제작 기록이 너무 큽니다. 원본 묶음을 내려받아 주세요.')
            const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), v=>v.toString(16).padStart(2,'0')).join('')
            if (hash !== ref.sha256) throw Error('저장된 제작 기록의 파일이 일치하지 않습니다.')
            const value = JSON.parse(new TextDecoder().decode(bytes))
            if (!validProductionArchive(value, projectId)) throw Error('이 프로젝트의 제작 기록 형식이 일치하지 않습니다.')
            return value
        })()
        requests.set(key, promise)
        promise.catch(()=>requests.delete(key))
    }
    return requests.get(key)!
}
function Raw({title, value}: {title: string; value: unknown}) {
    if (value == null) return null
    return <details className="rounded border border-white/10 bg-black/10 p-2">
        <summary className="cursor-pointer text-xs font-semibold text-slate-300">{title}</summary>
        <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words text-[11px] leading-5 text-slate-300">{typeof value === 'string' ? value : JSON.stringify(value, null, 2)}</pre>
    </details>
}
function Attachments({links=[]}:{links?:{label:string;url:string}[]}) {
    const allowed=links.filter(l=>productionAttachmentUrl(l.url))
    if(!allowed.length)return null
    return <details className="rounded border border-white/10 p-2"><summary className="cursor-pointer text-xs font-semibold text-cyan-200">편집 파일·검수 자료·원본 연결 {allowed.length}개</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">{allowed.map(l=><a key={l.url} href={productionAttachmentUrl(l.url)!} target="_blank" rel="noreferrer" className="break-words text-xs text-cyan-200 underline">{l.label}</a>)}</div></details>
}
function Sound({sound, library, projectId, headers}: {sound: ArchiveSound; library: ArchiveSound[]; projectId: string; headers: Record<string,string>}) {
    const [url,setUrl]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('')
    const source = sound.asset_id ? sound : library.find(s=>s.key===sound.sound_key)
    const assetUrl=productionAssetUrl(projectId,source?.asset_id)
    useEffect(()=>()=>{if(url)URL.revokeObjectURL(url)},[url])
    const listen=async()=>{
        if(!assetUrl)return
        setBusy(true);setError('')
        try {
            const r=await fetch(assetUrl,{headers});if(!r.ok)throw Error('효과음 파일을 불러오지 못했습니다.')
            const b=await r.blob();if(!b.type.startsWith('audio/'))throw Error('효과음 파일 형식이 일치하지 않습니다.')
            setUrl(URL.createObjectURL(b))
        }catch(e){setError(e instanceof Error?e.message:'효과음 로딩 실패')}
        finally{setBusy(false)}
    }
    return <article className="space-y-2 rounded-lg border border-white/10 bg-black/15 p-3">
        <div className="flex flex-wrap items-center gap-2 text-xs"><strong>{sound.name||sound.key}</strong>
            <span className={sound.status==='included_in_final_v4'?'text-emerald-300':'text-amber-200'}>{sound.status==='included_in_final_v4'?'최종 v4 적용':source?.asset_id?'이전 버전 생성 소스':'이전 생성 계획'}</span>
            {sound.model&&<span className="text-slate-400">{sound.model}</span>}
        </div>
        {sound.prompt&&<div><div className="mb-1 text-[11px] text-slate-400">생성 프롬프트 원문</div><p className="select-text whitespace-pre-wrap break-words rounded bg-black/25 p-2 text-xs leading-5 text-slate-200">{sound.prompt}</p></div>}
        <Raw title="생성 설정 · 배치 시간 · 음량" value={{parameters:sound.parameters,cue:sound.cue,placement:sound.placement}}/>
        {url?<audio controls preload="metadata" src={url} className="h-9 w-full"/>:assetUrl&&<button type="button" disabled={busy} onClick={()=>void listen()} className="rounded border border-cyan-500/30 px-2 py-1 text-xs text-cyan-200">{busy?'불러오는 중…':'효과음 듣기'}</button>}
        {error&&<p role="alert" className="text-xs text-amber-300">{error}</p>}
    </article>
}
function SceneRecord({record,archive,projectId,headers,clip}: {record:ProductionSceneRecord;archive:ProductionArchive;projectId:string;headers:Record<string,string>;clip:any}) {
    const [tab,setTab]=useState('direction')
    const tabs=[['direction','AE 지침·연출'],['sound','효과음·생성 프롬프트'],['transition','화면전환·카메라'],['history','수정 이력·원본']]
    return <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-xs"><strong>씬 {record.number} · {record.title}</strong><span className="text-cyan-300">최종본 {record.final_clock.start.toFixed(2)}–{record.final_clock.end.toFixed(2)}초 · {record.final_clock.frames}프레임</span></div>
        {!productionRecordIsCurrent(record,clip)&&<p className="text-xs text-amber-200">저장 당시 소스의 기록입니다. 현재 미리보기가 바뀌었으면 이 기록과 구분해 확인하세요.</p>}
        <div className="flex flex-wrap gap-1" role="group" aria-label="제작 기록 분류">{tabs.map(([key,label])=><button key={key} type="button" aria-pressed={tab===key} onClick={()=>setTab(key)} className={`rounded px-2 py-1.5 text-xs ${tab===key?'bg-indigo-500/30 text-indigo-100':'bg-white/5 text-slate-400'}`}>{label}</button>)}</div>
        {tab==='direction'&&<div className="space-y-2">
            {record.purpose&&<p className="whitespace-pre-wrap text-xs leading-5 text-slate-200">{record.purpose}</p>}
            {record.applied_effects.length>0&&<p className="text-xs text-emerald-200">연결된 결과: {record.applied_effects.join(' · ')}</p>}
            <Raw title="저장된 AE 연출 지침 · 배우 연기 · 포인트 문구 · 패널" value={record.directing}/>
            <Raw title="원화·영상 생성 프롬프트" value={record.prompts}/>
            <Raw title="확정 대사 · 성우 · 최종 시간표" value={record.dialogue}/>
            <p className="text-[11px] text-slate-400">저장된 초안과 원래 제작 지침은 실제 출력에 포함된 효과와 별도 기록입니다.</p>
        </div>}
        {tab==='sound'&&<div className="space-y-3">
            <p className="text-xs font-semibold text-emerald-200">최종 v4 적용 큐 {record.sound_current.length}개</p>
            {record.sound_current.map((s,i)=><Sound key={`current-${i}`} sound={s} library={archive.sound_library} projectId={projectId} headers={headers}/>)}
            {!record.sound_current.length&&<p className="text-xs text-slate-400">최종 v4의 별도 효과음 큐는 없습니다. 아래의 이전 생성·계획 기록과 구분됩니다.</p>}
            <details><summary className="cursor-pointer text-xs font-semibold text-amber-200">이전 버전 효과음·환경음 {record.sound_history.length}개</summary><div className="mt-2 space-y-2">{record.sound_history.map((s,i)=><Sound key={`history-${i}`} sound={s} library={archive.sound_library} projectId={projectId} headers={headers}/>)}</div></details>
            <Raw title="씬 음향 연출 의도 · 선택 이유 · 믹싱 지침 (당시 시간표)" value={record.sound_direction_history}/>
        </div>}
        {tab==='transition'&&<div className="space-y-2"><Raw title="연결 클립에 적용된 전환 · 저장된 전환 선택 · 프레임 편집표" value={record.transitions}/>
            <p className="text-[11px] text-slate-400">원형 암전, 와이프, 패널, 줌과 카메라의 세부 수치는 아래 제작 원본에도 보존되어 있습니다.</p>
            {record.original_records.filter(r=>/transition|iris|composition|timeline|plan/.test(r.source)).map((r,i)=><Raw key={i} title={r.source} value={r.data}/>)}</div>}
        {tab==='history'&&<div className="space-y-2">
            <a href={productionAssetUrl(projectId,record.source.clip_asset_id)!} target="_blank" rel="noreferrer" className="inline-block text-xs text-cyan-200 underline">저장 당시 연결된 씬 클립 열기</a>
            <Attachments links={record.links}/>
            <Raw title="AE 작업 이력 · 실행 입력 · 결과 · 검수 · 편집 파일 경로" value={record.ae_history}/>
            <Raw title="씬 클립 전체 버전 · 소스·결과 해시 · 재사용 근거" value={record.clip_history}/>
            <Raw title="원본 씬 저장값" value={record.original_scene_record}/>
            {record.original_records.map((r,i)=><Raw key={i} title={r.source} value={r.data}/>)}</div>}
    </div>
}
export default function StdProductionArchive({project,headers,sceneNumber}: {project:any;headers:Record<string,string>;sceneNumber?:number}) {
    const ref=useMemo(()=>productionArchiveRef(project),[project]),projectId=String(project?.id||''),id=useId()
    const [open,setOpen]=useState(false),[data,setData]=useState<ProductionArchive|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0),[selected,setSelected]=useState(sceneNumber||0),[documentIndex,setDocumentIndex]=useState(0)
    const headerKey=JSON.stringify(headers),assetId=ref?.asset_id
    useEffect(()=>{setData(null);setError('');setOpen(false);setSelected(sceneNumber||0)},[projectId,assetId,sceneNumber])
    useEffect(()=>{
        if(!open||!ref)return
        let active=true;setError('')
        void loadArchive(projectId,ref,JSON.parse(headerKey)).then(v=>{if(active)setData(v)}).catch(e=>{if(active)setError(e.message)})
        return()=>{active=false}
    },[open,projectId,ref,headerKey,retry]) // Only opened records fetch; all scene panels share one verified request.
    if(!ref)return null
    const record=data?.scenes.find(s=>s.number===(sceneNumber||selected))
    const clip=record?project?.project_payload?.wuxia_state_clips?.[`scene-plate-${record.number}`]:null
    return <section className="mb-2 rounded-lg border border-indigo-400/25 bg-indigo-950/15 text-slate-200" data-production-archive={sceneNumber||'episode'} onClick={e=>e.stopPropagation()}>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(v=>!v)} className="flex w-full flex-wrap items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-indigo-200 hover:bg-indigo-500/10">
            <span aria-hidden="true">{open?'▾':'▸'}</span><span>{sceneNumber?`씬 ${sceneNumber} 제작 기록`:'전체 제작 기록 · AE·효과음·프롬프트·화면전환'}</span>
            {!sceneNumber&&<span className="font-normal text-slate-400">{ref.scene_count}씬 · 저장됨</span>}
        </button>
        {open&&<div id={id} className="space-y-3 border-t border-indigo-400/15 p-3">
            {error?<div role="alert" className="text-xs text-amber-200">{error}<button type="button" onClick={()=>setRetry(v=>v+1)} className="ml-2 underline">다시 불러오기</button></div>:!data?<p role="status" className="text-xs">저장된 제작 기록을 불러오는 중…</p>:<>
                {!sceneNumber&&<><p className="text-xs leading-5 text-slate-400">최종본 v{data.final_render.version}의 적용 기록과 이전 버전의 계획·생성·검수 원본을 함께 보존합니다. 기존 영상과 편집값은 바뀌지 않습니다.</p>
                    <div className="flex flex-wrap items-center gap-3"><label className="text-xs">확인할 씬 <select aria-label="제작 기록 씬 선택" value={selected} onChange={e=>setSelected(Number(e.target.value))} className="ml-2 rounded border border-white/15 bg-[#141922] px-2 py-1"><option value={0}>공통 지침·최종 검수·전체 원본</option>{data.scenes.map(s=><option key={s.number} value={s.number}>씬 {s.number} · {s.title}</option>)}</select></label>
                        <a href={productionAssetUrl(projectId,ref.asset_id)!} target="_blank" rel="noreferrer" className="text-xs text-cyan-200 underline">기록 JSON</a>
                        {productionAssetUrl(projectId,ref.bundle_asset_id)&&<a href={productionAssetUrl(projectId,ref.bundle_asset_id)!} target="_blank" rel="noreferrer" className="text-xs text-cyan-200 underline">전체 원본 묶음 다운로드</a>}</div></>}
                {record?<SceneRecord key={record.number} record={record} archive={data} projectId={projectId} headers={headers} clip={clip}/>:<div className="space-y-2">
                    <p className="text-xs">{data.scenes.length}씬 · 이전 생성 효과음 {data.sound_library.length}개 · 원본 기록 {data.files.length}개</p>
                    <label className="block text-xs">공통 문서 <select aria-label="제작 기록 공통 문서" value={documentIndex} onChange={e=>setDocumentIndex(Number(e.target.value))} className="ml-2 max-w-full rounded bg-[#141922] px-2 py-1">{data.documents.map((d,i)=><option key={d.name} value={i}>{d.name}</option>)}</select></label>
                    <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap break-words rounded bg-black/20 p-3 text-xs leading-6">{data.documents[documentIndex]?.content}</pre>
                    <Raw title="최종 렌더·음향 검수 기록" value={data.final_render.quality_notes}/>
                    <Raw title="전체 납품·수정 이력 · 편집 파일과 검수 자료 경로" value={data.project_delivery_records}/>
                    <Attachments links={data.links}/>
                    <details><summary className="cursor-pointer text-xs font-semibold text-emerald-200">최종 v4 적용 효과음 · {data.scenes.reduce((count,s)=>count+s.sound_current.length,0)}개 큐</summary><div className="mt-2 space-y-2">{data.scenes.flatMap(s=>s.sound_current.map((sound,i)=><Sound key={`${s.number}-${i}`} sound={sound} library={data.sound_library} projectId={projectId} headers={headers}/>))}</div></details>
                    <details><summary className="cursor-pointer text-xs font-semibold text-amber-200">이전 버전에서 생성했던 효과음·환경음 {data.sound_library.length}개</summary><div className="mt-2 space-y-2">{data.sound_library.map(s=><Sound key={s.key} sound={s} library={data.sound_library} projectId={projectId} headers={headers}/>)}</div></details>
                    <Raw title="보존된 원본 파일 목록" value={data.files.map(f=>({name:f.name,bytes:f.bytes}))}/>
                </div>}
            </>}
        </div>}
    </section>
}
