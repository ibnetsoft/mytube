/* Local feasibility helper, deliberately not registered in any production queue. */
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),http=require('node:http'),crypto=require('node:crypto'),{spawn,execFileSync}=require('node:child_process'),{once}=require('node:events')
const web=path.resolve(__dirname,'../auth-web'),req=require('node:module').createRequire(path.join(web,'package.json'))
const {launchOwnedChromium}=require('./air_motion_chromium.cjs')
const digest=b=>crypto.createHash('sha256').update(b).digest('hex')
function appendResourceSample(stats,sample){
 stats.resourceSamplesTotal=(stats.resourceSamplesTotal||0)+1
 stats.resources.push(sample)
 // Preserve observations across the whole job, including early/middle time,
 // rather than keeping only startup plus the last few minutes of a long job.
 if(stats.resources.length>256)stats.resources=stats.resources.filter((_,i)=>i%2===0)
}
function frameEvaluationTimeoutMs(frameCount){
 if(!Number.isSafeInteger(frameCount)||frameCount<1)throw Error('Invalid frame count for render timeout')
 // Existing 10-minute minimum, with a conservative six-fps long-job budget.
 // This bounds the awaited frame loop only; startup/HTTP/cancellation stay unchanged.
 return Math.min(2*60*60*1000,Math.max(10*60*1000,Math.ceil(frameCount/6)*1000+120000))
}
let installedFfmpeg
function resolveFfmpeg(requested){
 const runtime=require('./air_motion_runtime.cjs').loadRuntime()
 if(runtime){if(requested&&path.resolve(requested)!==path.resolve(runtime.tools.ffmpeg))throw Error('Only the verified bundled FFmpeg executable is allowed');return runtime.tools.ffmpeg}
 installedFfmpeg ||= execFileSync('python',['-c','import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())'],{encoding:'utf8',windowsHide:true}).trim()
 if(requested&&path.resolve(requested)!==path.resolve(installedFfmpeg))throw Error('Only the existing imageio-ffmpeg executable is allowed')
 return installedFfmpeg
}
class FrameBridge {
 constructor({width,height,count,write}){this.bytes=width*height*4;this.count=count;this.write=write;this.next=0;this.pending=0;this.maxPending=0;this.totalBytes=0;this.writeMs=0}
 async accept(index,body){if(this.pending||index!==this.next||index>=this.count||body.length!==this.bytes)throw Error('Invalid/busy frame sequence or size')
  this.pending++;this.maxPending=Math.max(this.maxPending,this.pending);const start=performance.now()
  try{await this.write(body);this.next++;this.totalBytes+=body.length}finally{this.writeMs+=performance.now()-start;this.pending--}
 }
}
async function writeFrame(stream,bytes){
 // A true write() result is capacity, not a buffer-ownership release. Wait for
 // both completion and backpressure before recycling the single frame buffer.
 let ready=true
 const completed=new Promise((resolve,reject)=>{ready=stream.write(bytes,e=>e?reject(e):resolve())})
 await Promise.all([completed,ready?Promise.resolve():once(stream,'drain')])
}
async function runRender({plan,assets,audioPath,pcmPath,output,ffmpeg,encoder='h264_nvenc',nvencDevice,channel='chrome',diagnostics=false,sampleFrames,overlap=1,signal,onProgress=()=>{}}){
 const callStarted=performance.now()
 signal?.throwIfAborted()
 if(!['h264_nvenc','libx264'].includes(encoder)||nvencDevice!==undefined&&(!Number.isInteger(nvencDevice)||nvencDevice<0))throw Error('Invalid encoder')
 ffmpeg=resolveFfmpeg(ffmpeg)
 // Validate before launch using the same compiled module as the browser.
 const load=req('./tests/load-ts-module.cjs'),core=load(path.join(web,'lib/airMotionPlan.ts'));await core.validateMotionPlan(plan)
 sampleFrames=sampleFrames||[0,Math.floor(plan.ledger.frameCount/2),plan.ledger.frameCount-1]
 if(![1,2].includes(overlap)||!Array.isArray(sampleFrames)||sampleFrames.length>32||sampleFrames.some(i=>!Number.isSafeInteger(i)||i<0||i>=plan.ledger.frameCount))throw Error('Invalid bounded frame sampling/overlap')
 output=path.resolve(output);await fsp.mkdir(path.dirname(output),{recursive:true})
 if(fs.existsSync(output)||fs.existsSync(output+'.partial.mp4'))throw Error('Output already exists')
 const assetStarted=performance.now(),allowed=new Map()
 for(const asset of plan.assets){const filename=assets[asset.id];if(!filename)throw Error('Missing explicit asset path');const stat=await fsp.stat(filename);if(!stat.isFile()||stat.size>150*1024*1024)throw Error('Invalid asset file');const bytes=await fsp.readFile(filename);if(digest(bytes)!==asset.sha256)throw Error('Source hash mismatch');allowed.set(asset.id,{filename:path.resolve(filename),size:stat.size})}
 if(!audioPath||digest(await fsp.readFile(audioPath))!==plan.audio.sha256)throw Error('Original recording SHA256 mismatch')
 const pcm=await fsp.readFile(pcmPath);if(pcm.length!==plan.audio.pcm.sampleCount*4||digest(pcm)!==plan.audio.pcm.sha256)throw Error('PCM bytes/sample count mismatch (mono f32le required)')
 const nonce=crypto.randomBytes(24).toString('hex'),prefix='/'+nonce,started=performance.now(),partial=output+'.partial.mp4'
 const stats={encoder,frameCount:plan.ledger.frameCount,preflightMs:started-callStarted,assetValidationMs:started-assetStarted,canvasMs:0,readbackMs:0,bridgeMs:0,blockedRequests:[],frameHashes:{},cpuStart:process.cpuUsage(),nodeRssPeak:process.memoryUsage().rss,ffmpegProgress:{},failures:[],afterEffectsLaunches:0,paidApiCalls:0}
 let processError,browser,ff,ffClosed,server,origin,aborted=false,done=false,stderr='',bundle,activeRequest=false,monitor,monitorTask=Promise.resolve(),monitorBusy=false
 const abort=e=>{if(!aborted){aborted=true;processError=e;if(ff&&!done)ff.kill()}}
 const cancel=()=>{abort(signal.reason||Error('Render cancelled'));browser?.close().catch(()=>{})};signal?.addEventListener('abort',cancel,{once:true})
 const args=['-hide_banner','-nostdin','-loglevel','error','-f','rawvideo','-pixel_format','rgba','-video_size',`${plan.profile.width}x${plan.profile.height}`,'-framerate','24','-i','pipe:0','-f','f32le','-ar','48000','-ac','1','-i',path.resolve(pcmPath),'-map','0:v','-map','1:a','-vf','format=yuv420p','-c:v',encoder,...(encoder==='h264_nvenc'?['-preset','p4',...(nvencDevice===undefined?[]:['-gpu',String(nvencDevice)])]:['-preset','fast','-threads','4']),'-b:v','8M','-c:a','aac','-b:a','192k','-af',`apad=whole_len=${plan.ledger.outputSampleCount},atrim=end_sample=${plan.ledger.outputSampleCount}`,'-frames:v',String(plan.ledger.frameCount),'-video_track_timescale','24000','-movie_timescale','48000','-movflags','+faststart','-progress','pipe:3','-f','mp4',partial]
 try{
  signal?.throwIfAborted()
  const bundleStarted=performance.now(),compiled=await req('esbuild').build({stdin:{resolveDir:web,contents:`import {createMotionCanvasRenderer} from './lib/airMotionCanvas';import {exportWebMotion,imageArtwork,readWebPsd} from './lib/stdWebMotion';window.air={createMotionCanvasRenderer,exportWebMotion,imageArtwork,readWebPsd};`},bundle:true,platform:'browser',format:'iife',write:false,define:{'process.env.NODE_ENV':'"production"'}});bundle=compiled.outputFiles[0].contents;stats.coreBundleMs=performance.now()-bundleStarted
  ff=spawn(ffmpeg,args,{stdio:['pipe','ignore','pipe','pipe'],windowsHide:true});stats.ffmpegPid=ff.pid
  ffClosed=new Promise(resolve=>ff.once('close',resolve))
  onProgress({phase:'encoder_initialization',encoder,ffmpegPid:ff.pid})
  const encoderStarted=performance.now(),ffDone=new Promise((resolve,reject)=>{ff.on('error',reject);ff.on('close',code=>{stats.encoderLifetimeMs=performance.now()-encoderStarted;done=true;code===0?resolve():reject(Error(`FFmpeg ${code}: ${stderr}`))})});ffDone.catch(e=>abort(e))
  ff.stdin.on('error',e=>abort(e));ff.stderr.on('data',b=>{stderr=(stderr+b.toString()).slice(-16000)})
  let progress='';ff.stdio[3].on('data',b=>{progress+=b.toString();const lines=progress.split('\n');progress=lines.pop();for(const line of lines){const i=line.indexOf('=');if(i>0)stats.ffmpegProgress[line.slice(0,i)]=line.slice(i+1).trim()}})
  const bridge=new FrameBridge({width:plan.profile.width,height:plan.profile.height,count:plan.ledger.frameCount,write:async bytes=>{if(processError)throw processError;await writeFrame(ff.stdin,bytes)}})
  const frameBuffer=Buffer.allocUnsafe(bridge.bytes)
  server=http.createServer(async(request,response)=>{
   try{
    if(request.headers.host!==new URL(origin).host||request.url?.includes('?')){response.writeHead(403).end();return}
    const url=request.url,send=(type,body)=>{response.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff'});response.end(body)}
    if(request.method==='GET'){
     if(url===prefix+'/')return send('text/html',`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self' blob:; media-src 'self' blob:; style-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"><canvas></canvas><script src="${prefix}/core.js"></script>`)
     if(url===prefix+'/core.js')return send('text/javascript',bundle)
     if(url===prefix+'/plan')return send('application/json',JSON.stringify(plan))
     if(url===prefix+'/pcm')return send('application/octet-stream',pcm)
     const match=new RegExp('^'+prefix+'/asset/([^/]+)$').exec(url||'');if(match&&allowed.has(decodeURIComponent(match[1]))){const a=allowed.get(decodeURIComponent(match[1]));response.writeHead(200,{'Content-Length':a.size,'Content-Type':'application/octet-stream'});fs.createReadStream(a.filename).pipe(response);return}
     response.writeHead(404).end();return
    }
    if(request.method!=='POST'||request.headers.origin!==origin||!new RegExp('^'+prefix+'/frame/\\d+$').test(url||'')||activeRequest){response.writeHead(403).end();return}
    const index=Number(url.split('/').pop());if(index!==bridge.next||Number(request.headers['content-length'])!==bridge.bytes){response.writeHead(409).end();request.resume();return}
    activeRequest=true;const body=frameBuffer;let offset=0
    try{for await(const chunk of request){if(offset+chunk.length>body.length)throw Error('Oversized frame');chunk.copy(body,offset);offset+=chunk.length}
     if(offset!==body.length)throw Error('Truncated frame');if(sampleFrames.includes(index))stats.frameHashes[index]=digest(body)
     await bridge.accept(index,body);stats.acceptedFrames=index+1;response.writeHead(204).end();stats.nodeRssPeak=Math.max(stats.nodeRssPeak,process.memoryUsage().rss);if(index%24===0)onProgress({phase:'frame_composition_encoding',frame:index+1,total:plan.ledger.frameCount})
    }finally{activeRequest=false}
   }catch(e){response.writeHead(400).end('Invalid frame');abort(e)}
  });server.requestTimeout=120000;server.headersTimeout=10000
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});origin=`http://127.0.0.1:${server.address().port}`
  if(channel!=='chrome')throw Error('Only the existing Chrome channel is supported')
  const chromiumStarted=performance.now();browser=await launchOwnedChromium();signal?.throwIfAborted();const page=browser;await page.goto(origin+prefix+'/');await page.waitForCore();stats.chromiumReadyMs=performance.now()-started;stats.chromiumLaunchReadyMs=performance.now()-chromiumStarted
  onProgress({phase:'chromium_ready',chromiumPid:browser.pid})
  stats.resources=[]
  const sample=async()=>{if(monitorBusy)return;monitorBusy=true;try{const info=await browser.processInfo(),ids=[process.pid,ff.pid,...info.processInfo.map(p=>p.id)]
    const script=`Get-Process -Id ${ids.join(',')} -ErrorAction SilentlyContinue | Select-Object Id,CPU,WorkingSet64 | ConvertTo-Json -Compress`
    const readings=await new Promise(resolve=>{const ps=spawn('powershell',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true});let data='';const timeout=setTimeout(()=>{if(ps.exitCode===null)ps.kill();resolve([])},2000);ps.stdout.on('data',b=>data+=b);ps.on('error',()=>{clearTimeout(timeout);resolve([])});ps.on('close',()=>{clearTimeout(timeout);try{resolve(JSON.parse(data))}catch{resolve([])}})})
    const gpu=await new Promise(resolve=>{const command=spawn('nvidia-smi',['--query-gpu=name,utilization.gpu,utilization.encoder,memory.used,memory.total','--format=csv,noheader,nounits'],{windowsHide:true});let data='';const timeout=setTimeout(()=>{command.kill();resolve(null)},2000);command.stdout.on('data',b=>data+=b);command.on('error',()=>{clearTimeout(timeout);resolve(null)});command.on('close',()=>{clearTimeout(timeout);resolve(data.trim()||null)})})
    const rows=Array.isArray(readings)?readings:[readings];stats.ownedWorkingSetPeak=Math.max(stats.ownedWorkingSetPeak||0,rows.reduce((n,p)=>n+Number(p?.WorkingSet64||0),0))
    appendResourceSample(stats,{atMs:performance.now()-started,processes:readings,deviceGpuCsv:gpu,chromeCpu:info.processInfo.map(p=>({id:p.id,type:p.type,cpuTime:p.cpuTime}))})
   }catch{}finally{monitorBusy=false}}
  const scheduleSample=()=>{if(!monitorBusy)monitorTask=sample()};scheduleSample();monitor=setInterval(scheduleSample,2000)
  if(diagnostics){stats.security=await page.evaluate(async({origin,prefix})=>{const external=await fetch('https://example.com').then(()=>false,()=>true),outside=await fetch('/forbidden').then(r=>!r.ok,()=>true);const bad=await fetch(prefix+'/frame/99999',{method:'POST',body:new Uint8Array(4)}),short=await fetch(prefix+'/frame/0',{method:'POST',body:new Uint8Array(4)}),asset=await fetch(prefix+'/asset/undeclared'),nonce=await fetch('/wrong-nonce/plan');return {externalBlocked:external,outsideBlocked:outside,badSequenceRejected:bad.status===409,badLengthRejected:short.status===409,undeclaredAssetRejected:asset.status===404,wrongNonceRejected:nonce.status===404}}, {origin,prefix})
   const denied=await fetch(origin+prefix+'/frame/0',{method:'POST',headers:{Origin:'http://unauthorized.invalid'},body:Buffer.alloc(4)});stats.security.wrongOriginRejected=denied.status===403
  }
  stats.frameTransport='direct HTTP binary; CDP Network/Fetch domains never enabled'
  const result=await page.evaluate(async({prefix,sampleFrames,overlap})=>{
   const plan=await(await fetch(prefix+'/plan')).json(),prepareStarted=performance.now(),renderer=await window.air.createMotionCanvasRenderer(plan,async a=>new Uint8Array(await(await fetch(prefix+'/asset/'+encodeURIComponent(a.id))).arrayBuffer())),rendererPreparationMs=performance.now()-prepareStarted
   const gl=document.createElement('canvas').getContext('webgl'),ext=gl?.getExtension('WEBGL_debug_renderer_info'),graphics=gl?{vendor:gl.getParameter(ext?ext.UNMASKED_VENDOR_WEBGL:gl.VENDOR),renderer:gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER)}:null
   let canvasMs=0,readbackMs=0,bridgeMs=0,inFlight=null,producerPeak=1,ctxAttributes;const frameStates={},start=performance.now()
   try{const ctx=renderer.canvas.getContext('2d',{willReadFrequently:true});ctxAttributes=ctx.getContextAttributes?.();for(let i=0;i<plan.ledger.frameCount;i++){
    let t=performance.now();const state=await renderer.drawFrame(i);if(sampleFrames.includes(i))frameStates[i]=state;canvasMs+=performance.now()-t
    t=performance.now();const rgba=ctx.getImageData(0,0,renderer.canvas.width,renderer.canvas.height).data;readbackMs+=performance.now()-t
    if(inFlight){producerPeak=2;await inFlight;inFlight=null}
    const sent=performance.now(),upload=fetch(prefix+'/frame/'+i,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:rgba}).then(response=>{if(!response.ok)throw Error('Frame rejected '+response.status);bridgeMs+=performance.now()-sent})
    if(overlap===2){inFlight=upload;upload.catch(()=>{})}else await upload
   }if(inFlight)await inFlight}finally{renderer.dispose()}
   return {canvasMs,readbackMs,bridgeMs,graphics,canvasContextAttributes:ctxAttributes,graphicsProbeScope:"separate WebGL context; canvasContextAttributes describes the export canvas",frameStates,producerPeak,overlap,rendererPreparationMs,compositionStats:renderer.getStats?.(),frameLoopMs:performance.now()-start}
  },{prefix,sampleFrames,overlap},{timeoutMs:frameEvaluationTimeoutMs(plan.ledger.frameCount)})
  Object.assign(stats,result);if(bridge.next!==plan.ledger.frameCount)throw Error('Incomplete frame stream')
  const drainStarted=performance.now();ff.stdin.end();await ffDone;stats.encoderDrainMs=performance.now()-drainStarted;const finalizeStarted=performance.now();await fsp.rename(partial,output);stats.outputFinalizeMs=performance.now()-finalizeStarted
  Object.assign(stats,{bridgeBytes:bridge.totalBytes,maxPendingFrames:bridge.maxPending,encoderBackpressureMs:bridge.writeMs,stderr,bytes:(await fsp.stat(output)).size,totalMs:performance.now()-started,nodeCpu:process.cpuUsage(stats.cpuStart)})
  stats.canvasFps=stats.frameCount/(stats.canvasMs/1000);stats.totalFps=stats.frameCount/(stats.totalMs/1000);stats.bridgeMBps=stats.bridgeBytes/1e6/(stats.bridgeMs/1000)
  return stats
 }catch(e){stats.stderr=stderr;stats.encoderFailure=processError?String(processError):null;stats.failures.push(String(e));e.renderStats=stats;throw e}
 finally{signal?.removeEventListener('abort',cancel);clearInterval(monitor);await monitorTask;if(browser)await browser.close();if(ff&&!done)ff.kill();if(ffClosed)await ffClosed;if(server)await new Promise(resolve=>server.close(resolve));if(fs.existsSync(partial))await fsp.unlink(partial)}
}
module.exports={FrameBridge,writeFrame,runRender,resolveFfmpeg,appendResourceSample,frameEvaluationTimeoutMs}
if(require.main===module){const file=process.argv[2];if(!file)throw Error('Supply a local JSON job with explicit asset/PCM paths');runRender(JSON.parse(fs.readFileSync(file,'utf8'))).then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e,e.renderStats);process.exitCode=1})}
