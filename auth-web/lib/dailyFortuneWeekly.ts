import sharp from 'sharp'
import {fortuneHash,validFortuneDay,FORTUNE_SIGNS} from './dailyFortune'

// Dates are the episode's civil date, never the server clock or a week-of-year number.
const themes = [
    {name:'연꽃',dark:'#124d4d',accent:'#087265',paper:'#eef5eb',tint:'#d9eee4',light:'#94d2b8',gold:'#ffdb91'},
    {name:'매화',dark:'#692944',accent:'#97395a',paper:'#fff3f0',tint:'#fae1e7',light:'#f399ac',gold:'#ffe4a4'},
    {name:'물결',dark:'#163f66',accent:'#175c90',paper:'#eff6fc',tint:'#d7eafa',light:'#74c5da',gold:'#ffe29d'},
    {name:'달밤',dark:'#302d58',accent:'#634882',paper:'#f5f2fa',tint:'#e8e1f5',light:'#aea4df',gold:'#ffe5a2'},
    {name:'은행잎',dark:'#67351c',accent:'#884415',paper:'#fff6de',tint:'#fce9ba',light:'#feb440',gold:'#ffe4a0'},
    {name:'대나무',dark:'#244936',accent:'#316444',paper:'#f4f6e9',tint:'#e2ecd2',light:'#a6cd84',gold:'#ffe292'},
]
export function weeklyDesign(day:string){
    if(!validFortuneDay(day))throw Error('운세 디자인 날짜가 올바르지 않습니다.')
    const week=Math.floor((Date.parse(day+'T00:00:00Z')-Date.UTC(2026,11,28))/604800000)
    const theme=themes[(week%themes.length+themes.length)%themes.length]
    // Stable shuffle on retries, independent of the order of the signs on screen.
    const order=FORTUNE_SIGNS.map((_,i)=>i)
    const seed=fortuneHash(['zodiac-intro-v1',day])
    for(let i=order.length-1;i>0;i--){
        const j=parseInt(seed.slice(i*4,i*4+4),16)%(i+1)
        ;[order[i],order[j]]=[order[j],order[i]]
    }
    return {theme,order}
}
type Theme=typeof themes[number]
const star=(x:number,y:number,r:number,color:string)=>`<path transform="translate(${x} ${y}) scale(${r/10})" d="M0-10 Q1-1 8 0 Q1 1 0 10 Q-1 1-8 0 Q-1-1 0-10" fill="${color}"/>`
function ornament(t:Theme,mini=false){
    const {light,gold}=t
    switch(t.name){
    case '연꽃':
        return [-70,-48,-24,0,24,48,70].map(a=>`<path transform="rotate(${a} 90 132)" d="M90 132 Q48 92 90 37 Q132 92 90 132Z" fill="${light}" fill-opacity=".36" stroke="${gold}" stroke-width="1.7"/>`).join('')+`<circle cx="90" cy="116" r="10" fill="${gold}"/>`
    case '매화':
        return `<path d="M-5 136 Q42 82 101 90 L181 45 M59 94 L86 39 M120 78 L161 100" fill="none" stroke="${gold}" stroke-width="4"/>`+
            [[80,48,17],[112,83,24],[162,49,13],[44,106,13],[165,99,11]].map(([x,y,r])=>`<g transform="translate(${x} ${y})">${[0,72,144,216,288].map(a=>`<circle transform="rotate(${a})" cy="-${r*.7}" r="${r*.55}" fill="${light}"/>`).join('')}<circle r="${r*.27}" fill="${gold}"/></g>`).join('')
    case '물결':
        return `<circle cx="88" cy="74" r="34" fill="${gold}"/>`+Array.from({length:7},(_,i)=>`<path d="M-10 ${80+i*8} q46 -34 92 0 t102 0 t64 0" fill="none" stroke="${light}" stroke-width="3"/>`).join('')
    case '달밤':
        return `<circle cx="86" cy="65" r="40" fill="${gold}"/><circle cx="101" cy="55" r="36" fill="${mini?t.tint:t.dark}"/><path d="M0 131L47 85L109 139L164 94L224 149H0Z" fill="${light}" opacity=".5"/>`+star(127,51,11,gold)+star(160,72,6,gold)
    case '은행잎':
        return [-54,8,65].map((a,i)=>`<g transform="translate(89 116) rotate(${a}) scale(${i===1?1:.75})"><path d="M0 0V-33" stroke="${gold}" stroke-width="3"/><path d="M0-30 Q-11-52 -52-60 Q-49-82-8-91 L0-75 L6-92 Q46-86 53-60 Q20-50 0-30" fill="${i===1?gold:light}"/></g>`).join('')
    default:
        return `<path d="M18 155L60 0 M60 155L102 0 M54 111L166 36" stroke="${light}" stroke-width="5"/>`+[[73,99,8],[90,87,-67],[124,64,-2],[99,79,38],[65,60,140],[101,45,-25]].map(([x,y,a])=>`<path transform="translate(${x} ${y}) rotate(${a})" d="M0 0Q40 -22 78 2Q39 14 0 0" fill="${light}"/>`).join('')
    }
}
export function weeklyFrame(t:Theme){
    const motif=ornament(t)
    return `<rect width="1080" height="1920" fill="${t.paper}"/>
        <rect width="1080" height="152" fill="${t.dark}"/>
        <path d="M0 151H1080" stroke="${t.gold}" stroke-width="4"/>
        ${[0,1].map(i=>`<g transform="translate(${1080*i} 0) scale(${i?-1:1} 1)">${motif}${star(201,48,10,t.gold)}${star(238,86,6,t.gold)}<path d="M217 119H392" stroke="${t.gold}" opacity=".7" stroke-width="2"/>${star(406,119,7,t.gold)}</g>`).join('')}
        <path d="M44 1873H364M716 1873H1036" stroke="${t.accent}" stroke-width="2" opacity=".48"/>
        ${star(379,1873,8,t.accent)}${star(701,1873,8,t.accent)}`
}
export function weeklyCell(t:Theme,x:number,y:number){
    const round=['매화','연꽃','달밤'].includes(t.name)?18:6
    return `<g transform="translate(${x} ${y})">
        <rect x="4" y="2" width="496" height="274" rx="${round}" fill="#fffefa" stroke="${t.light}" stroke-width="1.6"/>
        <path d="M5 54 V${round+2} q0 -${round} ${round} -${round} H${499-round} q${round} 0 ${round} ${round} V54Z" fill="${t.tint}"/>
        <g transform="translate(427 6) scale(.285)">${ornament(t,true)}</g>
        <path d="M256 28H398" stroke="${t.accent}" stroke-width="1.4" opacity=".38"/>${star(406,28,6,t.accent)}
    </g>`
}

