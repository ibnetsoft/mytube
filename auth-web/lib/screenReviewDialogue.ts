import {arrange,validCut,type ReviewAsset,type ReviewCut} from './screenReview'
import {narrationShots,reviewFps as fps,type NarratedReview,type TimedCaption} from './screenReviewNarration'

type Line=TimedCaption & {speaker:string;captionJa?:string}
// A production subtitle is tied to one heard utterance. Never display untranslated fallback text.
function japaneseCaption(l:Line) {
    const s=typeof l.captionJa==='string'?l.captionJa.trim():''
    return s.length<=42 && /[ぁ-ゖァ-ヺ一-龯]/u.test(s) && !/[가-힣ㄱ-ㅎㅏ-ㅣ<>\r\n{}]/u.test(s) &&
        !/翻訳不可|聞き取れ|翻訳でき|不明|未翻訳/.test(s) && !/[가-힣]/u.test(l.speaker) &&
        !/^(?:話者|男性|女性|不明|ナレーション|人物)\s*\d*$/u.test(l.speaker.trim())
}
export type Match={after:number;reason:string;lines:Line[];mainCharacter:boolean;complete:boolean;musicFree:boolean;relevant:boolean}
export type Insert={cut:ReviewCut;frame:number;after:number;audio:Float32Array}
const rate=48000, perFrame=rate/fps
function level(x:Float32Array) {
    let peak=0,sum=0
    for(const v of x){peak=Math.max(peak,Math.abs(v));sum+=v*v}
    return {peak,rms:Math.sqrt(sum/Math.max(x.length,1))}
}

