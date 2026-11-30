import 'server-only'
import { getConfiguredElevenLabsKeys } from './elevenLabsKeys'

const model = 'eleven_text_to_sound_v3'
const rate = 24000
const maxBytes = 4 * 1024 * 1024
const endpoint = 'https://api.elevenlabs.io/v1/sound-generation?output_format=wav_24000'

export class SceneSoundProviderError extends Error {
    constructor(message: string, readonly status: number, readonly retryable: boolean, readonly canRegenerate = false) {
        super(message)
        this.name = 'SceneSoundProviderError'
    }
}

function invalidAudio(receivedFile = true): never {
    throw new SceneSoundProviderError('생성 응답에서 재생할 수 있는 효과음 WAV 파일을 확인하지 못했습니다.', 502, false, receivedFile)
}

function pcmChunks(audio: Buffer) {
    if (audio.length < 44 || audio.length > maxBytes || audio.toString('ascii', 0, 4) !== 'RIFF'
        || audio.toString('ascii', 8, 12) !== 'WAVE') invalidAudio()
    const riffSize = audio.readUInt32LE(4)
    // A streaming WAV can use unknown lengths until the binary response ends.
    const limit = riffSize === 0 || riffSize === 0xffffffff ? audio.length : 8 + riffSize
    if (limit > audio.length) invalidAudio()
    let channels = 0, samples: Buffer | undefined
    for (let offset = 12; offset + 8 <= limit;) {
        const tag = audio.toString('ascii', offset, offset + 4)
        const start = offset + 8
        let size = audio.readUInt32LE(offset + 4)
        if (tag === 'data' && (size === 0xffffffff || (size === 0 && (riffSize === 0 || riffSize === 0xffffffff)))) size = limit - start
        if (start + size > limit) invalidAudio()
        if (tag === 'fmt ') {
            if (size < 16 || channels) invalidAudio()
            const format = audio.readUInt16LE(start)
            const extensiblePcm = format === 0xfffe && size >= 40 && audio.readUInt16LE(start + 16) >= 22
                && audio.readUInt16LE(start + 18) === 16 && audio.toString('hex', start + 24, start + 40) === '0100000000001000800000aa00389b71'
            channels = audio.readUInt16LE(start + 2)
            if ((format !== 1 && !extensiblePcm) || (channels !== 1 && channels !== 2)
                || audio.readUInt32LE(start + 4) !== rate || audio.readUInt32LE(start + 8) !== rate * channels * 2
                || audio.readUInt16LE(start + 12) !== channels * 2 || audio.readUInt16LE(start + 14) !== 16) invalidAudio()
        } else if (tag === 'data') {
            if (samples || !size) invalidAudio()
            samples = audio.subarray(start, start + size)
        }
        offset = start + size + size % 2
    }
    if (!channels || !samples || samples.length % (channels * 2)) invalidAudio()
    return { channels, samples, frames: samples.length / (channels * 2) }
}

/** Read the actual duration, including when recovering an already-uploaded project asset. */
export function sceneSoundDuration(audio: Buffer): number {
    return pcmChunks(audio).frames / rate
}

// Inspect each channel independently so a short or one-sided transient survives.
// A DC offset, PCM quantization noise and isolated digital spikes are not useful effects.
function signalLevel(samples: Buffer, channels: number) {
    const frames = samples.length / (2 * channels)
    const blockFrames = rate / 100
    let peak = 0, loudestEnergy = 0, loudestFrame = -1
    for (let first = 0; first < frames; first += blockFrames) {
        const length = Math.min(blockFrames, frames - first)
        for (let channel = 0; channel < channels; channel++) {
            let sum = 0, squares = 0, min = 32767, max = -32768
            for (let i = 0; i < length; i++) {
                const value = samples.readInt16LE(((first + i) * channels + channel) * 2)
                sum += value
                squares += value * value
                min = Math.min(min, value)
                max = Math.max(max, value)
            }
            peak = Math.max(peak, -min, max)
            const mean = sum / length
            const acPeak = Math.max(max - mean, mean - min)
            const energy = squares - sum * mean
            // At least -48 dBFS peak and -60 dBFS RMS locally, with multiple samples carrying the signal.
            if (acPeak >= 128 && energy >= length * 32 ** 2 && energy >= 4 * acPeak ** 2
                && energy > loudestEnergy) {
                loudestEnergy = energy
                loudestFrame = first + Math.floor(length / 2)
            }
        }
    }
    return { peak, loudestFrame }
}

