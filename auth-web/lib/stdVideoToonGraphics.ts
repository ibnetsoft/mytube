import type {FrozenToon} from './stdVideoToon'
const xml=(s:string)=>s.replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]!))
export function toonTextLines(text:string,units:number):string[]{
    const lines:string[]=[];let line='',used=0
    for(const char of Array.from(text)){const n=/[\u0000-\u007f]/.test(char)?.58:1;if(char==='\n'||used+n>units){lines.push(line);line='';used=0;if(char==='\n')continue}line+=char;used+=n}
    if(line||!lines.length)lines.push(line);return lines
}
/** Rasterized once on the server; the browser and Adobe consume these exact pixels. */
export function toonMessageGraphics(f:FrozenToon,width=1920,height=1080){
    const scale=Math.min(width/1920,height/1080),font=40*scale,gap=22*scale,bw=width*.62,pad=26*scale,top=125*scale,bottom=height*.86
    const entries=f.scene.messages.map(m=>{const line=f.lines.find(l=>l.index===m.subtitle_index);if(!line)throw Error('메신저 시간표가 변경되었습니다.');const lines=toonTextLines(m.text,(bw-pad*2)/font),h=lines.length*font*1.3+pad*2+font*.8;if(h>bottom-top)throw Error('메신저 문구가 화면보다 깁니다. 원본 대사의 자막 구간을 나눠 주세요.');return {...m,at:line.start,lines,h}}).sort((a,b)=>a.at-b.at)
    const times=[...new Set([0,...entries.map(e=>e.at)])]
    return times.map(at=>{
        const runs:{text:string;x:number;y:number;size:number;color:string}[]=[{text:f.scene.title||'대화',x:width*.06,y:25*scale,size:35*scale,color:'#ffffff'}]
        const visible=entries.filter(e=>e.at<=at);let used=0;const page:typeof entries=[]
        for(let i=visible.length-1;i>=0;i--){const e=visible[i];if(used+e.h+gap>bottom-top)break;page.unshift(e);used+=e.h+gap}
        let y=top;const body=page.map(e=>{const x=e.side==='left'?width*.06:width*.32,color=e.side==='left'?'#ffffff':'#ffe89c',label=`<text x="${x+pad}" y="${y+font*.7}" font-size="${font*.65}" fill="#273447">${xml(e.speaker)}</text>`;runs.push({text:e.speaker,x:x+pad,y:y+font*.05,size:font*.65,color:'#273447'});y+=font
            e.lines.forEach((text,i)=>runs.push({text,x:x+pad,y:y+pad+font*i*1.3,size:font,color:'#152236'}))
            const rect=`<rect x="${x}" y="${y}" width="${bw}" height="${e.h-font}" rx="${18*scale}" fill="${color}"/>`,words=e.lines.map((l,i)=>`<text x="${x+pad}" y="${y+pad+font*(1+i*1.3)}" font-size="${font}" fill="#152236">${xml(l)}</text>`).join('');y+=e.h-font+gap;return label+rect+words}).join('')
        return {at,runs,svg:`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#bed1df"/><rect width="100%" height="${90*scale}" fill="#273b51"/><g font-family="Noto Sans CJK KR,Malgun Gothic,sans-serif"><text x="${width*.06}" y="${60*scale}" font-size="${35*scale}" fill="white">${xml(f.scene.title||'대화')}</text>${body}</g></svg>`}
    })
}