// Find a quiet whole-frame seam inside the pause without moving any spoken samples.
function seam(n:NarratedReview,i:number) {
    const a=n.captions[i], b=n.captions[i+1]
    if(!a||!b||!/[.!?。？！]["'”’]?$/.test(a.text)||a.end<2||b.start>n.voice.duration-2)return
    const pcm=n.voice.getChannelData(0)
    const first=Math.ceil((a.end-.02)*fps),last=Math.floor((b.start+.02)*fps)
    let best=.012, frame
    for(let j=first;j<=last;j++){
        const pos=j*perFrame
        const energy=level(pcm.subarray(pos-384,pos+384)).rms+Math.abs(j-(first+last)/2)*.0001
        if(energy<best){best=energy;frame=j}
    }
    return frame
}

export function extractInserts(matches:Match[],asset:number,source:ReviewAsset,offset:number,pcm:Float32Array,
    anchor:(after:number)=>{frame:number;target:number}|undefined,language:'ko'|'ja'='ko') {
    const result:Insert[]=[]
    for(const m of matches) {
        if(!m || !Number.isInteger(m.after) || m.after<0 || m.mainCharacter!==true || m.complete!==true ||
            m.musicFree!==true || m.relevant!==true || typeof m.reason!=='string' || !m.reason.trim() ||
            !Array.isArray(m.lines) || !m.lines.length || m.lines.length>4)continue
        const point=anchor(m.after)
        if(!point?.frame || m.lines.some((l,j)=>!l || typeof l.text!=='string' || !l.text.trim() || l.text.length>54 ||
            typeof l.speaker!=='string' || !l.speaker.trim() || l.speaker.length>24 || /^(화자|남자|여자|미상|나레이션|내레이션|unknown|speaker)\s*\d*$/i.test(l.speaker.trim()) ||
            !Number.isFinite(l.start)||!Number.isFinite(l.end)||l.start<0||l.end>pcm.length/rate ||
            l.end-l.start<.35 || (j>0 && (l.start<m.lines[j-1].end || l.start-m.lines[j-1].end>1.8)) ||
            level(pcm.subarray(Math.round(l.start*rate),Math.round(l.end*rate))).rms<.004))continue
        if(language==='ja' && !m.lines.every(japaneseCaption))continue
        const first=m.lines[0].start,last=m.lines.at(-1)!.end
        if(last-first<1 || last-first>9)continue
        const from=Math.max(0,Math.floor((first-.10)*fps))
        const to=Math.min(Math.floor(pcm.length/perFrame),Math.ceil((last+.10)*fps))
        if(to/fps<last)continue
        const lines=m.lines.map(l=>({...(language==='ja'?{text:l.captionJa!.trim(),original:l.text.trim()}:{text:l.text.trim()}),speaker:l.speaker.trim(),start:l.start-from/fps,end:l.end-from/fps}))
        const cut:ReviewCut={asset,start:offset+from/fps,seconds:(to-from)/fps,reason:'극중 대사 · '+m.reason.slice(0,120),
            text:lines.map(l=>l.text).join(' '),dialogue:lines}
        if(!validCut(cut,source,true))continue
        const audio=pcm.slice(from*perFrame,to*perFrame)
        const {peak,rms}=level(audio)
        const {frame,target}=point
        const gain=Math.min(3,.92/peak,Math.max(.035,target)/rms)
        if(!Number.isFinite(gain))continue
        for(let i=0;i<audio.length;i++)audio[i]*=gain*Math.min(1,i/240,(audio.length-1-i)/240)
        result.push({cut,frame,after:m.after,audio})
    }
    return result
}

export function narrationAnchor(n:NarratedReview,after:number) {
    const frame=seam(n,after)
    if(!frame)return
    const pos=frame*perFrame
    return {frame,target:level(n.voice.getChannelData(0).subarray(Math.max(0,pos-2*rate),pos+2*rate)).rms}
}

export function chooseInserts(options:Insert[],duration:number) {
    const selected:Insert[]=[]
    const seen=new Set<string>()
    let seconds=0
    for(const x of [...options].sort((a,b)=>a.frame-b.frame)) {
        const c=x.cut, words=c.dialogue!.map(l=>(l.original??l.text).toLowerCase().replace(/[^\p{L}\p{N}]/gu,''))
        if(words.some(w=>!w || seen.has(w)) || seconds+c.seconds>Math.max(10,duration*.16))continue
        if(selected.some(({cut,frame})=>Math.abs(frame-x.frame)<fps*12 ||
            (cut.asset===c.asset && cut.start<c.start+c.seconds && c.start<cut.start+cut.seconds)))continue
        selected.push(x)
        seconds+=c.seconds
        words.forEach(w=>seen.add(w))
    }
    return selected
}

export function composeReview(assets:ReviewAsset[],style:string,minutes:number,n:NarratedReview,selected:Insert[]) {
    if(!selected.length)return {cuts:arrange(assets,'',style,minutes,narrationShots(n.captions,n.voice.duration)),narration:n}
    const voice=new AudioBuffer({length:n.voice.length+selected.reduce((t,x)=>t+x.audio.length,0),sampleRate:rate,numberOfChannels:1})
    const dest=voice.getChannelData(0),src=n.voice.getChannelData(0)
    const captions:TimedCaption[]=[]
    const shots:ReturnType<typeof narrationShots>=[]
    const at=new Map<number,ReviewCut>()
    let prev=0,line=0,shift=0
    for(const item of [...selected,undefined]) {
        const end=item?item.frame*perFrame:src.length
        const next=item?item.after+1:n.captions.length
        const section=n.captions.slice(line,next).map(c=>({...c,start:Math.max(prev/rate,c.start),end:Math.min(end/rate,c.end)}))
        const duration=item?item.frame/fps-prev/rate:(src.length-prev)/rate
        const span=narrationShots(section.map(c=>({...c,start:c.start-prev/rate,end:c.end-prev/rate})),duration)
        // Avoid a floating point ceil adding an extra frame to a partition.
        const frames=Math.ceil(end/perFrame)-prev/perFrame
        span.at(-1)!.seconds=(frames-span.slice(0,-1).reduce((t,c)=>t+Math.round(c.seconds*fps),0))/fps
        shots.push(...span)
        dest.set(src.subarray(prev,end),prev+shift)
        captions.push(...section.map(c=>({...c,start:c.start+shift/rate,end:c.end+shift/rate})))
        if(!item)break
        const start=(end+shift)/rate
        dest.set(item.audio,end+shift)
        captions.push(...item.cut.dialogue!.map(l=>({...l,start:l.start+start,end:l.end+start})))
        at.set(shots.length,item.cut)
        shift+=item.audio.length
        prev=end
        line=next
    }
    const reserved=selected.map(x=>x.cut).sort((a,b)=>a.start-b.start)
    const cuts:ReviewCut[]=[]
    for(const [i,cut] of arrange(assets,'',style,minutes,shots,reserved).entries()){
        if(at.has(i))cuts.push(at.get(i)!)
        cuts.push(cut)
    }
    return {cuts,narration:{voice,captions,language:n.language}}
}