// Only one small tile moves at a time. Each frame replaces that icon's clean backing,
// never the surrounding caption or a second animal. The still is the rest of the video.
const frames=12, width=64, height=52
type Icon={x:number;y:number}
export async function openingMotion(background:Buffer,art:Buffer[],icons:Icon[],design:ReturnType<typeof weeklyDesign>){
    const {order,theme}=design
    const tiles=order.map(i=>({left:icons[i].x-8,top:icons[i].y-2,width,height}))
    const base=await sharp(background).ensureAlpha().raw().toBuffer({resolveWithObject:true})
    const chunks:Buffer[]=[]
    for(const [slot,i] of order.entries()){
        const backing=await sharp(base.data,{raw:base.info}).extract(tiles[slot]).png().toBuffer()
        const sprite=art[i].toString('base64')
        const poses=await Promise.all(Array.from({length:frames},async(_,k)=>{
            const u=k/(frames-1),lift=Math.sin(Math.PI*u)**2
            const tilt=(slot%2?-1:1)*11*Math.sin(2*Math.PI*u)*Math.sin(Math.PI*u)
            const svg=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="64" height="52">
                <g opacity="${lift}"><circle cx="32" cy="26" r="24" fill="#fff2b9" stroke="#dc9f36" stroke-width="1.5"/>
                ${star(6,19-8*lift,7,theme.accent)}${star(58,37-9*lift,7,'#c27d16')}</g>
                <image xlink:href="data:image/png;base64,${sprite}" x="8" y="2" width="48" height="48"
                 transform="translate(32 ${26-1.3*lift}) rotate(${tilt}) scale(${1-.12*lift}) translate(-32 -26)"/>
            </svg>`
            return sharp(backing).composite([{input:Buffer.from(svg)}]).raw().toBuffer()
        }))
        chunks.push(...poses)
    }
    // overlay's n starts at 1. Each half-second slot has one exact, even pixel origin.
    function coordinate(axis:'left'|'top'){
        return tiles.reduceRight((rest,tile,i)=>`if(lte(n,${(i+1)*frames}),${tile[axis]},${rest})`,'0')
    }
    return {pixels:Buffer.concat(chunks),width,height,x:coordinate('left'),y:coordinate('top')}
}
