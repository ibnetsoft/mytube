import { needsSceneRecording, validateSceneRecording, type SceneRecording } from './stdSceneRecordingContract'
import { subtitleDialogueSpeakerName } from './stdDialogueSceneIndex'
import { freezeFaceMotion } from './stdFaceMotionFreeze'
import { scenePanelSource } from './stdScenePanelSource'

import { lipSyncSceneStarts, recordedSceneClockEnd } from './stdRecordedSceneClock'
export { lipSyncSceneStarts, recordedSceneClockEnd } from './stdRecordedSceneClock'
import { selectNarrationAsset, assertNarrationIdentity } from './stdContentIdentity'
import { createHash } from 'crypto'
import { verifiedActorSpeech } from './stdBlenderSpeech'

export type SceneLipSyncContext = { recording: SceneRecording; scope: ReadonlySet<number> }

// Explicitly requested visual timing for Pacheon episode 2; recorded speech stays unchanged.
const PACHEON_EP2 = '1fdf20be-170f-4536-a329-fba1f5607b9d'
function pacheonVisualOverlap(project: any) {
    return project.id === PACHEON_EP2 && !lipSyncEnabled(project)
}

export function lipSyncEnabled(project: any) {
    return project.project_payload?.lipsync?.enabled === true
}

export function lipSyncPlan(project: any, scenes: any[], assets: any[], allowRecordedTail = false, local?: SceneLipSyncContext) {
    let subtitles = (project.project_payload?.subtitles || []).map((s: any) => ({ ...s, start: Number(s.start ?? s.start_num ?? s.start_time), end: Number(s.end ?? s.end_num ?? s.end_time), scene_number: Number(s.scene_number ?? s.scene ?? s.sceneNumber) }))
    if (local) {
        if (!needsSceneRecording(project, assets)) throw Error('전체 확정 음성 충돌을 씬 음성으로 우회할 수 없습니다.')
        validateSceneRecording(project, local.scope, local.recording)
        if (scenes.filter(scene => local.scope.has(Number(scene.scene_number))).length !== local.scope.size)
            throw Error('씬 음성의 요청 범위가 현재 씬과 다릅니다.')
        subtitles = subtitles.map((row: any, index: number) => ({...row, editor_row:index,
            ...(local.recording.timeline[index] ? {start:local.recording.timeline[index].start,end:local.recording.timeline[index].end} : {})})).filter((row: any) =>
                local.scope.has(row.scene_number) && String(row.text || '').trim())
        if (lipSyncEnabled(project) && subtitles.some((row: any) =>
            (row.dialogue_kind != null && !['dialogue', 'narration', 'thought'].includes(row.dialogue_kind))
            || (subtitleDialogueSpeakerName(row) && row.dialogue_kind !== 'dialogue' && row.dialogue_kind !== 'thought')))
            throw Error('씬 음성 립싱크의 대사 종류와 캐릭터 화자 연결을 확인해 주세요.')
    }
    const audio = local?.recording.audio ?? selectNarrationAsset(project, assets)
    if (!local) assertNarrationIdentity(project, audio, subtitles, allowRecordedTail)
    const timeline = local ? subtitles.map((row: any) => local.recording.timeline[row.editor_row]) : audio?.metadata?.subtitle_timeline
    if (!audio || !Array.isArray(timeline) || timeline.length !== subtitles.length) {
        throw new Error('자막의 저장+TTS를 먼저 완료해 대사별 실제 음성 시간을 확정해 주세요.')
    }
    const speed = project.project_payload?.tts_speed ?? project.progress_payload?.tts_speed
    if (!local && speed != null && Math.abs(Number(speed) - Number(audio.metadata.tts_speed)) > .001) {
        throw new Error('음성 속도가 바뀌었습니다. 저장+TTS로 다시 확정해 주세요.')
    }
    subtitles.forEach((s: any, i: number) => {
        const t = timeline[i]
        if (s.text?.trim() !== t.text?.trim() || String(s.voice_id || s.voiceId || '') !== String(t.voice_id || '')
            || Math.abs(Number(s.start) - Number(t.start)) > .12 || Math.abs(Number(s.end) - Number(t.end)) > .12) {
            throw new Error('자막·성우·시간이 저장된 TTS와 다릅니다. 저장+TTS로 다시 확정해 주세요.')
        }
        if (!Number.isFinite(Number(s.start)) || !Number.isFinite(Number(s.end)) || !Number.isFinite(t.start) || !Number.isFinite(t.end) || t.end <= t.start) throw new Error('실제 음성 시간이 유효하지 않습니다.')
        const recorded = audio.metadata.voice_segments?.[i]
        if (recorded && String(s.direction || '') !== String(recorded.direction || '')) throw new Error('음성 연출이 바뀌었습니다. 저장+TTS로 다시 확정해 주세요.')
        if (i > 0 && t.start < timeline[i - 1].end - .01) throw new Error('음성 시간이 겹칩니다. 저장+TTS로 다시 확정해 주세요.')
    })
    const total = local ? Number(audio.metadata.duration_seconds) : recordedSceneClockEnd(audio, allowRecordedTail)
    const selectedScenes = local ? scenes.filter(scene => local.scope.has(Number(scene.scene_number))) : scenes
    const starts = local ? selectedScenes.map(scene => local.recording.clocks[Number(scene.scene_number)].start) : lipSyncSceneStarts(project, scenes, audio, allowRecordedTail)
    if (starts.some((s, i) => !Number.isFinite(s) || (i > 0 && s < starts[i - 1]))) throw new Error('씬 순서와 음성 시간이 일치하지 않습니다.')
    return selectedScenes.map((scene, index) => {
        const shots = subtitles.flatMap((s: any, i: number) => s.dialogue_kind === 'dialogue' && Number(s.scene_number) === Number(scene.scene_number)
            ? [{ text: s.text, speaker: local ? subtitleDialogueSpeakerName(s) : s.dialogue_speaker || s.voice_id, voice_id: timeline[i].voice_id, start: timeline[i].start, end: timeline[i].end }] : [])
        const image = local ? scenePanelSource(project, scene, assets)?.image : assets.find(a => a.asset_type === 'image' && Number(a.scene_number) === Number(scene.scene_number) && ['uploaded', 'assigned'].includes(a.status))
        const start = starts[index]!, end = starts[index + 1] ?? total
        if (!pacheonVisualOverlap(project) && shots.some((s: any) => s.start < start - .001 || s.end > end + .001)) throw new Error(`${scene.scene_number}번 씬의 대사가 씬 구간을 벗어납니다.`)
        const identity = { scene_number: Number(scene.scene_number), start, end, shots, audio_id: audio.id, audio: audio.metadata, image_id: image?.id, image: image?.metadata }
        const fingerprint = createHash('sha256').update(JSON.stringify(identity)).digest('hex')
        return { ...identity, fingerprint, audio, image }
    }).filter(s => s.shots.length)
}

