/** Editable, frame-clock based 2D meme animation. No network/model calls. */
export const MEME_CONTRACT = 'air_meme_animation/v1'
export const MEME_FPS = 24
export const memeCharacters = { cat: '고양이', bear: '곰', rabbit: '토끼', robot: '로봇' } as const
export const memeMotions = { wave: '손 흔들기', nod: '고개 끄덕임', point: '손으로 강조', shrug: '어깨 으쓱', groove: '박자에 맞춘 손동작', hold: '잠깐 멈춤' } as const
export const memeExpressions = { smile: '웃음', surprise: '놀람', angry: '화남', sleepy: '졸림', neutral: '기본' } as const
export const memeBackgrounds = { studio: '단색 스튜디오', stage: '무대', room: '방', sunset: '노을' } as const
export type MemeScene = {
    id: string; label: string; beats: number; caption: string;
    character: keyof typeof memeCharacters; partner: 'none' | keyof typeof memeCharacters;
    motion: keyof typeof memeMotions; expression: keyof typeof memeExpressions;
    background: keyof typeof memeBackgrounds; color: string; camera: 'medium' | 'close' | 'wide';
}
export type MemeProject = {
    contract: typeof MEME_CONTRACT; title: string; bpm: number; aspect: '16:9' | '9:16';
    musicOffset: number; voiceOffset: number; musicVolume: number; voiceVolume: number;
    scenes: MemeScene[];
}
export type MemeShot = { scene: MemeScene; startFrame: number; endFrame: number }
export function newMemeScene(): MemeScene {
    return { id: crypto.randomUUID(), label: '새 컷', beats: 4, caption: '여기에 한마디!', character: 'cat', partner: 'none', motion: 'wave', expression: 'smile', background: 'studio', color: '#f5c84c', camera: 'medium' }
}
export function newMemeProject(): MemeProject {
    return { contract: MEME_CONTRACT, title: '오늘의 작은 반전', bpm: 120, aspect: '16:9', musicOffset: 0, voiceOffset: 0, musicVolume: .3, voiceVolume: .85,
        scenes: [
            { ...newMemeScene(), label: '발견', caption: '분명 잠깐만 쉬려고 했는데', motion: 'nod', background: 'room' },
            { ...newMemeScene(), label: '반응', caption: '벌써 이 시간이라고?', character: 'rabbit', expression: 'surprise', motion: 'shrug', color: '#a9ccff', camera: 'close' },
            { ...newMemeScene(), label: '반전', caption: '그래도 오늘은 여기까지!', character: 'bear', partner: 'cat', motion: 'groove', background: 'stage', color: '#cbb8ff', camera: 'wide' },
        ] }
}
export function validateMemeProject(raw: unknown): MemeProject {
    const p = raw as MemeProject
    const number = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
    const text = (v: unknown, max: number) => typeof v === 'string' && v.length <= max
    const member = (v: unknown, choices: object) => typeof v === 'string' && Object.hasOwn(choices, v)
    if (!p || p.contract !== MEME_CONTRACT || !text(p.title, 100) || !p.title.trim() || !number(p.bpm, 60, 180) || !['16:9', '9:16'].includes(p.aspect)
        || !number(p.musicOffset, 0, 1800) || !number(p.voiceOffset, 0, 1800) || !number(p.musicVolume, 0, 1) || !number(p.voiceVolume, 0, 1)
        || !Array.isArray(p.scenes) || !p.scenes.length || p.scenes.length > 120) throw Error('제목·박자·화면 비율과 컷 구성을 확인하세요.')
    const ids = new Set<string>()
    for (const s of p.scenes) {
        if (!s || !text(s.id, 80) || !s.id || ids.has(s.id) || !text(s.label, 80) || !text(s.caption, 100)
            || !number(s.beats, 1, 16) || !Number.isInteger(s.beats) || !member(s.character, memeCharacters)
            || !(s.partner === 'none' || member(s.partner, memeCharacters)) || !member(s.motion, memeMotions)
            || !member(s.expression, memeExpressions) || !member(s.background, memeBackgrounds)
            || typeof s.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(s.color) || !['medium', 'close', 'wide'].includes(s.camera)) throw Error('컷의 캐릭터·동작·자막·길이를 확인하세요.')
        ids.add(s.id)
    }
    if (memeTimeline(p).at(-1)!.endFrame > 180 * MEME_FPS) throw Error('한 영상은 최대 180초입니다. 컷이나 박자 수를 줄여 주세요.')
    // Retain only the public contract fields when importing untrusted JSON.
    return { contract: MEME_CONTRACT, title: p.title, bpm: p.bpm, aspect: p.aspect, musicOffset: p.musicOffset, voiceOffset: p.voiceOffset, musicVolume: p.musicVolume, voiceVolume: p.voiceVolume,
        scenes: p.scenes.map(s => ({ id: s.id, label: s.label, beats: s.beats, caption: s.caption, character: s.character, partner: s.partner, motion: s.motion, expression: s.expression, background: s.background, color: s.color, camera: s.camera })) }
}
export function memeTimeline(project: MemeProject): MemeShot[] {
    let beats = 0, frame = 0
    return project.scenes.map(scene => {
        const startFrame = frame
        beats += scene.beats
        frame = Math.round(beats * 60 / project.bpm * MEME_FPS)
        return { scene, startFrame, endFrame: frame }
    })
}
export function memeShotAt(shots: MemeShot[], seconds: number): MemeShot {
    const frame = Math.max(0, Math.floor(seconds * MEME_FPS + 1e-7))
    return shots.find(s => frame >= s.startFrame && frame < s.endFrame) || shots[shots.length - 1]
}
/** Voice amplitude animation, not phoneme recognition. Music never drives the mouth. */
export function memeVoiceLevel(buffer: AudioBuffer | null, seconds: number, offset: number, volume: number): number {
    if (!buffer || volume === 0) return 0
    const start = Math.floor((seconds + offset) * buffer.sampleRate)
    if (start < 0 || start >= buffer.length) return 0
    const samples = buffer.getChannelData(0), end = Math.min(start + 512, samples.length)
    let sum = 0
    for (let i = start; i < end; i++) sum += samples[i] * samples[i]
    return Math.min(1, Math.max(0, (Math.sqrt(sum / (end - start)) - .012) * 8 * volume))
}
