import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {join} from 'node:path'
import {copyFile,readFile,writeFile} from 'node:fs/promises'
import sharp from 'sharp'
import ffmpeg from 'ffmpeg-static'
import {collectReview} from './screenReviewSources'
import {matchDialogue} from './screenReviewMatcher'
import {chooseInserts,extractInserts} from './screenReviewDialogue'
import {subtitleFile} from './screenReviewNarration'
import {shoppingMp4Info} from './stdShoppingMedia'
import type {Part} from './webSeriesMedia'

const exec=promisify(execFile)
export type SceneClip={after:number;file:string;seconds:number;source:string}

// Only public promotional MP4s discovered by the title-matched provider parsers.
// Never follow a redirect to another host, accept a URL from the outline or pass a URL to ffmpeg.
async function promo(url:string,signal:AbortSignal) {
    const res=await fetch(url,{redirect:'error',signal,cache:'no-store'})
    const limit=64*1024*1024
    if(!res.ok||!res.body||Number(res.headers.get('content-length'))>limit)throw Error('promo')
    const reader=res.body.getReader(),chunks:Uint8Array[]=[]
    let size=0
    for(;;){
        const {done,value}=await reader.read()
        if(done)break
        if((size+=value.length)>limit){await reader.cancel();throw Error('promo')}
        chunks.push(value)
    }
    const bytes=Buffer.concat(chunks)
    if(bytes.toString('ascii',4,8)!=='ftyp')throw Error('mp4')
    return bytes
}

export async function seriesDialogue(title:string,parts:Part[],dir:string) {
    const signal=AbortSignal.timeout(95000)
    const media=await collectReview(title,AbortSignal.any([signal,AbortSignal.timeout(20000)]))
    const asset=media.assets.find(a=>a.kind==='video')
    if(!asset)return []
    const ff=(args:string[])=>exec(process.env.FFMPEG_PATH||ffmpeg!,['-nostdin','-y','-loglevel','error','-protocol_whitelist','file','-f','mov',...args],{cwd:dir,signal,timeout:24000})
    await writeFile(join(dir,'promo.mp4'),await promo(asset.url,signal))
    await ff(['-i','promo.mp4','-t','72','-vn','-ac','1','-ar','48000','-f','f32le','source.pcm',
        '-t','72','-vn','-ac','1','-ar','16000','speech.wav','-vf','fps=1,scale=192:108:force_original_aspect_ratio=decrease,pad=192:128:(ow-iw)/2:0,tile=8x9',
        '-frames:v','1','sheet.png'])
    const samples=await readFile(join(dir,'source.pcm'))
    const pcm=new Float32Array(samples.buffer,samples.byteOffset,samples.length/4)
    const tags=Array.from({length:72},(_,i)=>'<text x="'+(i%8*192+5)+'" y="'+(Math.floor(i/8)*128+124)+'">'+i+'s</text>').join('')
    const labels=Buffer.from('<svg width="1536" height="1152"><g fill="white" font-size="15">'+tags+'</g></svg>')
    const sheet=await sharp(join(dir,'sheet.png')).composite([{input:labels}]).jpeg().toBuffer()
    const wav=await readFile(join(dir,'speech.wav'))
    const lines=parts.map(p=>p.speech||'')
    const matches=await matchDialogue({title:media.name,lines},wav.toString('base64'),sheet.toString('base64'),signal)
    const duration=parts.reduce((t,p)=>t+p.seconds,0)
    const choices=extractInserts(matches,0,asset,0,pcm,after=>{
        if(after>=parts.length-1 || !/[.!?。？！]["'”’]?$/.test(lines[after]?.trim()||''))return
        return {frame:Math.round(parts.slice(0,after+1).reduce((t,p)=>t+p.seconds,0)*24),target:.075}
    })
    const clips:SceneClip[]=[]
    await copyFile(join(process.cwd(),'public/fonts/NotoSansKR-Bold.ttf'),join(dir,'NotoSansKR-Bold.ttf'))
    for(const {cut,after,audio} of chooseInserts(choices,duration)){
        const file='dialogue-'+after+'.mp4'
        const cues=cut.dialogue!.map(l=>({...l,text:('['+l.speaker+'] '+l.text).replace(/[<>{}\\\r\n]/g,' ')}))
        await writeFile(join(dir,'actor.srt'),subtitleFile(cues))
        await writeFile(join(dir,'actor.pcm'),new Uint8Array(audio.buffer,audio.byteOffset,audio.byteLength))
        const vf="fps=24,scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,subtitles=actor.srt:fontsdir=.:force_style='FontName=Noto Sans KR,FontSize=19,Outline=2,MarginV=24,Alignment=2'"
        await ff(['-ss',String(cut.start),'-i','promo.mp4','-f','f32le','-ar','48000','-ac','1','-i','actor.pcm',
            '-map','0:v:0','-map','1:a:0','-t',String(cut.seconds),'-vf',vf,'-c:v','libx264','-threads','2','-preset','ultrafast',
            '-crf','24','-pix_fmt','yuv420p','-c:a','aac','-b:a','96k',file])
        const info=shoppingMp4Info(await readFile(join(dir,file)),{width:1280,height:720})
        if(Math.abs(info.duration_seconds-cut.seconds)<.05)clips.push({after,file,seconds:info.duration_seconds,source:asset.source})
    }
    return clips
}
