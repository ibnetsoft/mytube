'use client'
import {useEffect,useState} from 'react'
import {useChatUi} from './StdAiChatLocale'

function ResultMedia({api,runId,assetId,label,video=false,onPlayed}:{api:(path:string,body?:any)=>Promise<any>;runId:string;assetId:string;label:string;video?:boolean;onPlayed?:()=>void}){
    const {ui}=useChatUi(),[url,setUrl]=useState(''),[error,setError]=useState(''),[pending,setPending]=useState(false)
    useEffect(()=>{setUrl('');setError('')},[assetId])
    const load=async()=>{setPending(true);setError('');try{setUrl((await api('/production-runs/'+runId+'/media?asset='+encodeURIComponent(assetId))).url)}catch(e){setError(e instanceof Error?e.message:'결과 파일을 불러오지 못했습니다.')}finally{setPending(false)}}
    return <div className="mt-2">{url?video?<video src={url} aria-label={label} controls preload="metadata" className="w-full rounded bg-black" onPlay={onPlayed} onError={()=>{setUrl('');setError('결과 파일을 다시 불러와 주세요.')}}/>:<audio src={url} aria-label={label} controls preload="metadata" className="w-full" onPlay={onPlayed} onError={()=>{setUrl('');setError('결과 파일을 다시 불러와 주세요.')}}/>:<button type="button" disabled={pending} onClick={()=>void load()} className="rounded border border-blue-400/30 px-2 py-1">{pending?ui('불러오는 중…'):label+' · '+ui('불러오기')}</button>}{error&&<p role="alert" className="mt-1 text-amber-200">{ui(error)}</p>}</div>
}
export function StdAiChatVoiceFinish({run,api,onChanged}:{run:any;api:(path:string,body?:any)=>Promise<any>;onChanged:(data:any)=>void}){
    const {ui}=useChatUi(),[data,setData]=useState<any>(null),[choices,setChoices]=useState<Record<string,string>>({}),[reviewed,setReviewed]=useState(false),[played,setPlayed]=useState(false),[pending,setPending]=useState(false),[error,setError]=useState('')
    const [refresh,setRefresh]=useState(0),[loading,setLoading]=useState(false)
    useEffect(()=>{
        let stopped=false,flight=false
        const load=async()=>{
            if(stopped||flight)return
            flight=true;setLoading(true)
            try{
                const next=await api('/production-runs/'+run.id+'/voice')
                if(!stopped){setData(next);setError('')}
            }catch(e){if(!stopped)setError(e instanceof Error?e.message:'음성 작업을 확인하지 못했습니다.')}
            finally{flight=false;if(!stopped)setLoading(false)}
        }
        void load()
        // An additional reviewed version does not change the completed run revision.
        if(run.state==='completed')window.addEventListener('focus',load)
        return()=>{stopped=true;window.removeEventListener('focus',load)}
    },[api,run.id,run.revision,run.state,refresh])
    useEffect(()=>{setReviewed(false);setPlayed(false)},[run.voice_phase,run.voice_asset_id])
    const action=async(kind:string)=>{
        if(pending)return;setPending(true);setError('')
        try{onChanged(await api('/production-runs/'+run.id+'/voice',{action:kind,expected_revision:run.revision,choices,reviewed,asset_id:data?.voice_asset_id,sha256:data?.voice_sha256}))}
        catch(e){setError(e instanceof Error?e.message:'음성 작업을 확인하지 못했습니다.')}
        finally{setPending(false)}
    }
    const picking=!data?.automatic&&run.stage==='voice'&&data?.phase==='choose'&&run.state==='waiting_input'
    const confirming=!data?.automatic&&run.stage==='voice'&&data?.phase==='review'&&run.state==='waiting_input'
    const castReady=data?.cast?.every((role:any)=>role.selected_voice_id||choices[role.role])
    return <section className="mt-3 border-t border-white/15 pt-3" aria-label={ui('음성·최종 렌더 결과')}>
        {run.state==='completed'&&<button type="button" disabled={loading} onClick={()=>setRefresh(n=>n+1)} className="mb-2 rounded border border-blue-400/30 px-2 py-1 text-xs disabled:opacity-50">{ui('결과 새로고침')}</button>}
        {data?.cast?.length>0&&run.stage==='voice'&&<details open={picking} className="mt-2"><summary>{ui('캐릭터별 비교 음성')} · {(data.auditions||[]).filter((a:any)=>a.asset_id).length} / {data.auditions?.length||0}</summary>
            <div className="mt-2 max-h-[55dvh] space-y-4 overflow-y-auto">{data.cast.map((role:any)=><fieldset key={role.role} disabled={pending} className="rounded border border-white/15 p-2"><legend className="px-1 font-semibold">{role.role==='narrator'?ui('내레이션'):role.label}</legend>
                <p className="whitespace-pre-wrap text-slate-300">{role.sample_text}</p>
                {role.selected_voice_id?<p className="mt-2 text-blue-200">{ui('기존 성우 유지')} · {role.selected_voice_name}</p>:(data.auditions||[]).filter((a:any)=>a.role===role.role).map((audition:any)=><div key={audition.id} className="mt-2 border-t border-white/10 pt-2">
                    <label className="flex gap-2"><input type="radio" name={'cast-'+run.id+'-'+role.role} value={audition.id} disabled={pending||!picking||!audition.asset_id} checked={choices[role.role]===audition.id} onChange={()=>setChoices(old=>({...old,[role.role]:audition.id}))}/>{ui('후보')} {audition.slot+1} · {audition.voice_name}</label>
                    {audition.asset_id&&<ResultMedia key={audition.asset_id} api={api} runId={run.id} assetId={audition.asset_id} label={ui('비교 음성')+' '+(audition.slot+1)}/>}
                </div>)}
            </fieldset>)}</div>
        </details>}
        {picking&&<><label className="mt-3 flex gap-2"><input type="checkbox" disabled={pending} checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/>{ui('실제 비교 음성을 확인하고 성우를 선택했습니다.')}</label><button type="button" disabled={pending||!reviewed||!castReady} onClick={()=>void action('choose')} className="mt-2 rounded bg-blue-600 px-3 py-2 disabled:opacity-40">{ui('선택한 성우로 음성 제작')}</button></>}
        {data?.voice_asset_id&&<><strong className="mt-2 block">{ui('완성 음성')}</strong><ResultMedia key={data.voice_asset_id} api={api} runId={run.id} assetId={data.voice_asset_id} label={ui('완성 음성')} onPlayed={()=>setPlayed(true)}/></>}
        {confirming&&<><p className="mt-2 text-slate-300">{ui('음성 수정은 씬 편집기에서 진행할 수 있습니다. 확인한 녹음과 타이밍을 유지해 최종 렌더합니다.')}</p><label className="mt-3 flex gap-2"><input type="checkbox" checked={reviewed} disabled={pending||!played} onChange={e=>setReviewed(e.target.checked)}/>{ui('완성 음성의 대사와 연기를 확인했습니다.')}</label><button type="button" disabled={pending||!played||!reviewed} onClick={()=>void action('review')} className="mt-2 rounded bg-blue-600 px-3 py-2 disabled:opacity-40">{ui('음성 확정·최종 렌더 시작')}</button></>}
        {run.stage==='voice'&&['waiting_input','failed'].includes(run.state)&&<button type="button" disabled={pending} onClick={()=>void action('refresh')} className="mt-2 block rounded border border-blue-400/30 px-2 py-1">{ui('현재 저장 음성 다시 불러오기')}</button>}
        {run.state==='completed'&&data?.versions?.map((v:any,index:number)=>{
            const label=ui('연출 보정본')+(data.versions.length>1?' '+(data.versions.length-index):'')
            return <div key={v.id}><strong className="mt-3 block">{label}</strong>
                <ResultMedia api={api} runId={run.id} assetId={v.id} label={label} video/>
            </div>
        })}
        {run.state==='completed'&&data?.final_asset_id&&<><strong className="mt-3 block">{ui('최종 영상')}</strong><ResultMedia key={data.final_asset_id} api={api} runId={run.id} assetId={data.final_asset_id} label={ui('최종 영상')} video/>{data.quality_notes?.length>0&&<details className="mt-2"><summary>{ui('출력 검토 메모')}</summary><pre className="mt-2 whitespace-pre-wrap break-words font-sans">{data.quality_notes.map((n:any)=>ui([n.scene,n.category,n.detail||n.message||n.reason].filter(Boolean).join(' · '))).join('\n')}</pre></details>}</>}
        {error&&<p role="alert" className="mt-2 text-amber-200">{ui(error)}</p>}
    </section>
}
