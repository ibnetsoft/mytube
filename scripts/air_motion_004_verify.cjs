/* Local synthetic QA only. No production registration, generation or TTS. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{spawn,execFileSync}=require('node:child_process')
const root=path.resolve(__dirname,'..'),web=path.join(root,'auth-web'),req=require('node:module').createRequire(path.join(web,'package.json')),load=req('./tests/load-ts-module.cjs'),core=load(path.join(web,'lib/airMotionPlan.ts')),adapter=load(path.join(web,'lib/airMotionFrozenAdapter.ts')),clock=load(path.join(web,'lib/airMotionClock.ts')),{runRender,resolveFfmpeg}=require('./air_motion_headless.cjs'),hash=b=>crypto.createHash('sha256').update(b).digest('hex')
async function main(){
 const out=path.resolve(process.argv[2]||path.join(root,'output/air-motion-004-20261204')),read=n=>JSON.parse(fs.readFileSync(path.join(out,n),'utf8')),prep=read('preparation.json'),stateB=read('state-b.json'),outer=prep.frozen,original=outer.frozen,source=original.ordered[0].source,ffmpeg=resolveFfmpeg()
 const pcmPath=path.join(out,'source-48k.f32le');if(!fs.existsSync(pcmPath))execFileSync(ffmpeg,['-v','error','-i',prep.voice,'-ac','1','-ar','48000','-f','f32le',pcmPath],{windowsHide:true})
 const pcm=fs.readFileSync(pcmPath),pcmMeta={sampleRate:48000,sampleCount:pcm.length/4,sha256:hash(pcm)},files={},dimensions={}
 const addSource=(id,file,sha)=>{files[id]=file;dimensions[id]={width:960,height:540};return {id,sha256:sha,kind:'image',width:960,height:540}}
 function library(id,file,sha,loop,prefix){const assets=[addSource(id,file,sha)],ids=[]
  loop.frames.forEach((f,i)=>{const assetId=prefix+'gif-'+i;files[assetId]=f.gcs_path;assets.push({id:assetId,sha256:f.sha256,kind:'patch',width:960,height:540,parent:{id,sha256:sha}});ids.push(assetId)})
  const patches=prep.patches.map(p=>{const assetId=prefix+p.pose;files[assetId]=p.file;assets.push({id:assetId,sha256:p.sha256,kind:'patch',width:960,height:540,parent:{id,sha256:sha}});return {pose:p.pose,assetId,keys:p.keys}})
  const expressionId=prefix+'expression';files[expressionId]=prep.expression.file;assets.push({id:expressionId,sha256:prep.expression.sha256,kind:'patch',width:960,height:540,parent:{id,sha256:sha}})
  return {assets,ambient:[{loop,gifSha256:prep.ambient.gif_sha256,frameAssetIds:ids}],patches,expressionId}
 }
 const lib=library(source.id,prep.source,prep.source_sha256,prep.ambient,'a-'),frozen=structuredClone(original);frozen.ordered[0].ambient_loops=[prep.ambient]
 const input=outer.face_motion,receipt={version:1,cues:input.cues.map((c,i)=>({...c,source_sha256:prep.source_sha256,patches:lib.patches.slice(i?3:0,i?5:3).map(p=>lib.assets.find(a=>a.id===p.assetId).sha256),render_review:{passed:true,reason:'Local synthetic fixture only: actual source/decoded AE contact sheet inspected; ROI-clipped copies preserve the same feature pixels.',frame_sha256:prep.local_review.evidence_sha256}}))}
 const prepared={assets:lib.assets,ambient:lib.ambient,motion:{input,receipt,audioSha256:prep.audio_sha256,patches:[lib.patches.slice(0,3),lib.patches.slice(3)]}}
 const validation={project:outer.project,scenes:[{scene_number:1,metadata:{scene_effect_directions:frozen.ordered[0].editor_effect_directions}}],assets:[source]}
 const planA=await adapter.compileFrozenMotionPlan({projectId:outer.project.id,frozen,scope:{kind:'scene_excerpt',projectOrigin:null},dimensions,pcm:pcmMeta,prepared:{'1:0':prepared},validation})
 fs.writeFileSync(path.join(out,'plan-a.json'),JSON.stringify(planA,null,2))
 // Reuse the source-bound eyelid PNG as an explicitly synthetic expression fixture.
 const expressive=structuredClone(frozen),fingerprint=expressive.ordered[0].editor_effect_directions[0].face_motion[0].source_fingerprint
 expressive.ordered[0].editor_effect_directions.push({id:'face_expression',face_expressions:[{id:12,character:'Mina',center:[.5,.43],source_fingerprint:fingerprint,window:{start:3.25,duration:.5}}]})
 const expressionInput={version:1,id:12,character:'Mina',center:[.5,.43],source_sha256:prep.source_sha256,state_id:null,start_frame:78,end_frame:90},expressionReceipt={...expressionInput,reviewed:true,patch_sha256:prep.expression.sha256}
 const planExpression=await adapter.compileFrozenMotionPlan({projectId:outer.project.id,frozen:expressive,scope:{kind:'scene_excerpt',projectOrigin:null},dimensions,pcm:pcmMeta,prepared:{'1:0':{...prepared,expressions:{input:expressionInput,receipt:expressionReceipt,patches:[{assetId:lib.expressionId,boxes:prep.expression.boxes}]}}},validation})
 fs.writeFileSync(path.join(out,'plan-expression.json'),JSON.stringify(planExpression,null,2))
 // Frozen state choices come from the existing native evaluator, never a second scheduler.
 const freeze=load(path.join(web,'lib/stdWuxiaNative.ts')).freezeWuxiaScene,ends=[4.597551020408165,10.13,15.26,20.39,25.52,30.65,35.78,40.91,46.04,51.17,56.30,60],ledger=clock.frameLedger([0,...ends],pcmMeta),cuts=[structuredClone(planA.cuts[0])],assetMap=new Map(planA.assets.map(a=>[a.id,a]));let start=ends[0]
 for(let i=1;i<ends.length;i++){
  const end=ends[i],number=i+1,count=ledger.sceneFrameCounts[i],aLoop={...prep.ambient,end_ms:Math.ceil((end-start)*1000)},bLoop={...stateB.ambient,end_ms:Math.ceil((end-start)*1000)},a=library('qa-a',prep.source,prep.source_sha256,aLoop,'d-a-'),b=library('qa-b',stateB.source,stateB.sha256,bLoop,'d-b-')
  for(const asset of [...a.assets,...b.assets])assetMap.set(asset.id,asset)
  const state=(id,sha,from,to,loop)=>({asset_id:id,sha256:sha,start:from,end:to,media_url:'/api/std/assets/gcs-file?bucket=local-fixture&path='+id+'.png',ambient_loops:[loop]})
  const project={id:outer.project.id,project_payload:{structure:{wuxia_ae_package:{contract:'wuxia_still_ae_episode/v1',scenes:[{scene_id:'S'+number,state_timing_authoritative:true,preview_start_seconds:start,preview_duration_seconds:end-start,states:[state('qa-a',prep.source_sha256,0,.5,aLoop),state('qa-b',stateB.sha256,.5,1,bLoop)],graphics:[]}]}}}}
  const native=freeze(project,number,[],start,end,24,{asset_type:'image',metadata:{sha256:prep.source_sha256,gcs_bucket:'local-fixture',gcs_path:'qa-a.png'}},true)
  assert(native.samples.some(s=>s.state==='qa-b'))
  const scene={number,start,end,source:{id:'qa-a'},wuxia_timeline:native},p={assets:[...a.assets,...b.assets],ambient:[...a.ambient,...b.ambient]},animation=await load(path.join(web,'lib/airMotionPreparedAdapter.ts')).preparedAnimation(scene,p,[...assetMap.values()],[],original.audio,count)
  // Blink and expression windows deliberately avoid each other. Each is bound
  // to its own state/source SHA; no production approval is asserted by this fixture.
  for(const libState of [a,b]){
   const id=libState.assets[0].id,span=animation.states.find(s=>s.assetId===id),from=span.start+Math.min(8,Math.floor((span.end-span.start)/4))
   if(from+12<span.end){animation.faces.push({mode:'blink',sourceId:id,character:'Mina',boxes:input.cues[1].boxes,ranges:[{start:from,end:from+4}],patches:libState.patches.slice(3).map(({pose,assetId})=>({pose,assetId})),keys:[],receiptHash:await core.sha256(core.canonical({fixture_only:true,source_sha256:libState.assets[0].sha256,review:prep.local_review}))});animation.faces.push({mode:'expression',sourceId:id,character:'Mina',boxes:prep.expression.boxes,ranges:[{start:from+6,end:from+12}],patches:[{pose:'active',assetId:libState.expressionId}],keys:[],receiptHash:await core.sha256(core.canonical({fixture_only:true,expression:prep.expression,source_sha256:libState.assets[0].sha256}))})}
  }
  cuts.push({sceneId:String(number),cutId:'qa-'+number,start,end,assetId:'qa-a',motion:structuredClone(cuts[0].motion),animation});start=end
 }
 const snapshot={contract:'air_motion_snapshot/v1',projectId:planA.projectId,scope:planA.scope,aspect:'16:9',assets:[...assetMap.values()],cuts,audio:planA.audio,sourceContracts:[...planA.sourceContracts,{contract:'wuxia_native_timeline',sha256:await core.sha256(core.canonical(cuts.slice(1).map(c=>c.animation.states)))}]}
 const planD=await core.compileMotionPlan(snapshot);fs.writeFileSync(path.join(out,'plan-d.json'),JSON.stringify(planD,null,2));assert.equal(planD.ledger.frameCount,1440)
 // Continuous camera check, in addition to the fixed-camera AE reference.
 const moving=structuredClone(planA.cuts[0]);moving.motion.keys[0].scale=1.08;moving.motion.keys[1]={...moving.motion.keys[1],x:.53,scale:1.08}
 const camera=await core.compileMotionPlan({...snapshot,assets:planA.assets,cuts:[moving],sourceContracts:planA.sourceContracts});fs.writeFileSync(path.join(out,'plan-camera.json'),JSON.stringify(camera,null,2))
 await browserCheck(planA,files,out)
 const gpuData=[],gpu=spawn('nvidia-smi',['--query-gpu=timestamp,name,utilization.gpu,utilization.encoder,memory.used,memory.total','--format=csv,noheader,nounits','-lms','500'],{windowsHide:true});gpu.stdout.on('data',b=>gpuData.push(b.toString()));gpu.on('error',()=>{})
 const runs=[]
 try{for(const [name,plan]of [['a',planA],['expression',planExpression],['camera',camera],['d',planD]]){
  const r=await runRender({plan,assets:files,audioPath:prep.voice,pcmPath,output:path.join(out,'motion004-'+name+'.mp4'),encoder:'h264_nvenc',diagnostics:name==='a'});runs.push({name,...r});fs.writeFileSync(path.join(out,'benchmarks.json'),JSON.stringify(runs,null,2));console.log('PASS render',name,plan.ledger.frameCount,r.totalFps)
  if(name==='a'){const browser=read('browser-evidence.json');assert.deepEqual(r.frameHashes,browser.hashes);assert.deepEqual(r.frameStates,browser.states)}
 }}finally{gpu.kill();fs.writeFileSync(path.join(out,'gpu-telemetry.csv'),gpuData.join(''))}
 fs.writeFileSync(path.join(out,'asset-map.json'),JSON.stringify(files,null,2));assert.equal(hash(fs.readFileSync(prep.voice)),prep.audio_sha256)
}
async function browserCheck(plan,files,out,indices=[0,Math.floor(plan.ledger.frameCount/2),plan.ledger.frameCount-1],evidenceName='browser-evidence.json'){
 const bundle=await req('esbuild').build({stdin:{resolveDir:web,contents:`import {createMotionCanvasRenderer} from './lib/airMotionCanvas';import {sha256} from './lib/airMotionPlan';window.qa={createMotionCanvasRenderer,sha256};`},bundle:true,write:false,platform:'browser',format:'iife',define:{'process.env.NODE_ENV':'"production"'}}),browser=await req('@playwright/test').chromium.launch({headless:true,channel:'chrome'})
 try{const page=await browser.newPage();await page.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!=='http://localhost:43196')return r.abort();if(u.pathname.startsWith('/asset/')){const id=decodeURIComponent(u.pathname.slice(7));return files[id]?r.fulfill({body:fs.readFileSync(files[id]),contentType:'application/octet-stream'}):r.fulfill({status:404})}return r.fulfill({contentType:'text/html',body:'<!doctype html><title>Local animation QA</title>'})});await page.goto('http://localhost:43196');await page.addScriptTag({content:bundle.outputFiles[0].text})
  const evidence=await page.evaluate(async({plan,indices})=>{const r=await window.qa.createMotionCanvasRenderer(plan,async a=>new Uint8Array(await(await fetch('/asset/'+encodeURIComponent(a.id))).arrayBuffer())),hashes={},states={},reverse={}
   for(const i of indices){states[i]=await r.drawFrame(i);hashes[i]=await window.qa.sha256(r.canvas.getContext('2d').getImageData(0,0,1920,1080).data)}
   for(const i of [...indices].reverse()){await r.drawFrame(i);reverse[i]=await window.qa.sha256(r.canvas.getContext('2d').getImageData(0,0,1920,1080).data)}r.dispose();return {hashes,states,reverse}},{plan,indices})
  assert.deepEqual(evidence.hashes,evidence.reverse);fs.writeFileSync(path.join(out,evidenceName),JSON.stringify(evidence,null,2))
 }finally{await browser.close()}
}
if(require.main===module)main().catch(e=>{console.error(e,e.renderStats);process.exitCode=1})

module.exports={browserCheck}
