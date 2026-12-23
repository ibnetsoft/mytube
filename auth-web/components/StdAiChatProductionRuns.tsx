'use client'
import {useEffect,useRef,useState} from 'react'
import {useChatUi} from './StdAiChatLocale'
import {productionStageLabels,type ProductionPlan} from '@/lib/stdAiChatFullProduction'
import {StdAiChatVoiceFinish} from './StdAiChatVoiceFinish'

export function StdAiChatProductionRuns({api,refresh,plans}:{api:(path:string,body?:any)=>Promise<any>;refresh:number;plans:ProductionPlan[]}) {
    const {ui}=useChatUi()
    const [runs,setRuns]=useState<any[]>([]),[error,setError]=useState(''),[pending,setPending]=useState('')
    const epoch=useRef(0),flight=useRef(false)
    const advanceClock=useRef({id:'',next:0})
    useEffect(()=>{
        let stopped=false,busy=false,dirty=false,timer:ReturnType<typeof setTimeout>
        const poll=async()=>{
            if(stopped||document.hidden)return
            if(busy){dirty=true;return}
            busy=true;dirty=false;clearTimeout(timer)
            const version=epoch.current
            let continuing=false,denied=false
            try{
                let data=await api('/production-runs')
                if(stopped||version!==epoch.current)return
                const active=(data.runs||[]).find((run:any)=>['queued','running','cancelling'].includes(run.state))
                if(active&&!flight.current&&document.visibilityState==='visible'&&(advanceClock.current.id!==active.id||Date.now()>=advanceClock.current.next)){
                    // A checkpoint can emit another realtime hint. Preserve the
                    // normal 10s advance cadence instead of feeding that hint
                    // straight back into another checkpoint across renders.
                    advanceClock.current={id:active.id,next:Date.now()+10000}
                    data=await api('/production-runs/'+active.id+'/advance',{})
                }
                continuing=(data.runs||[]).some((run:any)=>['queued','running','cancelling'].includes(run.state))
                if(!stopped&&version===epoch.current){setRuns(data.runs||[]);setError('')}
            }catch(e:any){denied=e?.status===401||e?.status===403;continuing=!denied;if(!stopped&&version===epoch.current)setError(e instanceof Error?e.message:'전체 제작 상태를 불러오지 못했습니다.')}
            finally{busy=false;if(!stopped&&!denied&&(dirty||continuing))timer=setTimeout(poll,dirty?350:10000)}
        }
        const changed=()=>{if(!stopped){clearTimeout(timer);timer=setTimeout(poll,350)}}
        window.addEventListener('air:chat:realtime-sync',changed)
        document.addEventListener('visibilitychange',changed)
        void poll();return()=>{stopped=true;clearTimeout(timer);window.removeEventListener('air:chat:realtime-sync',changed);document.removeEventListener('visibilitychange',changed)}
    },[api,refresh])
    const action=async(run:any,kind:string)=>{
        if(flight.current)return
        flight.current=true;epoch.current++;setPending(run.id);setError('')
        try{const next=await api('/production-runs/'+run.id,{action:kind,expected_revision:run.revision});setRuns(next.runs)}
        catch(e){setError(e instanceof Error?e.message:'전체 제작 요청을 확인해 주세요.');try{setRuns((await api('/production-runs')).runs)}catch{}}
        finally{flight.current=false;setPending('');epoch.current++}
    }
    const statuses:Record<string,string>={queued:'작업 대기',running:'작업 중',waiting_input:'다음 단계 준비',failed:'실행 실패',cancelling:'취소 확인 중',cancelled:'취소됨',completed:'완료'}
    return <section aria-label={ui('전체 제작 진행 상황')} className="space-y-3">
        {runs.map(run=><article key={run.id} id={'production-run-'+run.id} data-production-run={run.id} className="rounded-xl border border-lime-400/30 bg-slate-900 p-3 text-xs">
            <strong>{ui('전체 제작')} · {ui(statuses[run.state]||run.state)}</strong>
            <p className="mt-1 break-words text-blue-200">{String(plans.find(plan=>plan.id===run.plan_id)?.settings.script.title||run.id.slice(0,8))}</p>
            <p className="mt-2 font-semibold">{ui(run.stage==='registration'?'웹 프로젝트 등록':productionStageLabels[run.stage]||run.stage)}{run.stage==='images'&&run.scene_count>0?' · '+Math.min(run.scene_cursor-1,run.scene_count)+' / '+run.scene_count:''}</p>
            <p className="mt-2 whitespace-pre-wrap text-slate-300">{ui(run.detail)}</p>
            {run.child&&<p className="mt-1 text-slate-400">{ui(run.child.detail||statuses[run.state]||run.state)}</p>}
            {run.voice_job&&run.stage==='voice'&&<p className="mt-2 text-blue-200">{ui('음성 준비 구간')} {run.voice_job.ready} / {run.voice_job.total} · {ui('저장 음성 재사용')} {run.voice_job.reused}</p>}
            {run.render_job&&run.stage==='render'&&<p className="mt-2 text-blue-200">{run.render_job.cancel_unconfirmed==='true'?ui('실행 종료 확인 필요'):ui('렌더 씬')+' '+(run.render_job.current_scene||0)+' / '+(run.render_job.total_scenes||run.scene_count)}</p>}
            <div className="mt-2 flex flex-wrap gap-2">
                {['queued','running','waiting_input','failed','cancelling'].includes(run.state)&&<button type="button" disabled={Boolean(pending)||run.state==='cancelling'} onClick={()=>void action(run,'cancel')} className="rounded border border-amber-300/30 px-2 py-1 disabled:opacity-40">{ui(run.state==='cancelling'?'취소 확인 중':'전체 작업 취소')}</button>}
                {(['failed','cancelled'].includes(run.state)||run.state==='waiting_input'&&!(run.stage==='voice'&&['choose','review'].includes(run.voice_phase)))&&<button type="button" disabled={Boolean(pending)} onClick={()=>void action(run,'retry')} className="rounded border border-blue-400/30 px-2 py-1 disabled:opacity-40">{ui('저장된 단계부터 재개')}</button>}
                {run.project_id&&<a className="rounded border border-blue-400/30 px-2 py-1" href={'/std?'+new URLSearchParams({tab:'subtitle_vrew',projectId:run.project_id,scene:String(Math.min(run.scene_cursor,run.scene_count)||1)})} target="_blank" rel="noopener noreferrer">{ui('씬 편집기 열기')}</a>}
            </div>
            {['voice','postproduction','render','done'].includes(run.stage)&&<StdAiChatVoiceFinish run={run} api={api} onChanged={next=>{epoch.current++;setRuns(next.runs)}}/>}
        </article>)}
        {error&&<p role="alert" className="text-xs text-amber-200">{ui(error)}</p>}
    </section>
}
