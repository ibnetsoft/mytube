import { generatedSfxRows, generatedSfxForScene } from '@/lib/stdGeneratedSfxDisplay'
import type { SupportedLocale } from '@/lib/i18n'
import { stdUiText } from '@/lib/stdUiText'

function Cue({cue,locale}:{cue:any;locale:SupportedLocale}) {
    return <div data-sfx-cut={cue.cut_id} className="my-1 rounded border border-amber-400/30 bg-amber-500/10 p-2 text-xs text-amber-100">
        <p>{stdUiText(locale,'효과음 · {cut} · 길이 {duration}초',{cut:cue.cut_id,duration:cue.duration_seconds})}</p>
        <p>{stdUiText(locale,cue.offset_seconds ? '적용 시점: 컷 시작 후 {seconds}초' : '적용 시점: 컷 시작과 동시에',{seconds:cue.offset_seconds})} · {cue.volume_db}dB</p>
        <p className="mt-1 whitespace-pre-wrap break-words text-gray-200">{cue.prompt}</p>
    </div>
}
export function SubtitleGeneratedSfx({project,scene,number,locale}:{project:any;scene:any;number:number;locale:SupportedLocale}) {
    return <>{generatedSfxForScene(project,scene,number).map((cue:any)=><Cue key={cue.id} cue={cue} locale={locale}/>)}</>
}
export function SubtitleGeneratedSfxList({project,locale}:{project:any;locale:SupportedLocale}) {
    const cues=generatedSfxRows(project)
    if(!cues.length)return null
    return <details className="mx-2 my-2 rounded border border-amber-400/30 p-2 text-xs text-amber-100" data-sfx-plan>
        <summary className="cursor-pointer">{stdUiText(locale,'효과음 프롬프트 · {count}개',{count:cues.length})}</summary>
        <p className="my-2 text-gray-400">{stdUiText(locale,'저장된 생성 지침입니다. 제출 후 효과음을 생성하고 최종 컷 시간에 맞춰 배치합니다. 컷이 짧으면 끝부분을 자릅니다.')}</p>
        <div className="max-h-80 overflow-auto">{cues.map((cue:any)=><Cue key={cue.id} cue={cue} locale={locale}/>)}</div>
    </details>
}
