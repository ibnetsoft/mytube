'use client'
import type {ToonActor,ToonCue} from '@/lib/stdVideoToon'
import {toonSpeaker} from '@/lib/stdVideoToon'
export default function StdVideoToonCues({actor,lines,assets,onChange}:{actor:ToonActor;lines:{r:any;i:number}[];assets:any[];onChange:(cues:ToonCue[])=>void}){
    const input='rounded border border-white/15 bg-slate-900 p-1',patch=(i:number,value:Partial<ToonCue>)=>onChange(actor.cues.map((c,j)=>j===i?{...c,...value}:c))
    return <details><summary className="cursor-pointer text-xs">연기 시각·표정·작은 동작 {actor.cues.length}개</summary><div className="mt-2 space-y-3">
        {actor.cues.map((cue,i)=><div key={i} className="flex flex-wrap items-center gap-2 text-xs">
            <select aria-label={`${actor.speaker} 연기 ${i+1} 기준 대사`} className={input} value={cue.subtitle_index??'scene_start'} onChange={e=>{
                const value=e.target.value
                if(value==='scene_start')patch(i,{subtitle_index:null,phase:'scene_start',offset_seconds:Math.max(0,cue.offset_seconds??0)})
                else patch(i,{hidden:undefined,subtitle_index:Number(value),phase:cue.phase==='end'?'end':'start',offset_seconds:Math.min(10,cue.offset_seconds??0)})
            }}>
                <option value="scene_start">씬 시작 기준</option>
                {lines.map(({r,i})=><option key={i} value={i}>{toonSpeaker(r)}: {r.text}</option>)}
            </select>
            {cue.phase!=='scene_start'&&<select aria-label={`${actor.speaker} 연기 ${i+1} 시작 끝`} className={input} value={cue.phase||'start'} onChange={e=>patch(i,{phase:e.target.value as 'start'|'end'})}><option value="start">대사 시작</option><option value="end">대사 끝</option></select>}
            <label>{cue.phase==='scene_start'?'씬 시작 후(초)':'시차(초)'} <input aria-label={`${actor.speaker} 연기 ${i+1} 시차`} className={`${input} w-20`} type="number" min={cue.phase==='scene_start'?0:-10} max={cue.phase==='scene_start'?45:10} step={.01} value={cue.offset_seconds??0} onChange={e=>patch(i,{offset_seconds:Number(e.target.value)})}/></label>
            {cue.phase==='scene_start'&&<label className="flex items-center gap-1"><input type="checkbox" checked={!!cue.hidden} onChange={e=>patch(i,{hidden:e.target.checked||undefined,gesture_asset_id:undefined})}/>다음 동작까지 레이어 숨김</label>}
            <select disabled={cue.hidden} aria-label={`${actor.speaker} 연기 ${i+1} 자세`} className={input} value={cue.pose_asset_id} onChange={e=>patch(i,{pose_asset_id:e.target.value,gesture_asset_id:undefined})}>{assets.filter(a=>a.metadata.role==='pose'&&a.metadata.character===actor.speaker).map(a=><option key={a.id} value={a.id}>{a.metadata.expression} · {a.metadata.view} · {a.file_name}</option>)}</select>
            <select disabled={cue.hidden} aria-label={`${actor.speaker} 연기 ${i+1} 부품`} className={input} value={cue.gesture_asset_id||''} onChange={e=>patch(i,{gesture_asset_id:e.target.value||undefined})}><option value="">부품 회전 없음</option>{assets.filter(a=>a.metadata.role==='part'&&a.metadata.pose_asset_id===cue.pose_asset_id).map(a=><option key={a.id} value={a.id}>{a.file_name}</option>)}</select>
            <button type="button" className="underline" onClick={()=>onChange(actor.cues.filter((_,j)=>i!==j))}>연기 연결 삭제</button>
            {cue.reason&&<p className="w-full text-slate-400">{cue.reason}</p>}
        </div>)}
        <button type="button" className="rounded border border-white/20 p-2 text-xs" onClick={()=>onChange([...actor.cues,{subtitle_index:lines[0]?.i??null,pose_asset_id:actor.pose_asset_id,phase:lines.length?'end':'scene_start',offset_seconds:0}])}>연기 시각 추가</button>
        <p className="text-xs text-slate-400">대사가 없는 씬은 씬 시작 후 몇 초에 자세를 바꿀지 입력하세요. 같은 인물의 두 자세는 서로 다른 프레임에 배치하세요.</p>
    </div></details>
}
