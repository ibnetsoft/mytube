/** Original accompaniment composed in AIR's existing procedural workflow.
 * Quiet worship-style piano/soft pad; no named song, sampled recording or music API. */
export function scriptureMusicWav(seconds=30){
    if(seconds!==30)throw Error('말씀 연주는 30초입니다.')
    const rate=32000,length=rate*seconds,samples=new Float64Array(length),chords=[[48,55,62,64],[45,52,55,60],[41,48,52,57],[43,50,55,60],[48,55,60,64],[41,48,55,60]]
    const note=(m:number)=>440*2**((m-69)/12)
    const add=(m:number,start:number,duration:number,gain:number,pad=false)=>{const f=note(m);for(let i=Math.max(0,Math.floor(start*rate));i<Math.min(length,Math.floor((start+duration)*rate));i++){const t=i/rate-start,env=pad?(1-Math.exp(-t*1.3))*Math.exp(-t*.65):(1-Math.exp(-t*65))*Math.exp(-t*1.65);samples[i]+=gain*env*(Math.sin(2*Math.PI*f*t)+.28*Math.sin(2*Math.PI*f*2.002*t)*Math.exp(-t*1.6)+.12*Math.sin(2*Math.PI*f*3*t)*Math.exp(-t*2.5))}}
    for(let bar=0;bar<6;bar++){const chord=chords[bar],t=bar*5;for(const m of chord)add(m,t,7,.017,true);add(chord[0]-12,t,4,.065);for(let n=0;n<8;n++){const order=[1,2,3,2,0,2,1,3],m=chord[order[n]]+(n%3===2?12:0);add(m,t+.16+n*.59,3.1,.045)}}
    let peak=.001;for(let i=0;i<length;i++){const t=i/rate;samples[i]*=Math.max(0,Math.min(1,t/1.3,(seconds-t)/2.5));peak=Math.max(peak,Math.abs(samples[i]))}
    const data=Buffer.alloc(44+length*2);data.write('RIFF');data.writeUInt32LE(data.length-8,4);data.write('WAVEfmt ',8);data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);data.writeUInt32LE(rate,24);data.writeUInt32LE(rate*2,28);data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);data.write('data',36);data.writeUInt32LE(length*2,40)
    for(let i=0;i<length;i++)data.writeInt16LE(Math.round(samples[i]/peak*.65*32767),44+i*2)
    return data
}
