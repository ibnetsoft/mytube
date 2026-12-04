const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{spawn}=require('node:child_process'),{runRender,resolveFfmpeg}=require('./air_motion_headless.cjs')
const root=path.resolve(__dirname,'..'),web=path.join(root,'auth-web'),req=require('node:module').createRequire(path.join(web,'package.json')),load=req('./tests/load-ts-module.cjs'),core=load(path.join(web,'lib/airMotionPlan.ts'))
const snapshot=p=>({contract:'air_motion_snapshot/v1',projectId:p.projectId,scope:p.scope,aspect:'16:9',assets:p.assets,cuts:p.cuts,audio:p.audio,sourceContracts:p.sourceContracts,...(p.approvedVisualTail?{approvedVisualTail:p.approvedVisualTail}:{})})
async function main(){
 const out=path.resolve(process.argv[2]),read=n=>JSON.parse(fs.readFileSync(path.join(out,n),'utf8')),plan=read('plan-a.json'),files=read('asset-map.json'),prep=read('preparation.json'),frames=[0,2,38,41,55,60,63,64,100,110]
 const bundle=await req('esbuild').build({stdin:{resolveDir:web,contents:`import * as core from './lib/airMotionPlan';import {createMotionCanvasRenderer} from './lib/airMotionCanvas';window.qa={...core,createMotionCanvasRenderer};`},bundle:true,write:false,platform:'browser',format:'iife',define:{'process.env.NODE_ENV':'"production"'}}),browser=await req('@playwright/test').chromium.launch({headless:true,channel:'chrome'});let evidence
 try{const page=await browser.newPage();await page.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!=='http://localhost:43195')return r.abort();const file=files[decodeURIComponent(u.pathname.slice(7))];return r.fulfill(file?{body:fs.readFileSync(file),contentType:'application/octet-stream'}:{contentType:'text/html',body:'<!doctype html><title>Local negative and frame checks</title>'})});await page.goto('http://localhost:43195');await page.addScriptTag({content:bundle.outputFiles[0].text})
  evidence=await page.evaluate(async({plan,frames})=>{
   const bytes=async a=>new Uint8Array(await(await fetch('/asset/'+encodeURIComponent(a.id))).arrayBuffer()),renderer=await window.qa.createMotionCanvasRenderer(plan,bytes),hashes={},states={},reverse={}
   for(const i of frames){states[i]=await renderer.drawFrame(i);hashes[i]=await window.qa.sha256(renderer.canvas.getContext('2d').getImageData(0,0,1920,1080).data)}
   for(const i of [...frames].reverse()){await renderer.drawFrame(i);reverse[i]=await window.qa.sha256(renderer.canvas.getContext('2d').getImageData(0,0,1920,1080).data)}renderer.dispose()
   const toSnapshot=p=>({contract:'air_motion_snapshot/v1',projectId:p.projectId,scope:p.scope,aspect:'16:9',assets:p.assets,cuts:p.cuts,audio:p.audio,sourceContracts:p.sourceContracts}),patch=plan.cuts[0].animation.faces[0].patches.find(p=>p.pose==='open').assetId,source=plan.assets.find(a=>a.id===plan.cuts[0].assetId)
   let shaRejected=false,alphaRejected=false
   const damaged=await window.qa.createMotionCanvasRenderer(plan,async a=>bytes(a.id===patch?source:a));try{await damaged.drawFrame(0)}catch(e){shaRejected=/SHA|hash/.test(String(e))}finally{damaged.dispose()}
   const s=toSnapshot(structuredClone(plan));s.assets.find(a=>a.id===patch).sha256=source.sha256;const p=await window.qa.compileMotionPlan(s),escaped=await window.qa.createMotionCanvasRenderer(p,async a=>bytes(a.id===patch?source:a));try{await escaped.drawFrame(0)}catch(e){alphaRejected=/alpha escaped/.test(String(e))}finally{escaped.dispose()}
   const mutable=structuredClone(plan),owned=await window.qa.createMotionCanvasRenderer(mutable,bytes);mutable.cuts[0].animation.states[0].assetId='invalid-after-creation';await owned.drawFrame(0);const mutationIsolated=hashes[0]===await window.qa.sha256(owned.canvas.getContext('2d').getImageData(0,0,1920,1080).data);owned.dispose()
   return {hashes,states,reverse,shaRejected,alphaRejected,mutationIsolated}
  },{plan,frames})
  assert.deepEqual(evidence.hashes,evidence.reverse);for(const flag of ['shaRejected','alphaRejected','mutationIsolated'])assert.equal(evidence[flag],true)
  fs.writeFileSync(path.join(out,'browser-detailed-evidence.json'),JSON.stringify(evidence,null,2))
 }finally{await browser.close()}
 const expr=read('plan-expression.json'),s=snapshot(expr);s.approvedVisualTail='10';s.cuts[0].animation.states[0].end=240
 for(const loop of s.cuts[0].animation.ambient){loop.end_ms=10000;loop.provenanceHash=await core.sha256(core.canonical({...prep.ambient,end_ms:10000}))}
 const ten=await core.compileMotionPlan(s);fs.writeFileSync(path.join(out,'plan-10.json'),JSON.stringify(ten,null,2))
 const rows=[],gpuData=[],gpu=spawn('nvidia-smi',['--query-gpu=timestamp,name,utilization.gpu,utilization.encoder,memory.used,memory.total','--format=csv,noheader,nounits','-lms','500'],{windowsHide:true});gpu.stdout.on('data',b=>gpuData.push(b.toString()));gpu.on('error',()=>{})
 try{for(const [name,p,overlap]of [['a-current',plan,1],['a-overlap2',plan,2],['10',ten,1]]){
  const result=await runRender({plan:p,assets:files,audioPath:prep.voice,pcmPath:path.join(out,'source-48k.f32le'),output:path.join(out,'motion004-'+name+'.mp4'),ffmpeg:resolveFfmpeg(),sampleFrames:name.startsWith('a-')?frames:undefined,overlap})
  if(name.startsWith('a-')){assert.deepEqual(result.frameHashes,evidence.hashes);assert.deepEqual(result.frameStates,evidence.states);assert.equal(result.maxPendingFrames,1);assert(result.producerPeak<=overlap)}
  rows.push({name,...result});fs.writeFileSync(path.join(out,'additional-benchmarks.json'),JSON.stringify(rows,null,2));console.log(name,result.totalFps,result.producerPeak,result.bytes)
 }}finally{gpu.kill();fs.writeFileSync(path.join(out,'additional-gpu-telemetry.csv'),gpuData.join(''))}
}
if(require.main===module)main().catch(e=>{console.error(e,e.renderStats);process.exitCode=1})
