import { execFile } from 'child_process'
import { mkdtemp, writeFile, readFile, rm } from 'fs/promises'
import { tmpdir } from 'os'
import path from 'path'
import { promisify } from 'util'
import { createHash } from 'crypto'
import ffmpeg from 'ffmpeg-static'
import { joinMp3Segments, mp3FrameDuration } from './stdJoinMp3'

const run = promisify(execFile)

export async function silenceNarrationMp3(seconds: number, roundUp = false) {
    if (!ffmpeg || !Number.isFinite(seconds) || seconds <= 0 || seconds > 3600) throw new Error('무음 씬 길이를 확인해 주세요.')
    const directory = await mkdtemp(path.join(tmpdir(), 'air-scene-silence-'))
    try {
        const output = path.join(directory, 'silence.mp3')
        await run(ffmpeg, ['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','anullsrc=r=44100:cl=mono',
            '-t',String(seconds + .1),'-c:a','libmp3lame','-b:a','128k',output], {timeout:30000})
        const frames = joinMp3Segments([await readFile(output)])
        mp3FrameDuration(frames)
        let offset = 0
        const count = Math.max(1, roundUp ? Math.ceil(seconds * 44100 / 1152 - 1e-7) : Math.round(seconds * 44100 / 1152))
        for (let i = 0; i < count; i++) {
            if (offset + 4 > frames.length || frames[offset+2] >> 4 !== 9 || ((frames[offset+2] >> 2) & 3) !== 0)
                throw new Error('무음 음성 프레임을 확인하지 못했습니다.')
            offset += Math.floor(144 * 128000 / 44100) + ((frames[offset+2] >> 1) & 1)
        }
        return frames.subarray(0, offset)
    } finally { await rm(directory, {recursive:true,force:true}) }
}

// MP3 frames with different sample rates/channel layouts cannot safely share a
// media-element timeline. Keep compatible recordings encoded; normalize only
// incompatible clips, then write one accurate seek/duration header for the join.
export async function finalizeNarrationMp3(clips: Buffer[]) {
    if (!ffmpeg) throw new Error('Narration audio encoder is unavailable')
    const directory = await mkdtemp(path.join(tmpdir(), 'air-narration-'))
    try {
        const frames: Buffer[] = []
        const normalized = new Map<string, Buffer>()
        for (let index = 0; index < clips.length; index++) {
            let clip = joinMp3Segments([clips[index]])
            mp3FrameDuration(clip) // reject truncated/invalid inputs before replacing any saved narration
            const version = (clip[1] >> 3) & 3
            const rate = (clip[2] >> 2) & 3
            const mono = (clip[3] >> 6) === 3
            if (version !== 3 || rate !== 0 || !mono) {
                const key = createHash('sha256').update(clip).digest('hex')
                let converted = normalized.get(key)
                if (!converted) {
                    const source = path.join(directory, 'source.mp3'), output = path.join(directory, 'normalized.mp3')
                    await writeFile(source, clip)
                    await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', source,
                        '-map', '0:a:0', '-ar', '44100', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '128k', output], { timeout: 30000 })
                    converted = joinMp3Segments([await readFile(output)])
                    normalized.set(key, converted)
                }
                clip = converted
            }
            frames.push(clip)
        }
        const source = path.join(directory, 'joined.mp3'), output = path.join(directory, 'narration.mp3')
        await writeFile(source, Buffer.concat(frames))
        await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', source,
            '-map', '0:a:0', '-c:a', 'copy', '-write_xing', '1', output], { timeout: 60000 })
        return { audioBuffer: await readFile(output), durations: frames.map(mp3FrameDuration), clips: frames }
    } finally {
        await rm(directory, { recursive: true, force: true })
    }
}

// Some TTS providers do not expose a synthesis speed. Change tempo without
// changing pitch before the clip is cached or measured for the timeline.
export async function changeMp3Tempo(input: Buffer, speed: number) {
    if (!Number.isFinite(speed) || speed < 0.7 || speed > 1.2) throw new Error('Invalid speech tempo')
    if (speed === 1) return input
    if (!ffmpeg) throw new Error('Narration audio encoder is unavailable')
    const directory = await mkdtemp(path.join(tmpdir(), 'air-tempo-'))
    try {
        const source = path.join(directory, 'source.mp3'), output = path.join(directory, 'tempo.mp3')
        await writeFile(source, input)
        await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', source, '-filter:a', `atempo=${speed}`, '-ar', '44100', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '128k', output], { timeout: 60000 })
        const result = await readFile(output)
        mp3FrameDuration(joinMp3Segments([result]))
        return result
    } finally { await rm(directory, { recursive: true, force: true }) }
}
