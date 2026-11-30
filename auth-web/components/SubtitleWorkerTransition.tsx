import { SubtitleGeneratedSfx, SubtitleGeneratedSfxList } from './SubtitleGeneratedSfx'
import { workerTransitionForScene, workerTransitionList, type WorkerTransition } from '@/lib/stdWorkerTransitions'
import { SCENE_TRANSITION_EFFECTS } from '@/lib/stdSceneTransitions'
import { WUXIA_TRANSITIONS } from '@/lib/stdWuxiaTransition'
import { SCENE_DIRECTION_GROUPS } from '@/lib/stdSceneEffectCatalog'
import type { SupportedLocale } from '@/lib/i18n'
import { stdUiText } from '@/lib/stdUiText'

const presetLabels = new Set<string>([
    ...[...SCENE_TRANSITION_EFFECTS,...WUXIA_TRANSITIONS].map(preset => preset.label),
    ...SCENE_DIRECTION_GROUPS.transition.flatMap(group => group.entries.map(([,label]) => label)),
])
function transitionSummary(row:WorkerTransition,locale:SupportedLocale) {
    const label = presetLabels.has(row.label) ? stdUiText(locale,row.label) : row.label
    const timing = row.seconds === 0 ? stdUiText(locale,'즉시') : stdUiText(locale,'{seconds}초',{seconds:row.seconds.toFixed(2)})
    const state = stdUiText(locale,row.state==='blocked'?'원화 확인 전 보류':row.state==='clip_internal'?'클립 내부 편집':'저장 지침')
    return [label,timing,state].join(' · ')
}
export function SubtitleWorkerTransition({project,scene,number,locale}:{project:any;scene:any;number:number;locale:SupportedLocale}) {
    const r=workerTransitionForScene(project,scene,number)
    if(!r)return <SubtitleGeneratedSfx project={project} scene={scene} number={number} locale={locale}/>
    return <><SubtitleGeneratedSfx project={project} scene={scene} number={number} locale={locale}/><div data-worker-transition={r.id} className="mt-1 rounded border border-violet-400/20 bg-violet-500/10 p-1 text-[10px] text-violet-200" title={r.reason}>
        <span className="block">{stdUiText(locale,'다음 컷 전환')} · {r.from} → {r.to}</span>
        <span className="block">{transitionSummary(r,locale)}</span>
    </div></>
}
export function SubtitleWorkerTransitionList({project,locale}:{project:any;locale:SupportedLocale}) {
    const rows=workerTransitionList(project)
    if(!rows.length)return <SubtitleGeneratedSfxList project={project} locale={locale}/>
    return <><SubtitleGeneratedSfxList project={project} locale={locale}/><details className="mx-2 my-2 rounded border border-violet-400/20 p-2 text-xs text-violet-200" data-worker-transition-list>
        <summary className="cursor-pointer">{stdUiText(locale,'대본워커 전환 지침 · {count}개',{count:rows.length})}</summary>
        <p className="my-2 text-gray-400">{stdUiText(locale,'컷 ID가 연결된 씬에는 다음 컷 전환을 표시합니다. 번호가 다른 대본과 컷 목록은 임의로 연결하지 않습니다. 이 표시는 실제 미리보기·AE 렌더 적용 확인과 별도입니다.')}</p>
        <div className="max-h-72 overflow-auto space-y-2">{rows.map(r=><div key={r.id} data-worker-boundary={r.id} className="border-b border-white/10 pb-1">
            <p>{r.from} → {r.to} · {transitionSummary(r,locale)}</p><p className="text-gray-400">{r.reason}</p>
        </div>)}</div>
    </details></>
}
