import { spawn } from 'child_process'
import { mkdtemp, readFile, writeFile, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import ffmpeg from 'ffmpeg-static'
import { createHash } from 'crypto'
import { bubblePixelBox, validateBubbleEdits, type EditableBubbles } from './stdEditableBubbles'

export const bubbleSha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex')
async function run(args: string[]) {
    if (!ffmpeg) throw Error('영상 합성기를 사용할 수 없습니다.')
    const binary = ffmpeg
    return await new Promise<string>((resolve, reject) => {
        const child = spawn(binary, ['-nostdin', '-y', '-v', 'error', ...args], { windowsHide: true })
        let error = '', output = ''
        const timer = setTimeout(() => { child.kill(); reject(Error('씬 영상 합성 시간이 초과되었습니다. 저장한 배치는 보존됩니다.')) }, 180_000)
        child.stderr.on('data', chunk => { error = (error + String(chunk)).slice(-2000) })
        child.stdout.on('data', chunk => { output = (output + String(chunk)).slice(-50000) })
        child.on('error', e => { clearTimeout(timer); reject(e) })
        child.on('close', code => { clearTimeout(timer); code === 0 ? resolve(output) : reject(Error('씬 영상 합성 실패: ' + error.slice(-400))) })
    })
}
/** Source assets are resolved and SHA-checked by the caller; no client paths or filter strings. */
export async function renderEditableBubbles(composition: EditableBubbles, clean: Buffer, images: Map<string, Buffer>) {
    validateBubbleEdits(composition, composition.cues.map(c => ({ id: c.id, box: c.box })))
    const dir = await mkdtemp(join(tmpdir(), 'air-bubbles-'))
    try {
        const base = join(dir, 'clean.mp4'), output = join(dir, 'edited.mp4')
        await writeFile(base, clean)
        const args = ['-i', base], filters: string[] = []
        for (const [i, cue] of composition.cues.entries()) {
            const image = images.get(cue.image_asset_id)
            if (!image || bubbleSha(image) !== cue.image_sha256) throw Error('말풍선 이미지가 달라졌습니다.')
            const file = join(dir, `bubble-${i}.png`); await writeFile(file, image)
            args.push('-loop', '1', '-framerate', String(composition.fps), '-i', file)
            const b = bubblePixelBox(cue.box, composition.width, composition.height), start = cue.start_frame / composition.fps, end = cue.end_frame / composition.fps
            const fadeIn = Math.min(cue.fade_in_frames || 0, cue.end_frame - cue.start_frame) / composition.fps
            const fadeOut = Math.min(cue.fade_out_frames || 0, cue.end_frame - cue.start_frame) / composition.fps
            filters.push(`[${i + 1}:v]scale=${b.width}:${b.height}:flags=lanczos,format=rgba${fadeIn ? `,fade=t=in:st=${start}:d=${fadeIn}:alpha=1` : ''}${fadeOut ? `,fade=t=out:st=${end - fadeOut}:d=${fadeOut}:alpha=1` : ''}[b${i}]`)
            filters.push(`[${i ? 'v' + (i - 1) : '0:v'}][b${i}]overlay=${b.x}:${b.y}:enable='gte(t,${start})*lt(t,${end})':eof_action=pass[v${i}]`)
        }
        args.push('-filter_complex_threads', '1', '-filter_complex', filters.join(';'), '-map', `[v${composition.cues.length - 1}]`, '-an',
            '-frames:v', String(composition.frames), '-r', String(composition.fps), '-c:v', 'libx264', '-threads', '2', '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', output)
        args.splice(args.length - 1, 0, '-progress', 'pipe:1')
        const progress = await run(args), frames = [...progress.matchAll(/^frame=(\d+)/gm)].at(-1)?.[1]
        if (Number(frames) !== composition.frames) throw Error('출력 영상의 프레임 수가 대사 시간과 다릅니다.')
        await run(['-i', output, '-f', 'null', '-'])
        return await readFile(output)
    } finally { await rm(dir, { recursive: true, force: true }) }
}
