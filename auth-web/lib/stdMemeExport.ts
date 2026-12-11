import { MEME_FPS, MemeProject, memeTimeline, memeVoiceLevel, validateMemeProject } from './stdMemeAnimation'
import { drawMemeFrame } from './stdMemeCanvas'

export type MemeAudio = { music: AudioBuffer | null; voice: AudioBuffer | null }
export async function mixMemeAudio(project: MemeProject, buffers: MemeAudio): Promise<AudioBuffer | null> {
    if (!buffers.music && !buffers.voice) return null
    const duration = memeTimeline(project).at(-1)!.endFrame / MEME_FPS
    const context = new OfflineAudioContext(2, Math.round(duration * 48000), 48000)
    for (const role of ['music', 'voice'] as const) {
        const buffer = buffers[role], offset = project[`${role}Offset`], volume = project[`${role}Volume`]
        if (!buffer || offset >= buffer.duration || volume === 0) continue
        const source = context.createBufferSource(), gain = context.createGain()
        source.buffer = buffer; gain.gain.value = volume; source.connect(gain); gain.connect(context.destination)
        source.start(0, offset, Math.min(duration, buffer.duration - offset))
    }
    return context.startRendering()
}
export async function exportMemeVideo(project: MemeProject, buffers: MemeAudio, signal: AbortSignal, progress: (n: number) => void): Promise<Blob> {
    project = validateMemeProject(project)
    const { Output, Mp4OutputFormat, WebMOutputFormat, BufferTarget, CanvasSource, AudioBufferSource, canEncodeVideo, canEncodeAudio } = await import('mediabunny')
    signal.throwIfAborted()
    const mp4 = await canEncodeVideo('avc') && (!(buffers.voice || buffers.music) || await canEncodeAudio('aac'))
    if (!mp4 && (!await canEncodeVideo('vp9') || ((buffers.voice || buffers.music) && !await canEncodeAudio('opus')))) throw Error('영상 출력은 최신 Chrome 또는 Edge에서 지원합니다. 편집본 JSON을 저장한 뒤 지원 브라우저에서 열어 주세요.')
    const canvas = document.createElement('canvas'); drawMemeFrame(canvas, project, 0)
    const target = new BufferTarget(), output = new Output({ target, format: mp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat() })
    const video = new CanvasSource(canvas, { codec: mp4 ? 'avc' : 'vp9', bitrate: 4_000_000 })
    output.addVideoTrack(video, { frameRate: MEME_FPS })
    const audio = buffers.music || buffers.voice ? new AudioBufferSource({ codec: mp4 ? 'aac' : 'opus', bitrate: 192_000 }) : null
    if (audio) output.addAudioTrack(audio)
    let audioDone: Promise<void> | undefined, audioFailure: unknown
    try {
        const mixed = await mixMemeAudio(project, buffers); signal.throwIfAborted()
        await output.start()
        if (audio && mixed) audioDone = audio.add(mixed).then(() => audio.close()).catch(e => { audioFailure = e })
        const frames = memeTimeline(project).at(-1)!.endFrame
        for (let f = 0; f < frames; f++) {
            signal.throwIfAborted(); if (audioFailure) throw audioFailure
            const t = f / MEME_FPS
            drawMemeFrame(canvas, project, t, memeVoiceLevel(buffers.voice, t, project.voiceOffset, project.voiceVolume))
            await video.add(t, 1 / MEME_FPS)
            if (f % 12 === 0) { progress(f / frames * 100); await new Promise(resolve => setTimeout(resolve, 0)) }
        }
        video.close(); await audioDone; if (audioFailure) throw audioFailure
        signal.throwIfAborted(); await output.finalize(); progress(100)
        return new Blob([target.buffer!], { type: mp4 ? 'video/mp4' : 'video/webm' })
    } catch (e) { await output.cancel(); await audioDone; throw e }
}
