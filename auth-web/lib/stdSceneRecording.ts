import { createHash } from 'crypto'
import { assertAssetScope, assetContentIdentity, fileContentHash } from './stdContentIdentity'
import { mapVoicePerformance, voicePerformanceKey } from './stdVoicePerformance'
import { storageSourceForAsset } from './stdSceneMedia'
import { downloadGcsObject } from './gcsStorage'
import { persistTtsAudio } from './stdSegmentAudioCache'
import { finalizeNarrationMp3, silenceNarrationMp3 } from './stdNarrationMp3'
import { mp3FrameDuration } from './stdJoinMp3'

export type SceneRecording = {
    audio: any; timeline: Record<number, { text: string; voice_id: string; start: number; end: number }>
    clocks: Record<number, { start: number; end: number }>
}

function validateRecording(project: any, scope: ReadonlySet<number>, recording: SceneRecording) {
    const audio = recording.audio, duration = Number(audio?.metadata?.duration_seconds)
    assertAssetScope(project, audio)
    if (audio?.metadata?.contract !== 'scene_editor_recording/v1' || !/^[a-f0-9]{64}$/.test(audio.metadata.sha256 || '')
        || !Number.isFinite(duration) || duration <= 0 || !recording.timeline || !recording.clocks
        || Object.keys(recording.clocks).length !== scope.size) throw Error('씬 음성 연결 정보를 확인하지 못했습니다.')
    let previous = 0, count = 0
    for (const [index,row] of (project.project_payload.subtitles as any[]).entries()) {
        if (!scope.has(Number(row.scene_number)) || !String(row.text || '').trim()) continue
        const t = recording.timeline[index], clock = recording.clocks[Number(row.scene_number)]
        if (!clock || !t || t.text !== String(row.text).trim() || t.voice_id !== String(row.voice_id || row.voiceId || '')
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

export function sceneRecordingSources(project: any, scenes: any[], assets: any[], scope: ReadonlySet<number>) {
    const rows: any[] = project.project_payload?.subtitles || []
    const performances = mapVoicePerformance(rows, project.project_payload?.structure?.audio_performance)
    const speed = Number(project.project_payload?.tts_speed ?? project.progress_payload?.tts_speed ?? 1)
    const selected = scenes.filter(s => scope.has(Number(s.scene_number))).map(scene => {
        const number = Number(scene.scene_number)
        const speech = rows.flatMap((row: any, index: number) => {
            if (Number(row.scene_number) !== number || !String(row.text || '').trim()) return []
            const voice = String(row.voice_id || row.voiceId || '')
            const matches = assets.filter(a => a.project_id === project.id && a.asset_type === 'other'
                && ['uploaded','assigned'].includes(a.status) && a.metadata?.kind === 'vrew_segment_tts'
                && a.metadata.text === String(row.text).trim() && a.metadata.voice_id === voice
                && Number(a.metadata.tts_speed) === speed && String(a.metadata.direction || '') === String(row.direction || '')
                && voicePerformanceKey(a.metadata.voice_performance) === voicePerformanceKey(performances[index])
                && /^[a-f0-9]{64}$/.test(a.metadata.sha256 || '') && storageSourceForAsset(a))
                .sort((a,b) => String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)))
            const asset = matches[0]
            if (!asset) throw new Error(`${number}씬 ${index + 1}번 대사와 일치하는 저장 음성이 없습니다. 해당 대사의 문구·성우·연기 지시를 확인하고 음성을 저장해 주세요.`)
            assertAssetScope(project, asset)
            return [{ index, text: String(row.text).trim(), voice_id: voice, asset,
                plannedStart:Number(row.start_num ?? row.start_time ?? row.start), plannedEnd:Number(row.end_num ?? row.end_time ?? row.end) }]
        })
        const planned = speech.length ? speech.at(-1)!.plannedEnd - speech[0].plannedStart : Number(scene.duration_seconds)
        return { number, speech, silentSeconds: Number.isFinite(planned) && planned > 0 ? planned : 5 }
    })
    if (selected.length !== scope.size) throw new Error('요청한 씬을 찾을 수 없습니다.')
    return selected
}

/** Cache-only assembly: no model call and no project/subtitle/voice mutation. */
export async function prepareSceneRecording(db: any, project: any, scenes: any[], assets: any[], scope: ReadonlySet<number>): Promise<SceneRecording> {
    const sources = sceneRecordingSources(project, scenes, assets, scope)
    const fingerprint = createHash('sha256').update(JSON.stringify({ version:2, sources:sources.map(s => ({ number:s.number,
        duration:s.silentSeconds,
        rows:s.speech.map(r => ({ row:r.index, text:r.text, voice:r.voice_id, id:r.asset.id, sha:r.asset.metadata.sha256,
            start:r.plannedStart,end:r.plannedEnd })) })) })).digest('hex')
    const cached = assets.find(a => a.project_id === project.id && a.metadata?.kind === 'scene_editor_recording'
        && a.metadata.fingerprint === fingerprint && ['uploaded','assigned'].includes(a.status) && storageSourceForAsset(a))
    if (cached) {
        assertAssetScope(project, cached)
        return validateRecording(project, scope, { audio: cached, timeline: cached.metadata.row_timeline, clocks: cached.metadata.scene_clocks })
    }
    const clips: Buffer[] = []
    for (const scene of sources) {
        if (!scene.speech.length) clips.push(await silenceNarrationMp3(scene.silentSeconds))
        for (const row of scene.speech) {
            const source = storageSourceForAsset(row.asset)!
            const bytes = await downloadGcsObject({ bucket:source.gcsBucket, objectPath:source.gcsPath })
            if (fileContentHash(bytes) !== row.asset.metadata.sha256) throw new Error(`${scene.number}씬 ${row.index + 1}번 저장 음성 파일의 해시가 다릅니다.`)
            clips.push(bytes)
        }
    }
    const normalized = await finalizeNarrationMp3(clips)
    const timeline: SceneRecording['timeline'] = {}, clocks: SceneRecording['clocks'] = {}
    const aligned: Buffer[] = []
    let elapsed = 0, index = 0
    const padUntil = async (end: number, roundUp = false) => {
        if (end - elapsed < (roundUp ? 1e-7 : 1152 / 44100 / 2)) return
        const silence = await silenceNarrationMp3(end - elapsed, roundUp)
        aligned.push(silence)
        elapsed += mp3FrameDuration(silence)
    }
    for (const scene of sources) {
        const start = elapsed
        if (!scene.speech.length) { aligned.push(normalized.clips[index]); elapsed += normalized.durations[index++] }
        for (const row of scene.speech) {
            const target = start + row.plannedStart - scene.speech[0].plannedStart
            if (Number.isFinite(target)) await padUntil(target)
            const speechStart = elapsed
            aligned.push(normalized.clips[index])
            elapsed += normalized.durations[index++]
            timeline[row.index] = { text:row.text, voice_id:row.voice_id, start:speechStart, end:elapsed }
        }
        await padUntil(start + scene.silentSeconds, true)
        clocks[scene.number] = { start, end:elapsed }
    }
    const joined = await finalizeNarrationMp3(aligned)
    const sha256 = fileContentHash(joined.audioBuffer)
    const storage = await persistTtsAudio(`std/${project.id}/scene-audio/${fingerprint}.mp3`, joined.audioBuffer)
    const parentIds = sources.flatMap(s => s.speech.map(r => r.asset.id))
    const result = await db.from('std_project_assets').insert({ project_id:project.id, asset_type:'other', status:'uploaded',
        file_name:`scene-recording-${fingerprint.slice(0,16)}.mp3`, mime_type:'audio/mpeg', file_size:joined.audioBuffer.length,
        metadata:{ kind:'scene_editor_recording', contract:'scene_editor_recording/v1', fingerprint, ...storage, sha256,
            duration_seconds:elapsed, row_timeline:timeline, scene_clocks:clocks, parent_asset_ids:parentIds,
            content_identity:assetContentIdentity(project,{type:'scene_audio',parents:parentIds}) } }).select('*').single()
    if (result.error) throw result.error
    return validateRecording(project, scope, { audio:result.data, timeline, clocks })
}
