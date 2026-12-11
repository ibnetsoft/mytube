'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import { MEME_FPS, MemeProject, MemeScene, memeBackgrounds, memeCharacters, memeExpressions, memeMotions, memeShotAt, memeTimeline, memeVoiceLevel, newMemeProject, newMemeScene, validateMemeProject } from '@/lib/stdMemeAnimation'
import { drawMemeFrame } from '@/lib/stdMemeCanvas'
import { MemeAudio, exportMemeVideo } from '@/lib/stdMemeExport'
import { readMemeDraft, saveMemeDraft } from '@/lib/stdMemeDraft'

const control = 'mt-1 w-full rounded-xl border border-white/15 bg-[#101621] px-3 py-2.5 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-300'
const button = 'rounded-xl border border-white/15 px-4 py-2.5 text-sm transition hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed'
type Files = { music: File | null; voice: File | null }
function download(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000)
}
async function decode(file: File): Promise<AudioBuffer> {
    if (file.size > 30 * 1024 * 1024) throw Error('음원은 파일당 30MB 이하로 연결하세요.')
    const context = new AudioContext()
    try {
        const buffer = await context.decodeAudioData(await file.arrayBuffer())
        if (buffer.duration > 1800) throw Error('음원은 30분 이하로 연결하세요.')
        return buffer
    } finally { await context.close() }
}
export default function StdMemeStudio() {
    const [project, setProject] = useState<MemeProject | null>(null)
    const [selected, setSelected] = useState(''), [time, setTime] = useState(0), [playing, setPlaying] = useState(false)
    const [files, setFiles] = useState<Files>({ music: null, voice: null }), [buffers, setBuffers] = useState<MemeAudio>({ music: null, voice: null })
    const [loading, setLoading] = useState(true), [error, setError] = useState(''), [saved, setSaved] = useState(''), [audioBusy, setAudioBusy] = useState(false)
    const [exporting, setExporting] = useState(false), [progress, setProgress] = useState(0), [result, setResult] = useState<{ url: string; blob: Blob } | null>(null)
    const [lines, setLines] = useState('')
    const canvas = useRef<HTMLCanvasElement>(null), frame = useRef(0), cancel = useRef<AbortController | null>(null)
    const playback = useRef<{ context: AudioContext; nodes: AudioBufferSourceNode[]; started: number; offset: number } | null>(null)
    const alive = useRef(true), audioRevision = useRef(0), writeRevision = useRef(0), playRevision = useRef(0)
    const timeline = useMemo(() => project ? memeTimeline(project) : [], [project])
    const duration = (timeline.at(-1)?.endFrame || 0) / MEME_FPS
    const current = project?.scenes.find(s => s.id === selected) || project?.scenes[0]
    const locked = loading || exporting || audioBusy

    useEffect(() => {
        alive.current = true
        void (async () => {
            try {
                const draft = await readMemeDraft()
                const restored = draft ? validateMemeProject(draft.project) : newMemeProject()
                // Decode before adopting the draft so it cannot silently export without saved audio.
                const [music, voice] = await Promise.all([draft?.music ? decode(draft.music) : null, draft?.voice ? decode(draft.voice) : null])
                if (!alive.current) return
                setProject(restored); setSelected(restored.scenes[0].id)
                setFiles({ music: draft?.music || null, voice: draft?.voice || null }); setBuffers({ music, voice })
                setSaved(draft ? '이 브라우저의 편집본과 음원을 복원했습니다.' : '예제 3컷 · 자막과 캐릭터부터 바꿔 보세요.')
            } catch (e) {
                if (!alive.current) return
                setError(e instanceof Error ? e.message : '이전 편집본을 복원하지 못했습니다.')
                // Leave the stored draft untouched; autosaving starts only after a deliberate edit.
                const fresh = newMemeProject(); setProject(fresh); setSelected(fresh.scenes[0].id)
            } finally { if (alive.current) setLoading(false) }
        })()
        return () => { alive.current = false; cancel.current?.abort(); cancelAnimationFrame(frame.current); playback.current?.nodes.forEach(n => { try { n.stop() } catch {} }); void playback.current?.context.close() }
    }, [])
    useEffect(() => () => { if (result) URL.revokeObjectURL(result.url) }, [result])
    useEffect(() => {
        if (!project || loading || writeRevision.current === 0) return
        let active = true
        const timer = setTimeout(() => {
            void saveMemeDraft({ project, ...files }).then(() => { if (active) setSaved('이 브라우저에 편집본·음원을 저장했습니다.') }).catch(e => { if (active) setSaved(e.message) })
        }, 500)
        return () => { active = false; clearTimeout(timer) }
    }, [project, files, loading])
    useEffect(() => {
        if (canvas.current && project) drawMemeFrame(canvas.current, project, time, memeVoiceLevel(buffers.voice, time, project.voiceOffset, project.voiceVolume))
    }, [project, time, buffers])

    function stop() {
        playRevision.current++
        cancelAnimationFrame(frame.current)
        playback.current?.nodes.forEach(n => { try { n.stop() } catch {} })
        void playback.current?.context.close(); playback.current = null; setPlaying(false)
    }
    function change(next: MemeProject, focusId = selected) {
        try {
            const valid = validateMemeProject(next), focus = valid.scenes.find(s => s.id === focusId) || valid.scenes[0]
            stop(); writeRevision.current++; setProject(valid); setSelected(focus.id)
            setTime(memeTimeline(valid).find(s => s.scene.id === focus.id)!.startFrame / MEME_FPS)
            setError(''); setResult(null); setSaved('변경사항 저장 중…')
        }
        catch (e) { setError(e instanceof Error ? e.message : '설정을 확인하세요.') }
    }
    function patchScene(patch: Partial<MemeScene>) {
        if (project && current) change({ ...project, scenes: project.scenes.map(s => s.id === current.id ? { ...s, ...patch } : s) })
    }
    async function play() {
        if (!project) return
        stop(); setError('')
        const revision = playRevision.current
        const from = time >= duration - 1 / MEME_FPS ? 0 : time
        const context = new AudioContext(), nodes: AudioBufferSourceNode[] = []
        try {
            await context.resume()
            if (!alive.current || revision !== playRevision.current) { await context.close(); return }
            const started = context.currentTime + .04
            for (const role of ['music', 'voice'] as const) {
                const buffer = buffers[role], offset = from + project[`${role}Offset`]
                if (!buffer || offset >= buffer.duration || project[`${role}Volume`] === 0) continue
                const source = context.createBufferSource(), gain = context.createGain(); source.buffer = buffer; gain.gain.value = project[`${role}Volume`]
                source.connect(gain); gain.connect(context.destination); source.start(started, offset, Math.min(duration - from, buffer.duration - offset)); nodes.push(source)
            }
            playback.current = { context, nodes, started, offset: from }; setPlaying(true)
            let lastFrame = -1
            const tick = () => {
                if (!playback.current) return
                const t = from + Math.max(0, context.currentTime - started)
                const nextFrame = Math.floor(t * MEME_FPS)
                if (nextFrame !== lastFrame) { setTime(Math.min(nextFrame / MEME_FPS, duration - 1 / MEME_FPS)); lastFrame = nextFrame }
                if (t >= duration) { stop(); return }
                frame.current = requestAnimationFrame(tick)
            }
            tick()
        } catch (e) { nodes.forEach(n => { try { n.stop() } catch {} }); await context.close(); setError(e instanceof Error ? e.message : '미리보기 재생 실패') }
    }
    async function attach(role: keyof Files, file: File | null) {
        stop(); const revision = ++audioRevision.current; setAudioBusy(true); setError('')
        try {
            const buffer = file ? await decode(file) : null
            if (!alive.current || revision !== audioRevision.current) return
            writeRevision.current++; setFiles(old => ({ ...old, [role]: file })); setBuffers(old => ({ ...old, [role]: buffer })); setResult(null)
        } catch (e) { setError(e instanceof Error ? e.message : '음원을 읽지 못했습니다. 다른 WAV·MP3 파일을 사용하세요.') }
        finally { if (alive.current && revision === audioRevision.current) setAudioBusy(false) }
    }
    async function render() {
        if (!project || locked) return
        stop(); setExporting(true); setProgress(0); setError(''); setResult(null)
        const controller = new AbortController(); cancel.current = controller
        try {
            await document.fonts.ready
            const blob = await exportMemeVideo(project, buffers, controller.signal, n => { if (alive.current) setProgress(n) })
            if (alive.current) { setResult({ blob, url: URL.createObjectURL(blob) }); setSaved('영상 파일을 만들었습니다. 아래에서 재생·다운로드하세요.') }
        } catch (e) { if (alive.current) setError(controller.signal.aborted ? '출력을 취소했습니다. 편집본은 보존됩니다.' : e instanceof Error ? e.message : '영상 출력 실패') }
        finally { if (alive.current) setExporting(false); cancel.current = null }
    }
    if (!project || !current) return <main className="min-h-screen bg-[#10141e] p-8 text-white" role="status">편집본 불러오는 중…</main>
    const activeShot = memeShotAt(timeline, time)
    return <main className="min-h-screen bg-[#10141e] text-slate-100">
        <header className="border-b border-white/10 px-5 py-5 lg:px-8">
            <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-4">
                <div><Link href="/std" className="text-xs tracking-[.2em] text-slate-400 hover:text-white">AIR STUDIO / 영상 제작</Link><h1 className="mt-2 text-2xl font-bold">2D 밈 애니메이션</h1><p className="mt-1 text-sm text-slate-400">짧은 연기, 한마디 자막, 음악 박자를 연결하세요.</p></div>
                <div className="flex flex-wrap gap-2">
                    <Link href="/std/ai-chat" className="rounded-xl bg-lime-300 px-4 py-2.5 text-sm font-bold text-slate-950">주제로 2D 애니메이션 자동 제작</Link>
                    <button className={button} disabled={locked} onClick={() => download(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }), 'air-meme-project.json')}>편집본 JSON 저장</button>
                    <label className={`${button} cursor-pointer ${locked ? 'pointer-events-none opacity-40' : ''}`}>편집본 열기<input className="sr-only" type="file" accept=".json,application/json" disabled={locked} onChange={async e => {
                        const file = e.target.files?.[0]; e.target.value = ''; if (!file) return
                        try {
                            if (file.size > 150000) throw Error('편집본 JSON은 150KB 이하입니다.')
                            const next = validateMemeProject(JSON.parse(await file.text())); change(next, next.scenes[0].id); setFiles({ music: null, voice: null }); setBuffers({ music: null, voice: null }); setSaved('편집본을 열었습니다. JSON에는 음원이 포함되지 않으므로 사용할 음원을 다시 연결하세요.')
                        } catch (err) { setError(err instanceof Error ? err.message : '편집본 형식 오류') }
                    }} /></label>
                    <button className="rounded-xl bg-amber-300 px-5 py-2.5 text-sm font-bold text-slate-950 disabled:opacity-40" disabled={locked} onClick={() => void render()}>영상 만들기</button>
                </div>
            </div>
        </header>
        <div className="mx-auto grid max-w-[1500px] gap-6 p-5 lg:grid-cols-[minmax(0,1fr)_350px] lg:p-8">
            <section className="min-w-0 space-y-5" aria-label="영상 미리보기와 컷 편집">
                {error && <p role="alert" className="rounded-xl bg-red-500/15 p-4 text-sm text-red-200">{error}</p>}
                <div className="overflow-hidden rounded-2xl border border-white/10 bg-black/30 p-3">
                    <canvas ref={canvas} aria-label="2D 밈 애니메이션 미리보기" className={`mx-auto block max-h-[58vh] max-w-full rounded-xl ${project.aspect === '16:9' ? 'w-full' : 'w-auto'}`} />
                    <div className="flex items-center gap-3 px-1 pb-1 pt-4">
                        <button className={button} disabled={locked} onClick={() => playing ? stop() : void play()}>{playing ? '일시정지' : '재생'}</button>
                        <input aria-label="재생 위치" type="range" className="min-w-0 flex-1 accent-amber-300" min={0} max={Math.max(0, duration - 1 / MEME_FPS)} step={1 / MEME_FPS} value={Math.min(time, duration - 1 / MEME_FPS)} disabled={locked} onChange={e => { stop(); setTime(Number(e.target.value)) }} />
                        <span className="whitespace-nowrap text-xs tabular-nums text-slate-400">{time.toFixed(1)} / {duration.toFixed(1)}초</span>
                    </div>
                    <p className="px-2 text-xs text-slate-400">현재 컷: {activeShot.scene.label} · 24 fps · {project.aspect === '16:9' ? '1280 × 720' : '720 × 1280'}</p>
                </div>
                {exporting && <div role="status" className="rounded-xl border border-amber-300/30 p-4"><div className="flex items-center justify-between"><span>영상 출력 {Math.round(progress)}%</span><button className={button} onClick={() => cancel.current?.abort()}>출력 취소</button></div><progress aria-label="영상 출력 진행률" max={100} value={progress} className="mt-3 w-full accent-amber-300" /></div>}
                {result && <section className="space-y-3 rounded-2xl border border-emerald-300/25 bg-emerald-300/5 p-4" aria-label="완성 영상"><h2 className="font-semibold">출력 영상</h2><video src={result.url} controls playsInline className="mx-auto max-h-80 max-w-full rounded-lg" /><a className={`${button} inline-block`} href={result.url} download={`air-meme.${result.blob.type === 'video/mp4' ? 'mp4' : 'webm'}`}>영상 다운로드 · {(result.blob.size / 1024 / 1024).toFixed(1)}MB</a></section>}
                <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">컷 타임라인 <span className="text-sm font-normal text-slate-400">{project.scenes.length}컷</span></h2><button className={button} disabled={locked || project.scenes.length >= 120} onClick={() => { const scene = newMemeScene(); change({ ...project, scenes: [...project.scenes, scene] }, scene.id) }}>＋ 컷 추가</button></div>
                <div className="flex gap-3 overflow-x-auto pb-3" role="group" aria-label="컷 목록">
                    {timeline.map((shot, i) => <button key={shot.scene.id} data-meme-cut disabled={locked} aria-pressed={current.id === shot.scene.id} onClick={() => { stop(); setSelected(shot.scene.id); setTime(shot.startFrame / MEME_FPS) }} className={`min-w-40 max-w-48 shrink-0 rounded-xl border p-4 text-left ${current.id === shot.scene.id ? 'border-amber-300 bg-amber-300/10' : 'border-white/10 bg-[#181f2b] hover:border-white/30'}`}><span className="text-xs text-slate-400">{i + 1} · {(shot.startFrame / MEME_FPS).toFixed(1)}초 · {shot.scene.beats}박</span><strong className="mt-2 block truncate">{shot.scene.label || '새 컷'}</strong><span className="mt-1 line-clamp-2 block text-sm text-slate-300">{shot.scene.caption || '자막 없음'}</span></button>)}
                </div>
                <details className="rounded-xl border border-white/10 bg-[#181f2b] p-4"><summary className="cursor-pointer font-medium">자막 여러 줄로 컷 만들기</summary><p className="mt-3 text-xs text-slate-400">한 줄이 한 컷이 됩니다. 현재 컷의 캐릭터·연출과 박자 수를 사용해 뒤에 추가합니다.</p><textarea aria-label="컷별 자막 목록" value={lines} maxLength={12000} rows={4} className={control} onChange={e => setLines(e.target.value)} placeholder={'첫 번째 컷의 한마디\n두 번째 컷의 반응'} /><button className={`${button} mt-3`} disabled={locked || !lines.trim()} onClick={() => {
                    const captions = lines.split('\n').map(s => s.trim()).filter(Boolean)
                    const scenes = captions.map((caption, i) => ({ ...current, id: crypto.randomUUID(), label: `추가 컷 ${i + 1}`, caption }))
                    try { const next = validateMemeProject({ ...project, scenes: [...project.scenes, ...scenes] }); change(next, scenes[0].id); setLines('') } catch (e) { setError(e instanceof Error ? e.message : '컷 추가 실패') }
                }}>컷으로 추가</button></details>
                <p className="text-xs leading-6 text-slate-400" role="status">{saved}</p>
                {!files.music && !files.voice && <p className="text-xs text-amber-200">음원을 연결하기 전에는 무음 영상으로 출력됩니다.</p>}
                <p className="text-xs leading-6 text-slate-500">편집본과 연결한 음원은 이 브라우저에 저장됩니다. JSON은 다른 컴퓨터에서 다시 편집하는 용도이며 음원 파일은 따로 보관하세요. 원본 영상·캐릭터·음악을 자동으로 가져오지 않습니다.</p>
            </section>
            <aside className="space-y-5">
                <fieldset disabled={locked} className="space-y-4 rounded-2xl border border-white/10 bg-[#181f2b] p-5"><legend className="px-1 font-semibold">영상 설정</legend>
                    <label className="block text-sm">작품 제목<input className={control} value={project.title} maxLength={100} onChange={e => { if (e.target.value.trim()) change({ ...project, title: e.target.value }) }} /></label>
                    <div className="grid grid-cols-2 gap-3"><label className="text-sm">박자 BPM<input className={control} type="number" min={60} max={180} value={project.bpm} onChange={e => change({ ...project, bpm: Number(e.target.value) })} /></label><label className="text-sm">화면 비율<select className={control} value={project.aspect} onChange={e => change({ ...project, aspect: e.target.value as MemeProject['aspect'] })}><option value="16:9">가로 16:9</option><option value="9:16">세로 9:16</option></select></label></div>
                    <p className="text-xs leading-5 text-slate-400">BPM은 직접 맞춥니다. 컷 경계와 손·고개 동작이 같은 박자를 사용합니다. 최대 180초.</p>
                </fieldset>
                <fieldset disabled={locked} className="space-y-4 rounded-2xl border border-white/10 bg-[#181f2b] p-5"><legend className="px-1 font-semibold">선택한 컷</legend>
                    <label className="block text-sm">컷 이름<input className={control} value={current.label} maxLength={80} onChange={e => patchScene({ label: e.target.value })} /></label>
                    <label className="block text-sm">화면 자막<textarea aria-label="화면 자막" className={control} rows={3} value={current.caption} maxLength={100} onChange={e => patchScene({ caption: e.target.value })} /></label>
                    <div className="grid grid-cols-2 gap-3">
                        <label className="text-sm">길이 (박)<input className={control} type="number" min={1} max={16} value={current.beats} onChange={e => patchScene({ beats: Number(e.target.value) })} /></label>
                        <label className="text-sm">의상·배경 색<input type="color" className={`${control} h-11 p-1`} value={current.color} onChange={e => patchScene({ color: e.target.value })} /></label>
                        <label className="text-sm">주연<select className={control} value={current.character} onChange={e => patchScene({ character: e.target.value as MemeScene['character'] })}>{Object.entries(memeCharacters).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
                        <label className="text-sm">함께 등장<select className={control} value={current.partner} onChange={e => patchScene({ partner: e.target.value as MemeScene['partner'] })}><option value="none">혼자</option>{Object.entries(memeCharacters).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
                        <label className="text-sm">표정<select className={control} value={current.expression} onChange={e => patchScene({ expression: e.target.value as MemeScene['expression'] })}>{Object.entries(memeExpressions).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
                        <label className="text-sm">동작<select aria-label="동작" className={control} value={current.motion} onChange={e => patchScene({ motion: e.target.value as MemeScene['motion'] })}>{Object.entries(memeMotions).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
                        <label className="text-sm">배경<select className={control} value={current.background} onChange={e => patchScene({ background: e.target.value as MemeScene['background'] })}>{Object.entries(memeBackgrounds).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
                        <label className="text-sm">구도<select className={control} value={current.camera} onChange={e => patchScene({ camera: e.target.value as MemeScene['camera'] })}><option value="medium">미디엄</option><option value="close">가까이</option><option value="wide">넓게</option></select></label>
                    </div>
                    <div className="flex flex-wrap gap-2">{([-1, 1] as const).map(delta => <button key={delta} className={button} disabled={locked || project.scenes.findIndex(s => s.id === current.id) + delta < 0 || project.scenes.findIndex(s => s.id === current.id) + delta >= project.scenes.length} onClick={() => { const scenes = [...project.scenes], i = scenes.findIndex(s => s.id === current.id); [scenes[i], scenes[i + delta]] = [scenes[i + delta], scenes[i]]; change({ ...project, scenes }) }}>{delta < 0 ? '← 앞으로' : '뒤로 →'}</button>)}
                        <button className={button} onClick={() => { const copy = { ...current, id: crypto.randomUUID(), label: `${current.label} 복사`.slice(0, 80) }; const scenes = [...project.scenes]; scenes.splice(scenes.findIndex(s => s.id === current.id) + 1, 0, copy); change({ ...project, scenes }, copy.id) }}>복제</button>
                        <button className={`${button} text-red-300`} disabled={locked || project.scenes.length === 1} onClick={() => { const scenes = project.scenes.filter(s => s.id !== current.id); change({ ...project, scenes }); setSelected(scenes[0].id) }}>삭제</button>
                    </div>
                </fieldset>
                <fieldset disabled={locked} className="space-y-5 rounded-2xl border border-white/10 bg-[#181f2b] p-5"><legend className="px-1 font-semibold">음악·음성</legend>
                    {(['music', 'voice'] as const).map(role => <div className="space-y-3" key={role}>
                        <label className="block text-sm">{role === 'music' ? '배경음악' : '대사·노래 음성'}<input aria-label={role === 'music' ? '배경음악 파일' : '음성 파일'} type="file" accept="audio/*" className={`${control} text-xs`} onChange={e => { const file = e.target.files?.[0] || null; e.target.value = ''; if (file) void attach(role, file) }} /></label>
                        {files[role] && <p className="break-all text-xs text-amber-200">{files[role]!.name} · {buffers[role]?.duration.toFixed(1)}초 <button className="ml-2 underline" onClick={() => void attach(role, null)}>연결 해제</button></p>}
                        <div className="grid grid-cols-2 gap-3"><label className="text-xs">음원 시작 위치 (초)<input type="number" min={0} max={1800} step={.01} className={control} value={project[`${role}Offset`]} onChange={e => change({ ...project, [`${role}Offset`]: Number(e.target.value) })} /></label><label className="text-xs">음량 {Math.round(project[`${role}Volume`] * 100)}%<input aria-label={role === 'music' ? '음악 음량' : '음성 음량'} type="range" min={0} max={1} step={.01} className="mt-5 w-full accent-amber-300" value={project[`${role}Volume`]} onChange={e => change({ ...project, [`${role}Volume`]: Number(e.target.value) })} /></label></div>
                        {buffers[role] && project[`${role}Offset`] >= buffers[role]!.duration && <p className="text-xs text-amber-200">시작 위치가 음원 끝 이후입니다. 이 트랙은 무음으로 출력됩니다.</p>}
                    </div>)}
                    <p className="text-xs leading-5 text-slate-400">음성 크기에 따라 주연의 입이 움직입니다. 음소별 립싱크는 아닙니다. 음악은 입 동작에 사용하지 않습니다. 파일당 30MB·30분 이내.</p>
                </fieldset>
            </aside>
        </div>
    </main>
}
