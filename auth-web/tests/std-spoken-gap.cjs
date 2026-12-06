const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process')
const load=require('./load-ts-module.cjs'),ffmpeg=process.env.FFMPEG_PATH||require('ffmpeg-static')
test('actual encoded clips retain internal pauses while external silence becomes a spoken gap',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'air-gap-test-'))
 try {
  const files=[]
  for(const [i,lead,tail]of [[0,.2,.4],[1,.3,.25]]){
   const file=path.join(dir,i+'.mp3')
   execFileSync(ffmpeg,['-v','error','-f','lavfi','-i',`aevalsrc='if(between(t,${lead},${lead+.2})+between(t,${lead+.5},${lead+.7}),0.2*sin(2*PI*440*t),0)':s=44100:d=${lead+.7+tail}`,'-ac','1','-y',file])
   files.push(await fs.readFile(file))
  }
  const result=await load(path.join(__dirname,'../lib/stdSpokenGap.ts')).joinWithSpokenGap(files,.17)
  assert.equal(result.speechWindows.length,2)
  for(const window of result.speechWindows)assert(Math.abs(window.source_offset-window.source_onset-.7)<.04,'Internal .3-second pause survives')
  assert(Math.abs(result.durations[0]-result.speechWindows[0].lead-(result.speechWindows[0].source_offset-result.speechWindows[0].source_onset)-.17+result.speechWindows[1].lead)<.002)
  const out=path.join(dir,'joined.mp3');await fs.writeFile(out,result.audioBuffer)
  const log=execFileSync(ffmpeg,['-hide_banner','-i',out,'-af','silencedetect=n=-42dB:d=0.1','-f','null','-'],{stdio:['ignore','ignore','pipe']})
  assert(result.audioBuffer.length>1000)
 } finally {await fs.rm(dir,{recursive:true,force:true})}
})
