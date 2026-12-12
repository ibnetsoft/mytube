/** A reviewed transcription is evidence, never an OCR/voice approval by itself. */
export const WEBTOON_SOURCE_TEXT = 'webtoon_source_text/v1'
export function validateSourceText(ledger:any, subtitles:any[], sources:Record<string,string>) {
    const fail=(message:string):never=>{throw Error(`원작 대사 잠금: ${message}`)}
    if(ledger?.contract!==WEBTOON_SOURCE_TEXT||!Array.isArray(ledger.quotes)||!ledger.quotes.length||ledger.quotes.length>300)fail('원문 목록을 확인하세요.')
    const seen=new Set<string>(),used=new Set<number>(),compact=(s:string)=>s.replace(/\s+/g,'')
    for(const q of ledger.quotes){
        if(!q||typeof q.id!=='string'||!q.id||seen.has(q.id)||typeof q.source_id!=='string'||!Object.hasOwn(sources,q.source_id)||!/^[a-f0-9]{64}$/.test(q.source_sha256)||sources[q.source_id]!==q.source_sha256)fail('원본이 변경되었습니다. 해당 원문을 다시 대조하세요.')
        const b=q.region
        if(!Array.isArray(b)||b.length!==4||b.some((n:any)=>typeof n!=='number'||!Number.isFinite(n))||Math.min(...b.slice(0,2))<0||Math.min(...b.slice(2))<=0||b[0]+b[2]>1.000001||b[1]+b[3]>1.000001)fail('원문 위치를 확인하세요.')
        if(typeof q.layer_path!=='string'||!/^\/\d+(?:\/\d+)*$/.test(q.layer_path)||!['dialogue','narration','thought'].includes(q.kind)||typeof q.speaker!=='string'||!q.speaker.trim()||typeof q.text!=='string'||!q.text.trim()||q.text.length>3000)fail('원문과 화자·분류를 확인하세요.')
        const indices=q.subtitle_indices
        if(!Array.isArray(indices)||!indices.length||indices.some((n:any,i:number)=>!Number.isInteger(n)||n<0||n>=subtitles.length||used.has(n)||(i>0&&n!==indices[i-1]+1)))fail('원문과 자막 연결을 확인하세요.')
        if(compact(indices.map((n:number)=>subtitles[n].text).join(''))!==compact(q.text))fail(`${q.speaker}의 원작 문장이 변경되었습니다.`)
        seen.add(q.id);indices.forEach((n:number)=>used.add(n))
    }
    return ledger
}
