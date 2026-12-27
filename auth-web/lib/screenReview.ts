export type ReviewAsset = {
    kind:'image'|'video'
    url:string
    label:string
    description:string
    duration:number
    poster:string
    source:string
    credit:string
    reviewTitle?:string
}
export type ReviewCut = { asset:number; text:string; start:number; seconds:number; reason:string; dialogue?:{speaker:string;text:string;original?:string;start:number;end:number}[] }
export type ReviewCollection = {name:string; summary:string; source:string; assets:ReviewAsset[]}

function terms(text:string) {
    const words=text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []
    return new Set(words.map(w=>w.replace(/(?<=.{2})(에서|에게|은|는|이|가|을|를|과|와|의|도|에)$/u,'')).filter(w=>w.length>=2))
}

export function scriptBeats(script:string) {
    const result:string[]=[]
    for (const line of script.trim().split(/\r?\n|(?<=[.!?。？！])\s+/u)) {
        let rest=line.trim()
        while (rest.length>56) {
            const last=rest.lastIndexOf(' ',56)
            const limit=last>20 ? last : /[\uD800-\uDBFF]/.test(rest[55]) ? 55 : 56
            result.push(rest.slice(0,limit))
            rest=rest.slice(limit).trim()
        }
        if (rest) result.push(rest)
    }
    return result
}

export function arrange(assets:ReviewAsset[],script:string,style:string,minutes:number,spoken?:{text:string;seconds:number}[],reserved:ReviewCut[]=[]):ReviewCut[] {
    if (!assets.length) throw Error('먼저 편집할 자료를 추가하세요.')
    const lines=spoken?.map(c=>c.text) ?? scriptBeats(script)
    if (lines.length>600) throw Error('대본을 600컷 이내로 나눠 주세요.')
    const cuts:ReviewCut[]=[], used=assets.map(()=>0), cursor:number[]=assets.map(a=>a.duration>12?2:0)
    const tags=assets.map(a=>terms(a.label+' '+a.description))
    const target=minutes*60
    let elapsed=0
    while (lines.length ? cuts.length<lines.length : elapsed<target && cuts.length<600) {
        const i=cuts.length, text=lines[i]||''
        const seconds=spoken?.[i].seconds ?? (text ? Math.max(3,Math.min(10,Math.ceil(text.replace(/\s/g,'').length/5))) : Math.min(5,target-elapsed))
        const words=terms(text)
        const motion=style==='trailers'?i%4!==3:style==='stills'?i%4===2:i%2===0
        const candidates=assets.map((a,j)=>{
            const video=a.kind==='video'
            const matches=[...words].filter(t=>tags[j].has(t))
            let start=video ? cursor[j] : 0
            if(video) for(const cut of reserved) {
                if(cut.asset===j && start<cut.start+cut.seconds && start+seconds>cut.start)
                    start=cut.start+cut.seconds+.25
            }
            const score=matches.length*6+(video===motion?4:0)-Math.min(used[j],5)*1.1-(cuts.at(-1)?.asset===j?4:0)
            return {j,matches,score,start}
        }).filter(({j,start})=>assets[j].kind==='image' || start+seconds<=assets[j].duration)
        const best=candidates.sort((a,b)=>b.score-a.score || used[a.j]-used[b.j])[0]
        if (!best) {
            if (lines.length) throw Error((i+1)+'번째 문장에 쓸 영상이 부족합니다. 사진을 추가해 주세요.')
            break
        }
        const {j,matches,start}=best
        if (assets[j].kind==='video') cursor[j]=start+seconds+1
        const reason=matches.length ? '일치어 · '+matches.slice(0,3).join(', ') :
            assets[j].kind==='image' && used[j] ? '스틸 재사용' : '화면 구성에 따른 배치'
        used[j]++
        cuts.push({asset:j,text,start,seconds,reason})
        elapsed+=seconds
    }
    if (!cuts.length) throw Error('사용할 수 있는 길이의 자료가 없습니다.')
    return cuts
}

export function validCut(c:ReviewCut, a:ReviewAsset, timed=false) {
    return !!a && (timed ? Math.abs(c.seconds*24-Math.round(c.seconds*24))<1e-6 && c.seconds>0 : Number.isInteger(c.seconds) && c.seconds>=1) && c.seconds<=15 &&
        Number.isFinite(c.start) && c.start>=0 && (a.kind==='video'?c.start+c.seconds<=a.duration:c.start===0)
}

// Avoid writing temporary CDN signatures or local blob URLs into the edit list.
export function editList(name:string, assets:ReviewAsset[], cuts:ReviewCut[]) {
    let time=0
    return {version:1,name,cuts:cuts.map(c=>{
        const a=assets[c.asset]
        const entry={...c,at:time,kind:a.kind,label:a.label,source:a.source,credit:a.credit}
        time+=c.seconds
        return entry
    })}
}
