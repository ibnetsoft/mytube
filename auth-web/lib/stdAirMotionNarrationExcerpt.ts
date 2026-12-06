import {selectNarrationAsset, assertNarrationIdentity} from './stdContentIdentity'
import {validateSceneRecording} from './stdSceneRecordingContract'

/** Validate the full selection first. An excerpt can never hide a conflicting
 * full recording, script revision, voice identity or recorded timeline. */
export function narrationExcerpt(project:any,assets:any[],frozen:any,number:number) {
    const parent=selectNarrationAsset(project,assets)
    assertNarrationIdentity(project,parent,project.project_payload.subtitles,true)
    if(parent.id!==frozen.audio?.id||parent.metadata?.sha256!==frozen.audio?.metadata?.sha256||!/^[a-f0-9]{64}$/.test(parent.metadata?.sha256||''))throw Error('전체 확정 음성의 원본 ID·SHA 연결이 다릅니다.')
    if(frozen.ordered?.length!==1||frozen.ordered[0].number!==number)throw Error('전체 음성 발췌는 선택한 한 씬만 지원합니다.')
    const cut=frozen.ordered[0],startSample=Math.round(cut.start*48000),endSample=Math.round(cut.end*48000)
    if(!Number.isSafeInteger(startSample)||!Number.isSafeInteger(endSample)||startSample<0||endSample<=startSample)throw Error('전체 녹음의 씬 구간이 유효하지 않습니다.')
    const child=assets.find(a=>a.project_id===project.id&&['uploaded','assigned'].includes(a.status)&&a.metadata?.contract==='scene_editor_recording/v1'
        &&a.metadata.full_recording_excerpt?.parent_asset_id===parent.id&&a.metadata.full_recording_excerpt?.parent_sha256===parent.metadata.sha256
        &&a.metadata.full_recording_excerpt?.scene_number===number&&a.metadata.full_recording_excerpt?.sample_rate===48000
        &&a.metadata.full_recording_excerpt?.start_sample===startSample&&a.metadata.full_recording_excerpt?.end_sample===endSample)
    if(!child)throw Error('선택한 전체 녹음에 정확히 연결된 48kHz 씬 발췌 음성이 필요합니다. 원본을 보존한 기존 녹음의 발췌본을 준비해 주세요. 신규 TTS는 호출하지 않습니다.')
    validateSceneRecording(project,new Set([number]),{audio:child,timeline:child.metadata.row_timeline,clocks:child.metadata.scene_clocks})
    if(Math.abs(child.metadata.duration_seconds-(endSample-startSample)/48000)>1e-8)throw Error('씬 발췌 길이가 전체 녹음 구간과 다릅니다.')
    for(const [key,t]of Object.entries(child.metadata.row_timeline) as [string,any][]){
        const row=parent.metadata.subtitle_timeline?.[Number(key)]
        if(!row||t.text!==row.text||t.voice_id!==row.voice_id||Math.abs(t.start-(Math.round(row.start*48000)-startSample)/48000)>1e-8
            ||Math.abs(t.end-(Math.round(row.end*48000)-startSample)/48000)>1e-8)throw Error('씬 발췌의 대사·성우·시간표가 전체 녹음과 다릅니다.')
    }
    // The existing Worker mouth validator needs its original recording context.
    // Reject this combination explicitly rather than silently dropping effects.
    if((cut.editor_effect_directions||[]).some((d:any)=>d.id==='editor_mouth_motion')||project.project_payload?.lipsync?.enabled===true)
        throw Error('전체 녹음 발췌와 입모양의 복합 검증은 현재 Worker에서 지원하지 않습니다. 기존 전체 녹음 AE 립싱크 경로를 사용해 주세요.')
    if(cut.source_kind!=='image'||cut.wuxia_timeline||cut.ambient_loops?.length||cut.editor_effect_directions?.length)
        throw Error('전체 녹음 발췌는 현재 일반 원화·카메라 씬만 지원합니다. 복합 효과는 기존 AE 또는 검증된 씬 저장 음성 경로를 사용해 주세요.')
    const output=structuredClone(frozen)
    output.audio=child;output.ordered[0].start=0;output.ordered[0].end=(endSample-startSample)/48000
    output.subtitles=(output.subtitles||[]).map((row:any)=>({...row,start:(Math.round(row.start*48000)-startSample)/48000,end:(Math.round(row.end*48000)-startSample)/48000}))
    return {frozen:output,parent,child,startSample,endSample,projectOrigin:startSample/48000}
}

export function verifyNarrationExcerptPcm(parent:Buffer,child:Buffer,startSample:number,endSample:number) {
    if(!Number.isSafeInteger(startSample)||!Number.isSafeInteger(endSample)||startSample<0||endSample<=startSample||parent.length%4||child.length%4
        ||endSample*4>parent.length||child.length!==(endSample-startSample)*4||!parent.subarray(startSample*4,endSample*4).equals(child))
        throw Error('씬 발췌 PCM이 전체 확정 녹음의 실제 샘플과 다릅니다.')
}
