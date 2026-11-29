'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import StdScriptWorkerExecutionPanel from './StdScriptWorkerExecutionPanel'

type Props={headers:Record<string,string>;onToken?:(token:string)=>void;onSignIn?:()=>void}
const labels=['대본','이미지 프롬프트','영상 씬·프롬프트','AE 지침','효과음 프롬프트']
const stateName:Record<string,string>={review:'검토 대기',approved:'확정',pending:'다음 단계',stale:'앞 단계 변경 · 재검토',running:'생성 중',awaiting_approval:'검토 대기',completed:'완료',failed:'확인 필요',queued:'생성 대기'}
const button='rounded-lg border border-white/15 bg-[#202632] px-3 py-2 text-sm hover:bg-[#2b3545] disabled:opacity-40'
const input='w-full rounded-lg border border-white/15 bg-[#10141b] p-3 text-sm text-gray-100'
export default function StdScriptWorkerPanel({headers,onToken,onSignIn}:Props){
    const [mode,setMode]=useState<'data'|'execution'>('data'),[items,setItems]=useState<any[]>([]),[q,setQ]=useState(''),[page,setPage]=useState(0),[total,setTotal]=useState(0)
    const [detail,setDetail]=useState<any>(null),[output,setOutput]=useState<any>(null),[step,setStep]=useState(1),[message,setMessage]=useState('저장된 대본을 조회하고 있습니다.'),[busy,setBusy]=useState(false),[authExpired,setAuthExpired]=useState(false),[dirty,setDirty]=useState(false)
    const sessionChecked=useRef(false),sequence=useRef(0),listSequence=useRef(0)
    const api=useCallback(async(path:string,body?:any)=>{
        const r=await fetch('/api/std/script-worker/'+path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,cache:'no-store'})
        const a=await r.json()
        if(!r.ok){if(r.status===401)setAuthExpired(true);throw new Error(a.error||'요청을 확인하지 못했습니다.')}
        setAuthExpired(false);return a
    },[headers])
    useEffect(()=>{
        if(sessionChecked.current)return;sessionChecked.current=true
        void api('session',{}).then(a=>{if(a.session_token&&headers.Authorization!==`Bearer ${a.session_token}`){localStorage.setItem('std_session_token',a.session_token);onToken?.(a.session_token)}}).catch(e=>setMessage(e.message))
    },[api,headers.Authorization,onToken])
    const load=useCallback(async()=>{
        const request=++listSequence.current
        try{const a=await api('data?'+new URLSearchParams({page:String(page),q}));if(request!==listSequence.current)return;setItems(a.items||[]);setTotal(a.total||0);setMessage(`Database 조회 정상 · ${new Date(a.checked_at*1000).toLocaleTimeString('ko-KR')} · 워커 연결 없이 조회·수정·저장할 수 있습니다.`)}catch(e){if(request===listSequence.current)setMessage(e instanceof Error?e.message:'조회 응답 확인 필요')}
    },[api,page,q])
    useEffect(()=>{const timer=setTimeout(()=>void load(),250);return()=>clearTimeout(timer)},[load])
    const open=async(id:string,nextStep=1)=>{
        if(dirty&&!confirm('저장하지 않은 수정이 있습니다. 다른 내용을 여시겠습니까?'))return
        const n=++sequence.current;setBusy(true)
        try{const a=await api(`data?id=${id}&step=${nextStep}`);if(n!==sequence.current)return;setDetail(a);setStep(nextStep);setOutput(a.output);setDirty(false);setMessage('Database에서 저장본을 불러왔습니다. 생성 작업을 요청하기 전까지 워커를 사용하지 않습니다.')}
        catch(e){setMessage(e instanceof Error?e.message:'대본 조회 응답 확인 필요')}finally{if(n===sequence.current)setBusy(false)}
    }
    const save=async(action:'save'|'approve')=>{
        if(!detail)return
        if(action==='approve'&&dirty){setMessage('수정 내용을 먼저 저장한 뒤 확정하세요.');return}
        setBusy(true)
        try{const a=await api('data',{action,id:detail.job.id,step,expected_revision:detail.revision,expected_hash:detail.job.candidate_hash,output});setDetail(a);setOutput(a.output);setDirty(false);setMessage(action==='save'?'Database 저장을 확인했습니다. 기존 버전은 보존했습니다.':'현재 단계를 확정했습니다. 다음 단계 생성은 직접 시작하세요.');setItems(prev=>prev.map(item=>item.id===a.job.id?{...item,updated_at:a.job.updated_at}:item))}
        catch(e){setMessage(e instanceof Error?e.message:'저장 결과를 다시 확인하세요.')}finally{setBusy(false)}
    }
    const rowsKey=['scenes','cuts','selections','directions','cues'][step-1],rows=output?.[rowsKey]||[]
    const edit=(i:number,key:string,value:any)=>{setOutput((old:any)=>({...old,[rowsKey]:old[rowsKey].map((r:any,n:number)=>n===i?{...r,[key]:value}:r)}));setDirty(true)}
    return <section className="space-y-4 p-4 text-gray-100">
        <div className="flex flex-wrap items-center gap-3"><h1 className="text-xl font-bold">대본워커</h1><button className={button} onClick={()=>setMode('data')}>저장된 대본·단계별 편집</button><button className={button} onClick={()=>{if(!dirty||confirm('저장하지 않은 수정이 있습니다. 생성 화면을 여시겠습니까?'))setMode('execution')}}>생성·연출 작업</button></div>
        {mode==='execution'?<><p className="text-sm text-gray-400">생성을 실행할 때만 컴퓨터 연결이 필요합니다. 저장된 결과는 ‘저장된 대본·단계별 편집’에서 바로 확인하세요.</p><StdScriptWorkerExecutionPanel headers={headers}/></>:<>
        <p role="status" className="rounded-lg border border-blue-500/20 bg-blue-500/5 p-3 text-sm text-blue-100">{message}</p>
        {authExpired&&<button className="rounded-lg bg-blue-600 px-4 py-2" onClick={onSignIn}>다시 로그인</button>}
        <div className="flex flex-wrap gap-2"><input aria-label="저장된 대본 검색" className={input+' max-w-md'} placeholder="대본 제목 검색" value={q} onChange={e=>{setQ(e.target.value);setPage(0)}}/><button className={button} onClick={()=>void load()}>목록 새로고침</button><span className="self-center text-sm text-gray-400">{total}개 작업</span></div>
        <div className="grid gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
            <aside className="max-h-[75vh] space-y-2 overflow-auto rounded-xl border border-white/10 bg-[#161a22] p-3" aria-label="Database 대본 목록">
                {items.map(item=><button key={item.id} className={`w-full rounded-lg border p-3 text-left ${detail?.job.id===item.id?'border-blue-500/50 bg-blue-500/10':'border-white/10 bg-[#10141b]'}`} onClick={()=>void open(item.id)}><strong className="block text-sm">{item.title||'제목 없음'}</strong><small className="mt-1 block text-gray-400">{stateName[item.status]||item.status} · {new Date(item.updated_at*1000).toLocaleDateString('ko-KR')}</small></button>)}
                {!items.length&&<p className="p-3 text-sm text-gray-400">표시할 저장본이 없습니다.</p>}
                <div className="flex justify-between gap-2"><button className={button} disabled={page===0} onClick={()=>setPage(v=>v-1)}>이전</button><span className="self-center text-xs">{page+1}페이지</span><button className={button} disabled={(page+1)*30>=total} onClick={()=>setPage(v=>v+1)}>다음</button></div>
            </aside>
            <div className="min-w-0 space-y-4 rounded-xl border border-white/10 bg-[#161a22] p-4">
                {!detail?<p className="text-gray-400">왼쪽에서 대본을 선택하세요. 컴퓨터 연결 없이 저장된 내용을 엽니다.</p>:<>
                <h2 className="text-lg font-semibold">{detail.job.title}</h2>
                <div className="flex flex-wrap gap-2">{labels.map((label,i)=><button key={label} disabled={busy} className={button+(step===i+1?' border-blue-500 text-blue-300':'')} onClick={()=>void open(detail.job.id,i+1)}>{i+1}. {label} · {stateName[detail.stages[i]?.status]||'결과 없음'}</button>)}</div>
                {output?<>
                <div className="flex flex-wrap items-center gap-2"><button className="rounded-lg bg-blue-600 px-4 py-2 text-sm disabled:opacity-40" disabled={busy||!dirty} onClick={()=>void save('save')}>수정 저장</button><button className={button} disabled={busy||dirty||detail.stages[step-1]?.status==='approved'} onClick={()=>void save('approve')}>이 단계 확정</button><span className="text-xs text-gray-400">{dirty?'저장 전 수정본':'Database 저장본'} · {rows.length}개 항목</span></div>
                <div className="max-h-[65vh] space-y-3 overflow-auto pr-1">{rows.map((row:any,i:number)=><details key={row.scene_id||row.cut_id||row.id||i} open={i===0} className="rounded-lg border border-white/10 bg-[#10141b] p-3"><summary className="cursor-pointer font-medium">{i+1}. {row.title||row.cut_id||row.id||'씬'}</summary><div className="mt-3 space-y-3">
                    {step===1?<><label className="block text-sm">씬 제목<input className={input} value={row.title||''} onChange={e=>edit(i,'title',e.target.value)}/></label><label className="block text-sm">화면 설명<textarea rows={4} className={input} value={row.visual_action||''} onChange={e=>edit(i,'visual_action',e.target.value)}/></label>{(row.spoken_blocks||[]).map((block:any,j:number)=><div key={j} className="space-y-1"><label className="text-sm">{block.kind==='narration'?'내레이션':'대사 · '+block.speaker}</label>{block.kind==='dialogue'&&<input aria-label="대사 화자" className={input} value={block.speaker||''} onChange={e=>edit(i,'spoken_blocks',row.spoken_blocks.map((b:any,k:number)=>k===j?{...b,speaker:e.target.value}:b))}/>}<textarea aria-label={block.kind==='narration'?'내레이션':'대사'} rows={2} className={input} value={block.text||''} onChange={e=>edit(i,'spoken_blocks',row.spoken_blocks.map((b:any,k:number)=>k===j?{...b,text:e.target.value}:b))}/></div>)}{!row.spoken_blocks?.length&&<p className="text-sm text-gray-400">무음 씬</p>}<div className="flex gap-2"><button className={button} onClick={()=>edit(i,'spoken_blocks',[...(row.spoken_blocks||[]),{kind:'narration',text:''}])}>내레이션 추가</button><button className={button} onClick={()=>edit(i,'spoken_blocks',[...(row.spoken_blocks||[]),{kind:'dialogue',speaker:'',text:''}])}>대사 추가</button></div></>:null}
                    {step>1&&Object.entries(row).filter(([key,value])=>typeof value==='string'&&!['id','scene_id','cut_id'].includes(key)).map(([key,value])=><label className="block text-sm" key={key}>{({image_prompt:'이미지 프롬프트',reason:'선택 근거',video_prompt:'영상 프롬프트',ae_instruction:'AE 지침',timing_note:'적용 시점',prompt:'효과음 프롬프트'} as Record<string,string>)[key]||key}<textarea rows={key.includes('prompt')||key==='ae_instruction'?5:2} className={input} value={String(value)} onChange={e=>edit(i,key,e.target.value)}/></label>)}
                    {step===3&&<label className="flex gap-2 text-sm"><input type="checkbox" checked={row.selected} onChange={e=>edit(i,'selected',e.target.checked)}/>영상 씬으로 선택</label>}
                    {step===5&&(['duration_seconds','offset_seconds','volume_db'] as const).map(key=><label key={key} className="block text-sm">{key==='duration_seconds'?'길이(초)':key==='offset_seconds'?'시작 시점(초)':'음량(dB)'}<input type="number" step="0.1" className={input} value={row[key]} onChange={e=>edit(i,key,Number(e.target.value))}/></label>)}
                </div></details>)}</div>
                {step===1&&<button className={button} onClick={()=>{setOutput((old:any)=>({...old,scenes:[...old.scenes,{scene_id:'WEB_S'+Date.now(),title:'추가 씬',visual_action:'',spoken_blocks:[]}]}));setDirty(true)}}>씬 추가</button>}<details><summary className="cursor-pointer text-sm text-gray-400">전체 단계 데이터 확인</summary><pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-[#10141b] p-3 text-xs">{JSON.stringify(output,null,2)}</pre></details>
                </>:<p className="text-sm text-gray-400">이 단계의 저장된 결과가 없습니다. 생성·연출 작업에서 해당 단계를 직접 시작하세요.</p>}
                {detail.script&&<pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap text-sm">{detail.script}</pre>}
                </>}
            </div>
        </div>
        </>}
    </section>
}
