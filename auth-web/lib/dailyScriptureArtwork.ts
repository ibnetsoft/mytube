import sharp from 'sharp'
import {fortuneTypography as type} from './dailyFortuneMedia'
import {fortuneHash} from './dailyFortune'
import type {ScriptureContent} from './dailyScriptureContent'
const ink='#263b42',gold='#a78042'
export function scriptureLayout(content:ScriptureContent){
    if(content.contract!=='daily_scripture/v1'||content.cards.length!==1||content.cards[0].sha256!==fortuneHash(content.cards[0].text)||!/^(Psalm|Proverbs) \d{1,3}:\d{1,3}$/.test(content.cards[0].sign))throw Error('성경 원문·장절을 확인하세요.')
    let size=66,lines:string[]=[]
    for(;size>=40;size-=1){lines=type.wrap(content.cards[0].text,size,824);if(lines.length*(size+20)<=710)break}
    if(size<40)throw Error('말씀 글자가 화면 경계를 넘습니다.')
    const lineHeight=size+20,top=800-lines.length*lineHeight/2,paths:string[]=[],bounds:any[]=[]
    lines.forEach((line,i)=>{const g=type.outline(line,128,top+i*lineHeight,size,ink);if(g.bounds.x1<120||g.bounds.x2>960||g.bounds.y1<350||g.bounds.y2>1280)throw Error('말씀 글자가 잘렸습니다.');paths.push(g.svg);bounds.push(g.bounds)})
    return{paths,layout:[{sign:content.cards[0].sign,text:content.cards[0].text,lines,font_size:size,bounds,cell:{x:120,y:350,width:840,height:930}}]}
}
export async function renderScriptureImage(content:ScriptureContent){
    const {paths,layout}=scriptureLayout(content),c=(v:string,y:number,s:number,color=ink)=>type.centered(v,y,s,color)
    const marks=[c('DAILY SCRIPTURE',180,48,gold),c(content.day,233,25,gold),'<path d="M540 313v89M510 342h60" stroke="#a78042" stroke-width="5" stroke-linecap="round"/>',...paths,c(content.cards[0].sign,1370,49,gold),'<path d="M435 1430h210" stroke="#c9b490" stroke-width="2"/>',c('A QUIET MOMENT IN GOD\'S WORD',1532,26),c('PSALMS & PROVERBS',1730,26,gold),c('WORLD ENGLISH BIBLE · PUBLIC DOMAIN',1784,21,gold)]
    const svg=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#e8dfc8"/><stop offset=".6" stop-color="#fcf8ed"/><stop offset="1" stop-color="#d8dfcf"/></linearGradient><radialGradient id="light"><stop stop-color="#fff9db" stop-opacity=".95"/><stop offset="1" stop-color="#fff9db" stop-opacity="0"/></radialGradient></defs><rect width="1080" height="1920" fill="url(#sky)"/><ellipse cx="835" cy="210" rx="570" ry="620" fill="url(#light)"/><path d="M-80 1800Q290 1600 610 1790T1200 1720V2000H-80Z" fill="#839583" opacity=".1"/><rect x="68" y="83" width="944" height="1760" rx="28" fill="#fffdf6" fill-opacity=".56" stroke="#c7b590" stroke-width="1.5"/>${marks.join('')}</svg>`)
    const png=await sharp(svg).png().toBuffer(),jpeg=await sharp(png).jpeg({quality:94,chromaSubsampling:'4:4:4'}).toBuffer()
    return{png,jpeg,layout,width:1080,height:1920,template:'daily_scripture/v1',sha256:fortuneHash(png)}
}
