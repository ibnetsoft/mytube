import { isDeepStrictEqual } from 'node:util'
import { assertAssetScope } from './stdContentIdentity'
import { subtitleDialogueSpeakerName } from './stdDialogueSceneIndex'

export type SceneRecording = {
    audio: any; timeline: Record<number, { text: string; voice_id: string; start: number; end: number; speaker?: string }>
    clocks: Record<number, { start: number; end: number }>
}

export function validateSceneRecording(project: any, scope: ReadonlySet<number>, recording: SceneRecording) {
    const audio = recording.audio, duration = Number(audio?.metadata?.duration_seconds)
    assertAssetScope(project, audio)
    if (!scope.size || audio?.metadata?.contract !== 'scene_editor_recording/v1' || !/^[a-f0-9]{64}$/.test(audio.metadata.sha256 || '')
        || !Number.isFinite(duration) || duration <= 0 || !recording.timeline || !recording.clocks
        || Object.keys(recording.clocks).length !== scope.size) throw Error('씬 음성 연결 정보를 확인하지 못했습니다.')
    if (!isDeepStrictEqual(recording.timeline, audio.metadata.row_timeline)
        || !isDeepStrictEqual(recording.clocks, audio.metadata.scene_clocks))
        throw Error('씬 음성의 저장된 시간표와 연결 정보가 다릅니다.')
    let clockEnd = 0
    for (const n of [...scope].sort((a,b) => a-b)) {
        const clock = recording.clocks[n]
        if (!clock || !Number.isFinite(clock.start + clock.end) || Math.abs(clock.start - clockEnd) > .001
            || clock.end <= clock.start) throw Error('씬 음성 시작·종료 시간이 순서대로 연결되지 않습니다.')
        clockEnd = clock.end
    }
    if (Math.abs(clockEnd - duration) > .001) throw Error('씬 음성 종료 시간과 파일 길이가 다릅니다.')
    let previous = 0, count = 0
    for (const [index,row] of (project.project_payload.subtitles as any[]).entries()) {
        if (!scope.has(Number(row.scene_number)) || !String(row.text || '').trim()) continue
        const t = recording.timeline[index], clock = recording.clocks[Number(row.scene_number)]
        if (!clock || !t || t.text !== String(row.text).trim() || t.voice_id !== String(row.voice_id || row.voiceId || '')
            // v1 recordings predating speaker metadata still bind exact text/voice/time.
            // Current canonical character attribution is checked against mouth cues.
            || (row.dialogue_kind === 'dialogue' && (!subtitleDialogueSpeakerName(row)
                || (t.speaker !== undefined && t.speaker !== subtitleDialogueSpeakerName(row))))
            || ![t.start,t.end,clock.start,clock.end].every(Number.isFinite) || t.start < previous - .001 || t.end <= t.start
            || t.start < clock.start - .001 || t.end > clock.end + .001 || clock.end > duration + .001)
            throw Error(`${row.scene_number}씬의 저장 음성과 대사 시간 연결이 다릅니다.`)
        previous = t.end; count++
    }
    if (Object.keys(recording.timeline).length !== count || [...scope].some(n => {
        const clock = recording.clocks[n]
        return !clock || !Number.isFinite(clock.start + clock.end) || clock.start < 0 || clock.end <= clock.start || clock.end > duration + .001
    })) throw Error('씬 음성 시간표가 현재 요청과 다릅니다.')
    return recording
}

/** Only the absence of a full recording permits the scene-local path. Never hide a conflicting ID/revision. */
export function needsSceneRecording(project: any, assets: any[]) {
    const p = project.project_payload || {}, progress = project.progress_payload || {}
    return !p.audio_url && !p.tts_url && !progress.tts_asset_id && !p.subtitle_source_audio_id
        && !assets.some(a => a.asset_type === 'audio' && ['uploaded','assigned'].includes(a.status)
            && !['sfx','bgm','background'].includes(a.metadata?.audio_role))
}
