/** Global boundary algorithm shared with native_sequence_frame_counts; exact arithmetic. */
export type Time = string | number | { numerator: string; denominator: string }
type Q = { n: bigint; d: bigint }
export function rational(t: Time): Q {
    if (typeof t === 'object') {
        if (!t || typeof t.numerator!=='string'||typeof t.denominator!=='string'||t.numerator.length>100||t.denominator.length>100||Object.keys(t).some(k=>!['numerator','denominator'].includes(k))||!/^-?\d+$/.test(t.numerator) || !/^\d+$/.test(t.denominator)) throw Error('Invalid rational')
        const n=BigInt(t.numerator),d=BigInt(t.denominator);if(d<=0n)throw Error('Invalid denominator');return {n,d}
    }
    const s=String(t),m=/^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(s)
    if(!m || s.length>100 || Math.abs(Number(m[4]||0))>30)throw Error('Invalid decimal time')
    const places=(m[3]||'').length-Number(m[4]||0),n=BigInt(m[2]+(m[3]||''))*(m[1]?-1n:1n)
    return places>=0?{n,d:10n**BigInt(places)}:{n:n*10n**BigInt(-places),d:1n}
}
const compare=(a:Q,b:Q)=>a.n*b.d-b.n*a.d
const safe=(n:bigint)=>{const v=Number(n);if(!Number.isSafeInteger(v))throw Error('Clock exceeds safe frame range');return v}
export function frameAt(t:Time,fps={numerator:24,denominator:1}) {
    const q=rational(t)
    if(q.n<0n||!Number.isSafeInteger(fps.numerator)||!Number.isSafeInteger(fps.denominator)||fps.numerator<=0||fps.denominator<=0)throw Error('Invalid clock')
    const n=q.n*BigInt(fps.numerator),d=q.d*BigInt(fps.denominator)
    return safe((n+d-1n)/d)
}
export function frameLedger(boundaries:Time[],pcm:{sampleRate:number;sampleCount:number},fps={numerator:24,denominator:1},visualTail?:Time) {
    if(boundaries.length<2||rational(boundaries[0]).n!==0n||!Number.isSafeInteger(pcm.sampleRate)||pcm.sampleRate<=0||!Number.isSafeInteger(pcm.sampleCount)||pcm.sampleCount<0)throw Error('Invalid ledger')
    for(let i=1;i<boundaries.length;i++)if(compare(rational(boundaries[i]),rational(boundaries[i-1]))<=0n)throw Error('Nonpositive scene interval')
    const pcmEnd={numerator:String(pcm.sampleCount),denominator:String(pcm.sampleRate)}
    let end=boundaries.at(-1)!
    for(const t of [pcmEnd,...(visualTail===undefined?[]:[visualTail])])if(compare(rational(t),rational(end))>0n)end=t
    const frames=boundaries.map(t=>frameAt(t,fps));frames[frames.length-1]=frameAt(end,fps)
    if(frames.some((v,i)=>i>0&&v<=frames[i-1]))throw Error('Zero-frame scene interval; merge or explicitly reject before rendering')
    const count=frames.at(-1)!,samples=safe((BigInt(count)*BigInt(fps.denominator)*BigInt(pcm.sampleRate)+BigInt(fps.numerator)-1n)/BigInt(fps.numerator))
    return {fps,boundaries:frames,frameCount:count,sceneFrameCounts:frames.slice(1).map((v,i)=>v-frames[i]),sampleRate:pcm.sampleRate,sourceSampleCount:pcm.sampleCount,outputSampleCount:samples,tailPadSamples:samples-pcm.sampleCount}
}
export type FrameLedger = ReturnType<typeof frameLedger>
export function sequenceFrameCounts(durations:Time[],fps={numerator:24,denominator:1}) {
    let sum:Q={n:0n,d:1n};const times:Time[]=['0']
    for(const t of durations){const q=rational(t);if(q.n<=0n)throw Error('Nonpositive duration');sum={n:sum.n*q.d+q.n*sum.d,d:sum.d*q.d};const gcd=(a:bigint,b:bigint):bigint=>b?gcd(b,a%b):a;const g=gcd(sum.n,sum.d);sum={n:sum.n/g,d:sum.d/g};times.push({numerator:String(sum.n),denominator:String(sum.d)})}
    return frameLedger(times,{sampleRate:48000,sampleCount:0},fps).sceneFrameCounts
}