function boundedWav(raw: Buffer, seconds: number) {
    const { channels, samples, frames } = pcmChunks(raw)
    if (frames < rate * .02 || frames > rate * 31) invalidAudio()
    const count = Math.min(frames, Math.floor(seconds * rate + 1e-7))
    const size = count * channels * 2
    let slice = samples.subarray(0, size)
    let level = signalLevel(slice, channels)
    if (level.loudestFrame < 0 && count < frames) {
        // Especially below the provider's 0.5s minimum, the only audible hit may follow a silent lead-in.
        const { loudestFrame } = signalLevel(samples, channels)
        if (loudestFrame >= 0) {
            const start = Math.min(frames - count, Math.max(0, loudestFrame - Math.floor(count / 2)))
            slice = samples.subarray(start * channels * 2, start * channels * 2 + size)
            level = signalLevel(slice, channels)
        }
    }
    if (level.loudestFrame < 0) throw new SceneSoundProviderError(
        '생성된 파일에서 들을 수 있는 효과음을 확인하지 못했습니다. 다시 생성하면 새 요청으로 처리됩니다.', 502, false, true)
    const audio = Buffer.allocUnsafe(44 + size)
    audio.write('RIFF', 0)
    audio.writeUInt32LE(36 + size, 4)
    audio.write('WAVEfmt ', 8)
    audio.writeUInt32LE(16, 16)
    audio.writeUInt16LE(1, 20)
    audio.writeUInt16LE(channels, 22)
    audio.writeUInt32LE(rate, 24)
    audio.writeUInt32LE(rate * channels * 2, 28)
    audio.writeUInt16LE(channels * 2, 32)
    audio.writeUInt16LE(16, 34)
    audio.write('data', 36)
    audio.writeUInt32LE(size, 40)
    slice.copy(audio, 44)
    // Keep normal effects byte-exact. For quiet effects use one gain for both channels, capped at +12 dB.
    const gain = Math.min(4, 3277 / level.peak)
    if (gain > 1) {
        for (let i = 44; i < audio.length; i += 2) {
            audio.writeInt16LE(Math.round(audio.readInt16LE(i) * gain), i)
        }
    }
    return { audio, duration_seconds: count / rate, mime_type: 'audio/wav' as const, model_id: model }
}

async function readAudio(response: Response) {
    if (!response.body || Number(response.headers.get('content-length')) > maxBytes) {
        await response.body?.cancel()
        invalidAudio(false)
    }
    const reader = response.body.getReader(), parts: Buffer[] = []
    let size = 0
    try {
        while (true) {
            const { done, value } = await reader.read()
            if (done) break
            size += value.byteLength
            if (size > maxBytes) {
                await reader.cancel()
                invalidAudio(false)
            }
            parts.push(Buffer.from(value))
        }
    } finally { reader.releaseLock() }
    return Buffer.concat(parts, size)
}

/** Generate one effect. Unknown outcomes must retain the request rather than automatically charging again. */
export async function generateSceneSound(prompt: string, durationSeconds: number) {
    const text = typeof prompt === 'string' ? prompt.trim() : ''
    if (!text || text.length > 2000 || !Number.isFinite(durationSeconds)
        || durationSeconds < 1 / rate || durationSeconds > 30) {
        throw new SceneSoundProviderError('효과음 설명과 재생할 씬 구간을 확인해 주세요.', 400, true)
    }
    let keys: string[]
    try { keys = await getConfiguredElevenLabsKeys() }
    catch { throw new SceneSoundProviderError('효과음 생성 키 설정을 불러올 수 없습니다.', 503, true) }
    if (!keys.length) throw new SceneSoundProviderError('관리자 설정에 ElevenLabs 효과음 생성 키가 필요합니다.', 503, true)
    const signal = AbortSignal.timeout(65000)
    const request = JSON.stringify({ text, duration_seconds: Math.max(.5, durationSeconds), model_id: model, loop: false })
    try {
        for (const key of keys) {
            const response = await fetch(endpoint, {
                method: 'POST', redirect: 'error', cache: 'no-store', signal,
                headers: { 'Content-Type': 'application/json', Accept: 'audio/wav', 'xi-api-key': key }, body: request,
            })
            if (response.ok) return boundedWav(await readAudio(response), durationSeconds)
            await response.body?.cancel()
            // Only a definitive credential/payment refusal may try a different registered key.
            if ([401, 402, 403].includes(response.status)) continue
            if (response.status === 429) throw new SceneSoundProviderError('ElevenLabs 효과음 생성 한도에 도달했습니다.', 429, true)
            if ([400, 422].includes(response.status)) throw new SceneSoundProviderError('ElevenLabs에서 효과음 요청을 거절했습니다. 설명과 길이를 확인해 주세요.', 422, true)
            throw new SceneSoundProviderError('ElevenLabs의 생성 결과를 확인할 수 없습니다.', 502, false)
        }
    } catch (error) {
        if (error instanceof SceneSoundProviderError) throw error
        throw new SceneSoundProviderError(signal.aborted ? 'ElevenLabs 응답 대기 시간이 지났습니다.' : 'ElevenLabs의 생성 결과를 확인할 수 없습니다.',
            signal.aborted ? 504 : 502, false)
    }
    throw new SceneSoundProviderError('등록된 ElevenLabs 키의 효과음 생성 권한과 잔액을 확인해 주세요.', 503, true)
}
