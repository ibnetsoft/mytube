import {weeklyDesign,weeklyCell,weeklyFrame,openingMotion} from './dailyFortuneWeekly'
import sharp from 'sharp'
import {parse} from 'opentype.js'
import {readFileSync,existsSync,mkdtempSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs'
import {join,resolve,sep,basename} from 'node:path'
import {tmpdir} from 'node:os'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import ffmpeg from 'ffmpeg-static'
import {FORTUNE_SIGNS,FORTUNE_VERSION,fortuneHash,type FortuneContent,type FortuneSettings} from './dailyFortune'

const execute=promisify(execFile),ink='#132039',gold='#a77c37'
const asset=(relative:string)=>{const file=[join(process.cwd(),relative),join(process.cwd(),'auth-web',relative)].find(existsSync);if(!file)throw Error('운세 이미지 제작 자산을 확인하세요.');return file}
let font:ReturnType<typeof parse>|undefined
function getFont(){if(!font){const b=readFileSync(asset('public/fonts/NotoSansKR-Bold.ttf'));font=parse(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength))}return font}
function outline(text:string,x:number,y:number,size:number,color=ink){
    const f=getFont();if(Array.from(text).some(c=>c!==' '&&!f.charToGlyphIndex(c)))throw Error('운세 본문에 표시할 수 없는 문자가 있습니다.')
    const p=f.getPath(text,x,y,size)
    const commands=p.commands.map(c=>{
        if(c.type==='Z')return'Z'
        if(c.type==='Q')return`Q${c.x1.toFixed(2)},${c.y1.toFixed(2)} ${c.x.toFixed(2)},${c.y.toFixed(2)}`
        if(c.type==='C')return`C${c.x1.toFixed(2)},${c.y1.toFixed(2)} ${c.x2.toFixed(2)},${c.y2.toFixed(2)} ${c.x.toFixed(2)},${c.y.toFixed(2)}`
        return`${c.type}${c.x.toFixed(2)},${c.y.toFixed(2)}`
    }).join(' ')
    return{svg:`<path fill="${color}" d="${commands}"/>`,bounds:p.getBoundingBox()}
}
function centered(text:string,y:number,size:number,color=ink){return outline(text,(1080-getFont().getAdvanceWidth(text,size))/2,y,size,color).svg}
function wrap(text:string,size:number,width:number){
    const f=getFont(),result:string[]=[];let line=''
    for(const word of text.split(/\s+/)){
        if(f.getAdvanceWidth(word,size)>width)throw Error('운세 단어가 이미지 칸보다 깁니다.')
        const next=line?line+' '+word:word
        if(line&&f.getAdvanceWidth(next,size)>width){result.push(line);line=word}else line=next
    }
    if(line)result.push(line);return result
}
export const fortuneTypography={outline,centered,wrap}
let iconCache:Promise<Buffer[]>|undefined
async function icons(){
    if(!iconCache)iconCache=(async()=>{
        const source=readFileSync(asset('assets/daily-fortune/zodiac-atlas.png')),m=await sharp(source).metadata()
        if(!m.hasAlpha||!m.width||!m.height)throw Error('동물 아이콘의 투명 원본을 확인하세요.')
        return Promise.all(Array.from({length:12},async(_,i)=>{
            const x=Math.floor(i%4*m.width!/4),right=Math.floor((i%4+1)*m.width!/4),y=Math.floor(Math.floor(i/4)*m.height!/3),bottom=Math.floor((Math.floor(i/4)+1)*m.height!/3)
            const cell=await sharp(source).extract({left:x,top:y,width:right-x,height:bottom-y}).png().toBuffer()
            return sharp(cell).trim().resize(48,48,{fit:'contain',background:'#00000000'}).png().toBuffer()
        }))
    })();return iconCache
}
export async function renderFortuneImage(content:FortuneContent,emphasis?:'sign'|'lead',weekly=false){
    const design=weekly?weeklyDesign(content.day):undefined, theme=design?.theme
    const start=theme?78:72
    if(content.contract!==FORTUNE_VERSION||content.cards.length!==12||content.cards.some((c,i)=>c.sign!==FORTUNE_SIGNS[i]||c.sha256!==fortuneHash(c.text)))throw Error('운세 순서·본문 원본이 다릅니다.')
    const gridTop=160,rowHeight=278,colWidth=504,gridLeft=36
    let size=27,lines:string[][]=[]
    for(;size>=23;size-=.5){
        lines=content.cards.map(c=>wrap(c.text,size,464))
        if(lines.every(rows=>rows.length<=9&&start+(rows.length-1)*(size+1.4)+5<=rowHeight-4))break
    }
    if(size<23)throw Error('운세 본문이 칸을 넘습니다. 글을 줄이거나 잘라내지 않고 다시 구성해야 합니다.')
    const marks:string[]=[]
    const layout:any[]=[]
    for(let i=0;i<12;i++){
        const x=gridLeft+(i%2)*colWidth,y=gridTop+Math.floor(i/2)*rowHeight
        if(theme)marks.push(weeklyCell(theme,x,y))
        marks.push(outline(content.cards[i].sign,x+80,y+44,39,theme?.dark??(emphasis?'#005b58':ink)).svg)
        if(emphasis==='sign')marks.push(`<rect x="${x+(theme?73:61)}" y="${y+9}" height="38" width="${theme?4:6}" rx="${theme?2:3}" fill="${theme?.accent??'#00746b'}"/>`)
        const bounds=[]
        for(let n=0;n<lines[i].length;n++){
            const p=outline(lines[i][n],x+18,y+start+n*(size+1.4),size,emphasis==='lead'&&n===0?(theme?.accent??'#00605b'):ink)
            if(p.bounds.x1<x+15||p.bounds.x2>x+colWidth-15||p.bounds.y2>y+rowHeight-4)throw Error('운세 글자가 칸 경계를 넘습니다.')
            bounds.push(p.bounds);marks.push(p.svg)
        }
        layout.push({...(design?{theme:design.theme.name,motion_slot:design.order.indexOf(i)}:{}),emphasis,sign:content.cards[i].sign,text:content.cards[i].text,font_size:size,lines:lines[i],cell:{x,y,width:colWidth,height:rowHeight},bounds,icon:{x:x+18,y:y+(theme?4:3),width:48,height:48}})
    }
    const grid=Array.from({length:7},(_,r)=>`<path d="M36 ${gridTop+r*rowHeight}H1044" stroke="${gold}" stroke-width="1.5"/>`).join('')+`<path d="M36 ${gridTop}V${gridTop+6*rowHeight}M540 ${gridTop}V${gridTop+6*rowHeight}M1044 ${gridTop}V${gridTop+6*rowHeight}" stroke="${gold}" stroke-width="1.5"/>`
    const corners=Array.from({length:4},(_,i)=>{const x=i%2?1014:18,y=i<2?20:1854;return`<g transform="translate(${x},${y})" fill="none" stroke="${gold}" stroke-width="2"><path d="M0 0h48v24H24v24H0ZM12 12h24v24H12Z"/></g>`}).join('')
    const bg=theme?Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920">${weeklyFrame(theme)}${centered(content.title,81,68,'#fffdf3')}${centered(content.day.replaceAll('-','.'),131,32,theme.gold)}${marks.join('')}${centered('가볍게 참고하는 일반 운세',1882,24,theme.dark)}</svg>`):Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><defs><pattern id="paper" width="13" height="13" patternUnits="userSpaceOnUse"><rect width="13" height="13" fill="#fbf3e2"/><path d="M0 2h3M7 8h2" stroke="#dbcaac" opacity=".18" stroke-width=".7"/></pattern></defs><rect width="1080" height="1920" fill="url(#paper)"/><rect x="28" y="28" width="1024" height="1864" fill="none" stroke="${gold}" stroke-width="2"/>${corners}${centered(content.title,105,65)}${centered(content.day.replaceAll('-','.'),141,23,gold)}${grid}${marks.join('')}${centered('가볍게 참고하는 일반 운세',1882,23,gold)}</svg>`)
    const art=await icons()
    const background=theme?await sharp(bg,{limitInputPixels:3_000_000}).png().toBuffer():bg
    const png=await sharp(background).composite(layout.map((r,i)=>({input:art[i],left:r.icon.x,top:r.icon.y}))).png().toBuffer()
    const jpeg=await sharp(png).jpeg({quality:94,chromaSubsampling:'4:4:4'}).toBuffer()
    const motion=design?await openingMotion(background,art,layout.map(r=>r.icon),design):undefined
    return{png,jpeg,layout,motion,width:1080,height:1920,template:theme?'zodiac_grid_2x6/weekly-v1':'zodiac_grid_2x6/v1',sha256:fortuneHash(png)}
}

