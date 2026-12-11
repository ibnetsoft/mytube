'use client'
import {sceneTools,SCENE_DIRECTOR} from '@/lib/stdSceneToolCatalog'
const tools=new Map(sceneTools().map(t=>[t.id,t.label]))
const states:Record<string,string>={pending:'대기',running:'실행 확인 중',waiting:'제작 중·결과 확인 대기',complete:'단계 완료',failed:'실패',canceled:'취소',not_required:'생략'}
const decisions:Record<string,string>={bubbles:'말풍선',background:'배경 움직임',acting:'인물 연기',camera:'카메라',shots:'숏·패널',depth:'깊이·가림',lighting:'빛·환경',action:'행동·접촉',sound:'음향·침묵',transition:'경계 전환'}
export function StdSceneDirectorProgress({value}: {value:any}) {
 if(value?.contract!==SCENE_DIRECTOR||!Array.isArray(value.steps))return null
 return <section aria-label="씬 복합 연출" className="my-3 rounded-lg border border-cyan-300/25 bg-cyan-950/20 p-3 text-xs">
  <strong className="text-cyan-200">씬 복합 연출</strong><p className="mt-1 whitespace-pre-wrap text-slate-200">{value.purpose}</p>
  <ol className="mt-3 space-y-2">{value.steps.slice(0,100).map((step:any)=><li key={step.id} className="border-l-2 border-cyan-300/25 pl-2">
   <span className="font-semibold">{tools.get(step.tool)||step.tool}</span><span className="ml-2 text-cyan-200">{states[step.state]||'확인 필요'}</span>
   <p className="mt-1 text-slate-300">{step.reason}</p>{step.detail&&<p className="text-amber-100">{step.detail}</p>}
   <details className="mt-1 text-slate-400"><summary>대상·검증 기준</summary><p>{step.target}</p><p>{step.verification}</p>{step.depends_on?.length>0&&<p>선행 단계: {step.depends_on.join(', ')}</p>}</details>
  </li>)}</ol>
  <details className="mt-3 text-slate-400"><summary>연출 요소별 선택 이유</summary><dl>{Object.entries(decisions).map(([id,label])=><div key={id} className="mt-2"><dt className="font-semibold">{label} · {({use:'사용',omit:'생략',prepare:'소스 준비',repair:'복구 필요'} as Record<string,string>)[value.decisions?.[id]?.state]||'확인 필요'}</dt><dd>{value.decisions?.[id]?.reason}</dd></div>)}</dl></details>
  <p className="mt-3 text-slate-400">도구 단계의 완료와 최종 영상 검수·웹 반영은 각각 확인합니다.</p>
 </section>
}
