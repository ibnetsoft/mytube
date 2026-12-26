import sharp from 'sharp'
import {fortuneHash} from './dailyFortune'
import {fortuneTypography as typography} from './dailyFortuneMedia'
import {STAR_SIGNS} from './englishFortuneContract'
import type {EnglishContent} from './englishFortune'
const cream='#fff3d8',gold='#d8b76a',muted='#c6c7de'
function text(value:string,x:number,y:number,size:number,color=cream){return typography.outline(value,x,y,size,color).svg}
function center(value:string,y:number,size:number,color=cream){return typography.centered(value,y,size,color)}
function page(marks:string[]){return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><rect width="1080" height="1920" fill="#10152c"/><rect x="25" y="25" width="1030" height="1870" rx="22" fill="none" stroke="${gold}" stroke-width="2"/>${marks.join('')}</svg>`)}
// Original geometric seals; no commercial tarot-card or zodiac imagery is used.
function seal(index:number,x:number,y:number,size:number){
    const spokes=5+index%5,angle=index*.41,r=size*.37,cx=x+size/2,cy=y+size/2,points=Array.from({length:spokes*2},(_,n)=>{const a=angle+n*Math.PI/spokes,rr=n%2?r*.45:r;return`${cx+Math.cos(a)*rr},${cy+Math.sin(a)*rr}`}).join(' ')
    return`<g fill="none" stroke="${gold}" stroke-width="2"><circle cx="${cx}" cy="${cy}" r="${size*.46}"/><polygon points="${points}"/><circle cx="${cx}" cy="${cy}" r="${size*.12}"/></g>`
}
function tarotSeal(index:number,x:number,y:number,size:number){
    const motifs=[
        '<path d="M22 78Q18 58 46 48T70 18M47 18h25v25"/>',
        '<path d="M24 76 72 28M22 28h14M29 21v14M64 68h14M71 61v14"/>',
        '<path d="M62 15A34 34 0 1 0 62 81A29 29 0 0 1 62 15Z"/>',
        '<path d="M48 78V22M48 45Q20 42 23 24Q44 23 48 45M48 61Q76 58 73 40Q52 39 48 61"/>',
        '<path d="M20 33 34 48 48 22 62 48 76 33 68 72H28ZM29 61h38"/>',
        '<path d="M18 25Q33 17 48 30Q63 17 78 25V72Q63 64 48 77Q33 64 18 72ZM48 30v47"/>',
        '<circle cx="34" cy="48" r="23"/><circle cx="62" cy="48" r="23"/>',
        '<path d="M21 30h54L67 62H29ZM33 30 42 18M63 30 54 18"/><circle cx="34" cy="73" r="8"/><circle cx="62" cy="73" r="8"/>',
        '<path d="M18 49C18 18 48 19 48 49S78 80 78 49S48 18 48 49S18 80 18 49Z"/>',
        '<path d="M36 27V18h24v9M29 30h38v46H29ZM36 76l-7 8M60 76l7 8M48 39v27M37 53h22"/>',
        '<circle cx="48" cy="48" r="31"/><circle cx="48" cy="48" r="11"/><path d="M48 17v20M48 59v20M17 48h20M59 48h20M26 26l15 15M55 55l15 15M26 70l15-15M55 41l15-15"/>',
        '<path d="M48 17v62M23 79h50M19 31h58M26 31 13 61h26ZM70 31 57 61h26Z"/>',
        '<path d="M29 20h38M29 76h38M33 20v13l30 30v13M63 20v13L33 63v13"/>',
        '<path d="M48 80V36M48 59Q23 56 24 33Q46 33 48 59M48 43Q72 42 72 20Q50 20 48 43"/>',
        '<path d="M18 23h25v15a12 12 0 0 1-25 0ZM53 44h25v15a12 12 0 0 1-25 0ZM30 50v18M20 70h20M66 71v10M56 83h20M39 26l24 15"/>',
        '<ellipse cx="36" cy="41" rx="18" ry="25" transform="rotate(-35 36 41)"/><ellipse cx="60" cy="57" rx="18" ry="25" transform="rotate(-35 60 57)"/>',
        '<path d="M30 79V32h36v47ZM26 32h44M36 32V20h8v12M53 32V20h8v12M42 79V62h12v17M68 14l-8 15 14-2-8 17"/>',
        '<path d="m48 15 9 22 24 1-19 15 7 25-21-15-21 15 7-25-19-15 24-1Z"/>',
        '<path d="M62 15A34 34 0 1 0 62 81A29 29 0 0 1 62 15Z"/><circle cx="72" cy="24" r="4"/>',
        '<circle cx="48" cy="48" r="20"/><path d="M48 12v11M48 73v11M12 48h11M73 48h11M22 22l8 8M66 66l8 8M22 74l8-8M66 30l8-8"/>',
        '<path d="M23 40h24l26-17v50L47 56H23ZM35 56v22h14V58M73 23h7v50h-7"/>',
        '<ellipse cx="48" cy="48" rx="28" ry="35"/><path d="M48 19v58M31 31l34 34M31 65l34-34"/>',
    ]
    return`<g transform="translate(${x},${y}) scale(${size/96})" fill="none" stroke="${gold}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${motifs[index]||motifs[17]}</g>`
}
function body(value:string,x:number,y:number,width:number,height:number,size:number){
    let rows:string[]=[]
    for(;size>=22;size-=.5){rows=typography.wrap(value,size,width);if(rows.length*(size+4)<=height)break}
    if(size<22)throw Error('영어 운세 본문이 칸을 넘습니다.')
    const marks:string[]=[],bounds:any[]=[]
    for(let n=0;n<rows.length;n++){const p=typography.outline(rows[n],x,y+n*(size+4),size,cream);if(p.bounds.x1<x-1||p.bounds.x2>x+width+1||p.bounds.y2>y+height)throw Error('영어 운세 글자가 경계를 넘습니다.');marks.push(p.svg);bounds.push(p.bounds)}
    return{marks,layout:{text:value,lines:rows,font_size:size,bounds,cell:{x,y,width,height}}}
}
export async function renderEnglishFortuneImage(content:EnglishContent){
    const expected=content.edition==='tarot_en'?3:12
    if(content.contract!=='english_fortune/v1'||content.cards.length!==expected||content.cards.some((c,i)=>c.sha256!==fortuneHash(c.text)||(content.edition==='horoscope_en'&&c.sign!==STAR_SIGNS[i])))throw Error('영어 운세 본문·순서를 확인하세요.')
    const marks=[center(content.title,112,55),center(content.day,157,25,gold)],layout:any[]=[]
    if(content.edition==='horoscope_en'){
        marks.push(center('YOUR DAILY MOMENT OF REFLECTION',192,20,muted))
        for(let i=0;i<12;i++){
            const x=36+i%2*504,y=214+Math.floor(i/2)*268
            marks.push(`<rect x="${x+3}" y="${y+3}" width="498" height="262" rx="12" fill="#1b223f"/>`,seal(i,x+14,y+9,38),text(content.cards[i].sign.toUpperCase(),x+68,y+42,31,gold))
            const b=body(content.cards[i].text,x+18,y+74,464,187,25);marks.push(...b.marks);layout.push({sign:content.cards[i].sign,...b.layout})
        }
    }else{
        marks.push(center('CHOOSE 1, 2 OR 3 BEFORE YOU READ',201,26,gold))
        for(let i=0;i<3;i++){
            const c=content.cards[i],y=266+i*510
            marks.push(`<rect x="44" y="${y}" width="992" height="488" rx="20" fill="#1b223f"/>`,`<rect x="64" y="${y+80}" width="180" height="318" rx="12" fill="#10152c" stroke="${gold}" stroke-width="2"/>`,text(String(i+1),126,y+125,40,gold),tarotSeal(c.symbol||0,82,y+166,144),text('REFLECT',96,y+367,21,gold),text(`${i+1} / ${c.sign.toUpperCase()}`,72,y+51,33,gold))
            const b=body(c.text,278,y+107,718,348,30);marks.push(...b.marks);layout.push({sign:c.sign,number:i+1,...b.layout})
        }
    }
    marks.push(center('FOR ENTERTAINMENT AND REFLECTION',1872,21,muted))
    const png=await sharp(page(marks)).png().toBuffer(),jpeg=await sharp(png).jpeg({quality:94,chromaSubsampling:'4:4:4'}).toBuffer()
    let intro_png:Buffer|undefined
    if(content.edition==='tarot_en'){
        const cover=[center('DAILY TAROT',225,64),center(content.day,279,30,gold),center('TAKE A BREATH.',435,39),center('CHOOSE YOUR CARD.',492,39),center('1, 2 OR 3',566,48,gold)]
        for(let i=0;i<3;i++){const x=68+i*324;cover.push(`<rect x="${x}" y="710" width="296" height="510" rx="20" fill="#1b223f" stroke="${gold}" stroke-width="3"/>`,seal(5,x+34,820,228),text(String(i+1),x+126,1168,60,gold))}
        cover.push(center('YOUR MESSAGE IS REVEALED NEXT',1395,30,muted),center('FOR ENTERTAINMENT AND REFLECTION',1755,23,muted));intro_png=await sharp(page(cover)).png().toBuffer()
    }
    return{png,jpeg,intro_png,layout,width:1080,height:1920,sha256:fortuneHash(png),template:content.edition}
}
