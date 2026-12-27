import {execFile} from 'node:child_process'
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {promisify} from 'node:util'
import ffmpeg from 'ffmpeg-static'
import {japaneseReview,type Alignment} from './screenReviewNarration'

// Browser production receives a pitch-preserving, timed narration. Source clips never enter this filter.
export async function japaneseNarration(input:{audio:string;alignment:Alignment},signal:AbortSignal){
    const dir=await mkdtemp(join(tmpdir(),'review-ja-'))
    try{
        const {speed}=japaneseReview
        await writeFile(join(dir,'voice.mp3'),Buffer.from(input.audio,'base64'))
        await promisify(execFile)(process.env.FFMPEG_PATH||ffmpeg!,[
            '-nostdin','-loglevel','error','-protocol_whitelist','file','-f','mp3','-i','voice.mp3',
            '-vn','-af','atempo='+speed,'-c:a','libmp3lame','-b:a','128k','fast.mp3'
        ],{cwd:dir,windowsHide:true,signal,timeout:30000})
        const audio=await readFile(join(dir,'fast.mp3'))
        if(audio.length<1000||audio.length>3000000)throw Error('audio')
        const a=input.alignment
        return {audio:audio.toString('base64'),alignment:{characters:a.characters,
            character_start_times_seconds:a.character_start_times_seconds.map(t=>t/speed),
            character_end_times_seconds:a.character_end_times_seconds.map(t=>t/speed)}}
    }finally{await rm(dir,{force:true,recursive:true})}
}