/** Original, locally composed soft pad/bell score; no vocals, sampled recording or paid API. */
export function fortuneMusicWav(seconds:number){
    if(![15,30,45,60].includes(seconds))throw Error('배경음 길이를 확인하세요.')
    const rate=32000,n=seconds*rate,samples=new Float32Array(n)
    const chords=[[130.8128,164.8138,195.9977,246.9417],[110,146.8324,164.8138,220],[130.8128,174.6141,220,261.6256],[123.4708,146.8324,195.9977,246.9417]]
    const melody=[523.2511,587.3295,659.2551,587.3295,391.9954,440,523.2511,440]
    for(let i=0;i<n;i++){
        const t=i/rate;let v=0
        for(let k=0;k<Math.ceil(seconds/6);k++){
            const u=t-k*6;if(u<0||u>10)continue
            const env=(1-Math.exp(-u*1.4))*Math.exp(-u*.34)
            for(const f of chords[k%4])v+=.035*env*(Math.sin(2*Math.PI*f*t)+.10*Math.sin(2*Math.PI*f*2*t))
        }
        const beat=Math.floor(t/1.5),u=t-beat*1.5,f=melody[beat%8],env=(1-Math.exp(-u*22))*Math.exp(-u*2.2)
        v+=.055*env*(Math.sin(2*Math.PI*f*t)+.15*Math.sin(2*Math.PI*f*2*t))
        samples[i]=v*Math.min(1,t/1.2,(seconds-t)/1.8)
    }
    let peak=0;for(const sample of samples)peak=Math.max(peak,Math.abs(sample));const gain=.7/Math.max(.001,peak)
    const data=Buffer.alloc(44+n*2);data.write('RIFF');data.writeUInt32LE(data.length-8,4);data.write('WAVEfmt ',8);data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);data.writeUInt32LE(rate,24);data.writeUInt32LE(rate*2,28);data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);data.write('data',36);data.writeUInt32LE(n*2,40)
    for(let i=0;i<n;i++)data.writeInt16LE(Math.round(Math.max(-.9,Math.min(.9,samples[i]*gain))*32767),44+i*2)
    return data
}
export async function renderFortuneVideo(png:Buffer,settings:FortuneSettings,intro?:{png:Buffer;seconds:number},score?:Buffer,motion?:Awaited<ReturnType<typeof openingMotion>>){
    if(intro&&motion)throw Error('운세 시작 화면을 하나만 선택하세요.')
    if(intro&&(!Number.isFinite(intro.seconds)||intro.seconds<1||intro.seconds>settings.duration-5))throw Error('카드 선택 화면의 길이를 확인하세요.')
    const binary=process.env.FFMPEG_PATH||ffmpeg
    if(!binary)throw Error('운세 영상 출력기를 확인하세요.')
    const home=resolve(mkdtempSync(join(tmpdir(),'air-fortune-')))
    try{
        const picture=join(home,'image.png'),audio=join(home,'music.wav'),target=join(home,'fortune.mp4');writeFileSync(picture,png)
        const command=['-v','error','-y','-loop','1','-framerate','24','-i',picture]
        if(intro){const cover=join(home,'intro.png');writeFileSync(cover,intro.png);command.push('-loop','1','-framerate','24','-i',cover)}
        if(motion){
            const tiles=join(home,'motion.rgba')
            writeFileSync(tiles,motion.pixels)
            command.push('-f','rawvideo','-pixel_format','rgba','-video_size',`${motion.width}x${motion.height}`,'-framerate','24','-i',tiles)
        }
        if(settings.music==='gentle'){writeFileSync(audio,score||fortuneMusicWav(settings.duration));command.push('-i',audio,'-af',`volume=${settings.music_volume},afade=t=in:d=0.6,afade=t=out:st=${settings.duration-1.2}:d=1.2`,'-c:a','aac','-b:a','128k')}
        else command.push('-f','lavfi','-i','anullsrc=r=32000:cl=mono','-c:a','aac','-b:a','32k')
        if(intro)command.push('-filter_complex',`[1:v]trim=duration=${intro.seconds},setpts=PTS-STARTPTS[a];[0:v]trim=duration=${settings.duration-intro.seconds},setpts=PTS-STARTPTS[b];[a][b]concat=n=2:v=1:a=0[v]`,'-map','[v]','-map','2:a:0')
        if(motion)command.push('-force_key_frames','6','-filter_complex',`[0:v]format=yuv420p[paper];[1:v]format=yuva420p[tile];[paper][tile]overlay=x='${motion.x}':y='${motion.y}':eof_action=pass:repeatlast=0[v]`,'-map','[v]','-map','2:a:0')
        command.push('-t',String(settings.duration),'-r','24','-c:v','libx264','-preset','veryfast','-tune','stillimage','-crf','21','-pix_fmt','yuv420p','-threads','2','-movflags','+faststart',target)
        await execute(binary,command,{timeout:120000,maxBuffer:512000,windowsHide:true})
        return readFileSync(target)
    }finally{if(home.startsWith(resolve(tmpdir())+sep)&&basename(home).startsWith('air-fortune-')){for(const name of ['image.png','music.wav','fortune.mp4','intro.png','motion.rgba']){const file=join(home,name);if(existsSync(file))unlinkSync(file)}rmdirSync(home)}}
}
