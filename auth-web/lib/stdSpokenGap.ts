import { execFile } from 'child_process'
import { mkdtemp, writeFile, readFile, rm } from 'fs/promises'
import { tmpdir } from 'os'
import path from 'path'
import { promisify } from 'util'
import ffmpeg from 'ffmpeg-static'
const run=promisify(execFile), rate=44100
const encoder=process.env.FFMPEG_PATH || ffmpeg

/** Trim external quiet only. Internal pauses and source recordings stay intact. */
export async function joinWithSpokenGap(clips:Buffer[], gapSeconds=.17) {
    if(!encoder || !clips.length)throw Error('발화 간격을 구성할 음성이 없습니다.')
    const dir=await mkdtemp(path.join(tmpdir(),'air-spoken-gap-'))
    try {
        const parts:Buffer[]=[],durations:number[]=[],windows:any[]=[]
        for(let i=0;i<clips.length;i++) {
            const source=path.join(dir,'source.mp3'),decoded=path.join(dir,'decoded.pcm')
            await writeFile(source,clips[i])
            const result=await run(encoder,['-hide_banner','-nostdin','-y','-i',source,'-af','silencedetect=n=-42dB:d=0.01','-ar',String(rate),'-ac','1','-c:a','pcm_s16le','-f','s16le',decoded],{timeout:30000})
            const pcm=await readFile(decoded),seconds=pcm.length/2/rate
            const quiet=[...result.stderr.matchAll(/silence_start: ([\d.]+)[\s\S]*?silence_end: ([\d.]+)/g)].map(m=>[Number(m[1]),Number(m[2])])
            const onset=quiet[0]?.[0]<=.001?quiet[0][1]:0
            const ending=quiet.at(-1),offset=ending && ending[1]>=seconds-.002?ending[0]:seconds
            if(offset-onset<.05)throw Error(`발화 ${i+1}의 실제 음성 구간을 확인하지 못했습니다.`)
            const start=Math.max(0,Math.floor((onset-.02)*rate)),end=Math.min(pcm.length/2,Math.ceil((offset+.02)*rate))
            const lead=onset-start/rate,tail=end/rate-offset
            windows.push({source_seconds:seconds,source_onset:onset,source_offset:offset,trim_start:start/rate,trim_end:end/rate,lead,tail})
            parts.push(pcm.subarray(start*2,end*2))
        }
        const joined:Buffer[]=[]
        for(let i=0;i<parts.length;i++) {
            joined.push(parts[i])
            const gap=i<parts.length-1?Math.max(0,Math.round((gapSeconds-windows[i].tail-windows[i+1].lead)*rate)):0
            if(gap)joined.push(Buffer.alloc(gap*2))
            durations.push(parts[i].length/2/rate+gap/rate)
        }
        const source=path.join(dir,'joined.pcm'),output=path.join(dir,'narration.mp3')
        await writeFile(source,Buffer.concat(joined))
        await run(encoder,['-hide_banner','-loglevel','error','-nostdin','-y','-f','s16le','-ar',String(rate),'-ac','1','-i',source,'-c:a','libmp3lame','-b:a','128k','-write_xing','1',output],{timeout:60000})
        return {audioBuffer:await readFile(output),durations,speechWindows:windows,gapSeconds}
    } finally { await rm(dir,{recursive:true,force:true}) }
}
