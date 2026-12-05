/* Existing AIR Worker invokes this bounded, credential-free Core boundary. */
const fs=require('node:fs'),path=require('node:path'),{runRender}=require('./air_motion_headless.cjs'),web=path.resolve(__dirname,'../auth-web'),load=require('../auth-web/tests/load-ts-module.cjs'),core=load(path.join(web,'lib/airMotionPlan.ts')),contract=load(path.join(web,'lib/airMotionWorker.ts'))
function encoderRecoverable(error){const s=error.renderStats;if(!s)return false;const stderr=String(s.stderr||''),failure=String(s.encoderFailure||'');if(/permission denied|no space left|invalid data|error opening input|no such file/i.test(stderr))return false;const pipeOrEncoder=/FFmpeg|write EOF|EPIPE|stream.*destroyed/i.test(failure);return pipeOrEncoder&&(/nvenc|cuda|no.*devices|encoder|out of memory|device.*(failed|lost)|driver/i.test(stderr)||Number(s.ffmpegProgress?.frame)>0||Number(s.acceptedFrames)>0)}
const compiledInputAllowed=(manifestQualification,jobQualification,serverAdmitted)=>manifestQualification==='technical_fixture'&&jobQualification==='technical_fixture'||manifestQualification==='reviewed_sources'&&jobQualification==='reviewed_sources'&&serverAdmitted===true
async function main(input){
 const validationStarted=performance.now()
 let phase='plan_validation';const controller=new AbortController(),timer=setInterval(()=>{if(input.cancelFile&&fs.existsSync(input.cancelFile))controller.abort(Error('AIR_MOTION_CANCELLED'))},100),progress=v=>process.stdout.write(JSON.stringify({event:'progress',...v})+'\n')
 try{
  const manifest=JSON.parse(fs.readFileSync(input.manifest,'utf8'));let plan=manifest.plan
  progress({phase:'plan_validation'})
  if(!plan){const result=await contract.connectPreparedMotion(manifest.compile,manifest.preparationRecords||[]);if(result.state!=='prepared')throw Object.assign(Error('AIR_MOTION_PREPARATION_REQUIRED'),{details:result});plan=result.plan}
  await contract.assertWorkerMotionPlan(plan,input.projectId)
  if(plan.planHash!==input.planHash)throw Error('Plan SHA mismatch')
  if(manifest.plan&&!compiledInputAllowed(manifest.qualification,input.qualification,input.serverAdmitted))throw Error('Unverified compiled artwork; use server admission or the frozen preparation adapter')
  if(plan.requiredFeatures.includes('technical-fixture-only')&&input.qualification!=='technical_fixture')throw Error('Technical fixture cannot become reviewed artwork')
  phase='asset_preparation'
  if(manifest.audio?.sha256!==plan.audio.sha256||manifest.pcm?.sha256!==plan.audio.pcm.sha256)throw Error('PCM/original recording identity differs from canonical Plan')
  const base=path.dirname(input.manifest),within=p=>{const file=path.resolve(base,p);if(!file.startsWith(base+path.sep)||!fs.statSync(file).isFile())throw Error('Asset path escaped job');return file},assets={}
  if(!Array.isArray(manifest.assets)||new Set(manifest.assets.map(a=>a.id)).size!==manifest.assets.length)throw Error('Invalid asset manifest')
  for(const a of plan.assets){const ref=manifest.assets.find(v=>v.id===a.id);if(!ref||ref.sha256!==a.sha256)throw Error('Missing/source SHA asset binding');assets[a.id]=within(ref.file)}
  const audioPath=within(manifest.audio.file),pcmPath=within(manifest.pcm.file),attempts=[]
  fs.writeFileSync(input.compiledPlan,JSON.stringify(plan,null,2))
  const planValidationMs=performance.now()-validationStarted
  if(input.validateOnly)return {planHash:plan.planHash,validated:true,planValidationMs}
  phase='render';progress({phase:'frame_composition_encoding'})
  for(const encoder of ['h264_nvenc','libx264']){
   try{const stats=await runRender({plan,assets,audioPath,pcmPath,output:input.output,encoder,overlap:2,signal:controller.signal,onProgress:progress,...(encoder==='h264_nvenc'&&process.env.NODE_ENV==='test'&&input.testNvencDevice!==undefined?{nvencDevice:input.testNvencDevice}:{})});attempts.push({encoder,success:true});return {planHash:plan.planHash,encoder,attempts,stats,planValidationMs}}
   catch(e){attempts.push({encoder,success:false,reason:String(e),encoderFailure:e.renderStats?.encoderFailure,stderr:e.renderStats?.stderr});if(controller.signal.aborted)throw Error('AIR_MOTION_CANCELLED');if(encoder!=='h264_nvenc'||!encoderRecoverable(e))throw Object.assign(e,{attempts});progress({phase:'cpu_fallback',reason:attempts.at(-1).encoderFailure})}
  }
 }catch(e){e.errorCode=controller.signal.aborted?'AIR_MOTION_CANCELLED':e.details?.state==='preparation_required'?'AIR_MOTION_PREPARATION_REQUIRED':!e.renderStats?(phase==='plan_validation'?'AIR_MOTION_PLAN_INVALID':'AIR_MOTION_ASSET_INVALID'):/Chrome/i.test(String(e))?'AIR_MOTION_CHROMIUM_FAILED':'AIR_MOTION_ENCODER_FAILED';throw e}finally{clearInterval(timer)}
}
if(require.main===module)main(JSON.parse(fs.readFileSync(process.argv[2],'utf8'))).then(result=>{fs.writeFileSync(process.argv[3],JSON.stringify(result,null,2));process.stdout.write(JSON.stringify({event:'rendered',encoder:result.encoder})+'\n')}).catch(e=>{fs.writeFileSync(process.argv[3],JSON.stringify({error:String(e),error_code:e.errorCode,details:e.details,attempts:e.attempts,renderStats:e.renderStats},null,2));process.exitCode=1})
module.exports={main,encoderRecoverable,compiledInputAllowed}