export function reviewedLipSyncAssets(project: any, scenes: any[], assets: any[], sceneScope?: ReadonlySet<number>, recording?: SceneRecording, fps = 24) {
    if (!lipSyncEnabled(project)) return new Map<number, any>()
    const recordingScope = recording ? new Set(Object.keys(recording.clocks).map(Number)) : undefined
    const plan = lipSyncPlan(project, scenes, assets, Boolean(sceneScope), recording && recordingScope ? {recording,scope:recordingScope} : undefined)
    const result = new Map<number, any>()
    for (const item of plan) {
        if (sceneScope && !sceneScope.has(item.scene_number)) continue
        if(!recording){
            const scene=scenes.find(s=>Number(s.scene_number)===item.scene_number)
            const selected=assets.find(a=>a.id===scene?.metadata?.video_asset_id)
            if(verifiedActorSpeech(project,scene,item.audio,selected)){
                result.set(item.scene_number,selected)
                continue
            }
        }
        if (recording && sceneScope) {
            const scene = scenes.find(scene => Number(scene.scene_number) === item.scene_number)
            const directions = scene?.metadata?.scene_effect_directions || []
            if (directions.some((direction: any) => direction.id === 'editor_mouth_motion')) {
                const rows = (project.project_payload.subtitles || []).flatMap((row: any, index: number) =>
                    Number(row.scene_number) === item.scene_number && recording.timeline[index]
                        ? [{...row, start:recording.timeline[index].start, end:recording.timeline[index].end, editor_row:index}] : [])
                const motion = freezeFaceMotion(directions, rows, {number:item.scene_number,start:item.start,end:item.end,fps})
                const art = scenePanelSource(project, scene, assets)
                if (!art || art.fingerprint !== motion?.fingerprint
                    || !/^[a-f0-9]{64}$/.test(art.image.metadata?.sha256 || art.image.metadata?.reviewed_source_sha256 || ''))
                    throw Error(`${item.scene_number}번 씬의 원화 ID·해시 또는 얼굴 좌표 연결이 다릅니다.`)
                const speech = motion.cues.filter(cue => cue.mode === 'editor_mouth_motion').flatMap(cue => cue.speech || [])
                if (rows.some((row: any) => row.dialogue_kind === 'dialogue'
                    && !speech.some(range => range.start === row.start && range.end === row.end)))
                    throw Error(`${item.scene_number}번 씬의 모든 대사에 화자별 입모양을 연결해 주세요.`)
                // The scene queue still validates selected video/state conflicts and the final frame clock.
                continue
            }
            if (scene?.metadata?.scene_panel_composition)
                throw Error(`${item.scene_number}번 씬의 패널 원화에 대사별 입모양을 연결해 주세요.`)
        }
        const ready = assets.find(a => a.asset_type === 'video' && ['uploaded', 'assigned'].includes(a.status)
            && a.metadata?.lipsync_fingerprint === item.fingerprint && a.metadata?.lipsync_reviewed === true
            && a.metadata?.ae_reviewed === true && a.metadata?.timing_locked === true)
        if (!ready) throw new Error(`${item.scene_number}번 씬의 현재 음성에 맞는 립싱크·AE 검수가 필요합니다.`)
        result.set(item.scene_number, ready)
    }
    return result
}
