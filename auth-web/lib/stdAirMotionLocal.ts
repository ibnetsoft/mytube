import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
// Static dependency: Next/Webpack must trace the existing runtime verifier.
const {loadRuntime}=require('../../scripts/air_motion_runtime.cjs')
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { isolatedAirMotion, assertMotionOutput } from './airMotionWorker'
import { SceneMotionError, type SceneMotionLocal } from './stdAirMotionScene'
const exec=promisify(execFile),hash=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex')
const within=(root:string,file:string)=>{const rel=path.relative(root,file);return rel!==''&&!rel.startsWith('..')&&!path.isAbsolute(rel)}
const cleanEnv=()=>Object.fromEntries(Object.entries(process.env).filter(([k])=>!/(TOKEN|SECRET|PASSWORD|API_KEY|SUPABASE|DATABASE_URL|GOOGLE_APPLICATION_CREDENTIALS)/i.test(k)))
async function run(file:string,args:string[],extra:Record<string,string>={}){return exec(file,args,{windowsHide:true,maxBuffer:8*1024*1024,timeout:120000,encoding:'utf8',env:{...cleanEnv(),NODE_ENV:process.env.NODE_ENV,...extra}})}
function powershell(){return path.join(process.env.SystemRoot||'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe')}
/** A cache-build mutex, not a job queue. Only a dead owner's lock is recovered. */
export async function withSceneMotionBundleLock(directory:string,key:string,action:()=>Promise<any>){
 if(!/^[a-f0-9]{64}(?:\.[a-f0-9]{64})?\.zip$/.test(key))throw new SceneMotionError('잘못된 bundle identity입니다.')
 const lock=path.join(directory,key+'.lock'),owner=path.join(lock,'owner.json'),token=randomUUID()
 try{await fs.mkdir(lock)}catch(error:any){
  if(error.code!=='EEXIST')throw error
  if(await fs.realpath(lock)!==lock)throw new SceneMotionError('준비 잠금 경로가 바뀌었습니다.')
  let previous:any;try{previous=JSON.parse(await fs.readFile(owner,'utf8'))}catch{if(Date.now()-(await fs.stat(lock)).mtimeMs<300000)throw new SceneMotionError('동일한 준비 작업이 진행 중입니다.');await fs.rmdir(lock);await fs.mkdir(lock)}
  if(previous){
   if(!Number.isSafeInteger(previous.pid)||previous.pid<=0)throw new SceneMotionError('준비 잠금 소유자를 확인해 주세요.')
   let alive=true;try{process.kill(previous.pid,0)}catch(e:any){if(e.code==='ESRCH')alive=false;else throw new SceneMotionError('준비 잠금 소유자를 확인하지 못했습니다.')}
   if(alive)throw new SceneMotionError('동일한 준비 작업이 진행 중입니다.')
   await fs.unlink(owner);await fs.rmdir(lock);await fs.mkdir(lock)
  }
 }
 await fs.writeFile(owner,JSON.stringify({pid:process.pid,token}),{flag:'wx'})
 try{return await action()}finally{const current=JSON.parse(await fs.readFile(owner,'utf8'));if(current.token!==token)throw new SceneMotionError('준비 잠금 소유자가 바뀌었습니다.');await fs.unlink(owner);await fs.rmdir(lock)}
}
export async function isolatedSceneConfig(url:string){
 if(!isolatedAirMotion(url))throw new SceneMotionError('native_renderer_not_enabled')
 let backend:URL;try{backend=new URL(process.env.NEXT_PUBLIC_SUPABASE_URL||'')}catch{throw new SceneMotionError('격리 DB 주소를 확인해 주세요.')}
 if(!['localhost','127.0.0.1','[::1]'].includes(backend.hostname)||process.env.AIR_MOTION_ISOLATED_BACKEND!=='local')throw new SceneMotionError('운영 DB에서는 native 시험을 실행할 수 없습니다.')
 const configured=process.env.AIR_MOTION_ISOLATED_HOME;if(!configured||!path.isAbsolute(configured))throw new SceneMotionError('격리 AIR Worker 설치 경로가 필요합니다.')
 const root=await fs.realpath(configured),marker=JSON.parse(await fs.readFile(path.join(root,'isolated-package.json'),'utf8'))
 if(marker.contract!=='air_worker_isolated_package/v1'||marker.distribution_allowed!==false||marker.version!=='0.0.8.7'||marker.auto_update!==false||!Array.isArray(marker.test_roles)||marker.test_roles.some((v:string)=>!['render_worker','local_api'].includes(v))||!['render_worker','local_api'].every(v=>marker.test_roles.includes(v))||![marker.local_api_port,marker.dashboard_port].every(p=>Number.isInteger(p)&&p>=40000&&p<60000)||marker.local_api_port===marker.dashboard_port)throw new SceneMotionError('승인된 격리 0.0.8.7 Worker가 아닙니다.')
 const inventory=JSON.parse(await fs.readFile(path.join(root,'PACKAGE-SHA256.json'),'utf8')),script=path.join(root,'scripts/air_motion_runtime.cjs'),expected=inventory.files.find((v:any)=>v.path==='scripts/air_motion_runtime.cjs')
 if(!expected||hash(await fs.readFile(script))!==expected.sha256)throw new SceneMotionError('Worker runtime loader SHA가 다릅니다.')
 const runtime=loadRuntime(root)
 if(!runtime)throw new SceneMotionError('패키지 runtime이 없습니다.')
 return {root,marker,runtime}
}
export function createSceneMotionLocal(config:Awaited<ReturnType<typeof isolatedSceneConfig>>):SceneMotionLocal{
 const {root,marker,runtime}=config,home=path.join(root,'isolated-data'),inputs=path.join(home,'inputs'),base=`http://127.0.0.1:${marker.local_api_port}`
 async function call(route:string,body?:any){
  // Reuse the existing user's DPAPI-protected Local API token; never send it to the browser.
  const tokenFile=path.join(home,'state/local_api_token.dpapi'),ps="Add-Type -AssemblyName System.Security; [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($env:AIR_MOTION_TOKEN_FILE),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser))"
  const token=(await run(powershell(),['-NoProfile','-NonInteractive','-Command',ps],{AIR_MOTION_TOKEN_FILE:tokenFile})).stdout.trim()
  if(!token)throw new SceneMotionError('로컬 Worker 인증을 확인해 주세요.')
  const res=await fetch(base+route,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)})
  if(!res.ok)throw new SceneMotionError('로컬 Worker 요청을 처리하지 못했습니다. 상태를 다시 확인해 주세요.',res.status===401?503:409)
  return res.json()
 }
 async function projectFile(id:string,relative:string){
  if(typeof relative!=='string'||path.isAbsolute(relative)||relative.includes('..')||relative.includes(':')||relative.includes('\\'))throw new SceneMotionError('자산의 격리 경로가 필요합니다.')
  const expected=path.join(inputs,'std-projects',hash(id)),scope=await fs.realpath(expected),file=await fs.realpath(path.join(scope,relative));if(scope!==expected||!within(await fs.realpath(inputs),scope))throw new SceneMotionError('프로젝트 입력 폴더 경로가 바뀌었습니다.')
  if(!within(scope,file))throw new SceneMotionError('다른 프로젝트 자산 경로는 사용할 수 없습니다.')
  return file
 }
 async function fileMap(projectId:string,records:any[],needed?:Set<string>){
  const map=new Map<string,{file:string;sha256:string}>()
  for(const a of records){
   const refs=[...(a.metadata?.air_motion_local_path?[{id:a.id,file:a.metadata.air_motion_local_path,sha256:a.metadata.sha256}]:[]),...Object.entries(a.metadata?.air_motion_files||{}).map(([id,v]:[string,any])=>({...v,id}))]
   for(const v of refs){if(needed&&!needed.has(v.id))continue;if(!/^[a-f0-9]{64}$/.test(v.sha256))throw new SceneMotionError('자산 SHA가 없습니다.');let file:string;try{file=await projectFile(projectId,v.file)}catch(error){if(error instanceof SceneMotionError)throw error;throw new SceneMotionError('준비 자산 파일이 없습니다.',409,[{asset:v.id,prepare:'원화 SHA에 연결된 기존 준비 파일을 프로젝트 격리 폴더에 내보내 주세요.'}])}if((await fs.stat(file)).size>150*1024**2||hash(await fs.readFile(file))!==v.sha256)throw new SceneMotionError('준비 자산 SHA가 다릅니다.');const before=map.get(v.id);if(before&&(before.file!==file||before.sha256!==v.sha256))throw new SceneMotionError('준비 자산 연결이 중복됩니다.');map.set(v.id,{file,sha256:v.sha256})}
  }
  return map
 }
 async function files(project:any,assets:any[],audio:any,sourceIds?:string[]){
  const map=await fileMap(project.id,assets,new Set([audio.id,...(sourceIds||assets.filter(a=>(['image','psd'].includes(a.asset_type)||a.asset_type==='original'&&/\.psd$/i.test(a.file_name||''))).map(a=>a.id))])),ref=map.get(audio.id)
  if(!ref)throw new SceneMotionError('저장 음성의 격리 로컬 사본을 준비해 주세요.',409,[{asset:audio.id,prepare:'원본 SHA를 유지해 프로젝트 전용 격리 입력 폴더에 저장 음성을 준비해 주세요.'}])
  const directory=path.join(inputs,'std-projects',hash(project.id),'decoded');await fs.mkdir(directory,{recursive:true});const pcmFile=path.join(directory,ref.sha256+'.f32le')
  if(!await fs.stat(pcmFile).then(()=>true,()=>false)){
   const temp=pcmFile+'.'+randomUUID();try{await run(runtime.tools.ffmpeg,['-v','error','-i',ref.file,'-ac','1','-ar','48000','-f','f32le',temp]);await fs.rename(temp,pcmFile)}finally{await fs.rm(temp,{force:true})}
  }
  const pcm=await fs.readFile(pcmFile),pcmSeal=pcmFile+'.sha256'
  if(await fs.stat(pcmSeal).then(()=>true,()=>false)){if((await fs.readFile(pcmSeal,'utf8'))!==hash(pcm))throw new SceneMotionError('PCM 준비 cache SHA가 바뀌었습니다.')}
  else{
   const check=pcmFile+'.'+randomUUID()+'.check';try{await run(runtime.tools.ffmpeg,['-v','error','-i',ref.file,'-ac','1','-ar','48000','-f','f32le',check]);if(hash(await fs.readFile(check))!==hash(pcm))throw new SceneMotionError('원음과 PCM 준비 cache가 다릅니다.');await fs.writeFile(pcmSeal,hash(pcm))}finally{await fs.rm(check,{force:true})}
  }
  if(!pcm.length||pcm.length%4||pcm.length>128*1024**2)throw new SceneMotionError('48kHz PCM 음성 길이를 확인해 주세요.')
  const dimensions:Record<string,any>={}
  for(const a of assets.filter((a:any)=>(['image','psd'].includes(a.asset_type)||a.asset_type==='original'&&/\.psd$/i.test(a.file_name||'')))){const ref=map.get(a.id);if(!ref)continue
   if(a.asset_type==='psd'||a.asset_type==='original'){const {readPsd}=await import('ag-psd'),p=readPsd(await fs.readFile(ref.file),{skipLayerImageData:true,skipCompositeImageData:true,skipThumbnail:true});dimensions[a.id]={width:p.width,height:p.height}}
   else{const out=await run(runtime.tools.ffprobe,['-v','error','-show_entries','stream=width,height','-of','json',ref.file]);const p=JSON.parse(out.stdout).streams[0];dimensions[a.id]={width:p.width,height:p.height}}
  }
  return {dimensions,pcm:{sampleRate:48000 as const,sampleCount:pcm.length/4,sha256:hash(pcm)}}
 }
 async function bundle(plan:any,compile:any,records:any[],retryOf?:string){
  const directory=path.join(inputs,'std-projects',hash(plan.projectId),'bundles');await fs.mkdir(directory,{recursive:true});if(await fs.realpath(directory)!==directory||!within(await fs.realpath(inputs),directory))throw new SceneMotionError('bundle 입력 경로가 바뀌었습니다.');const archive=path.join(directory,plan.planHash+(retryOf?'.'+hash(retryOf):'')+'.zip'),seal=archive+'.sha256'
  return withSceneMotionBundleLock(directory,path.basename(archive),async()=>{
  if(await fs.stat(archive).then(()=>true,()=>false)){
   if(!await fs.stat(seal).then(()=>true,()=>false))await fs.rename(archive,archive+'.incomplete-'+randomUUID())
   else{const digest=hash(await fs.readFile(archive));if((await fs.readFile(seal,'utf8'))!==digest)throw new SceneMotionError('기존 입력 bundle SHA가 바뀌었습니다.');return input(digest)}
  }
  const stage=path.join(directory,randomUUID());await fs.mkdir(stage);let sealed=false
  try{
   const refs=await fileMap(plan.projectId,records,new Set([plan.audio.assetId,...plan.assets.map((a:any)=>a.id)])),entries=[];await fs.mkdir(path.join(stage,'assets'));await fs.mkdir(path.join(stage,'audio'))
   for(const a of plan.assets){const ref=refs.get(a.id);if(!ref||ref.sha256!==a.sha256)throw new SceneMotionError('선택한 원화·patch의 로컬 준비 파일이 없습니다.',409,[{asset:a.id,prepare:'기존 준비 PNG/PSD를 원화 SHA에 연결해 내보내 주세요.'}]);const name='assets/'+a.sha256+path.extname(ref.file);if(!await fs.stat(path.join(stage,name)).then(()=>true,()=>false))await fs.copyFile(ref.file,path.join(stage,name));entries.push({id:a.id,sha256:a.sha256,file:name})}
   const voice=refs.get(plan.audio.assetId);if(!voice||voice.sha256!==plan.audio.sha256)throw new SceneMotionError('저장 음성 연결이 다릅니다.')
   await fs.copyFile(voice.file,path.join(stage,'audio/recording'+path.extname(voice.file)));const pcmFile=path.join(inputs,'std-projects',hash(plan.projectId),'decoded',voice.sha256+'.f32le');if(hash(await fs.readFile(pcmFile))!==plan.audio.pcm.sha256)throw new SceneMotionError('PCM SHA가 다릅니다.');await fs.copyFile(pcmFile,path.join(stage,'audio/decoded.f32le'))
   // Worker0.0.8.7 recompiles its existing frozen adapter. No compiled-fixture or forged admission bypass.
   const manifest={...(retryOf?{retry_of:retryOf}:{}),contract:'air_motion_bundle/v1',qualification:'reviewed_sources',compile,preparationRecords:records,assets:entries,audio:{file:'audio/recording'+path.extname(voice.file),sha256:voice.sha256},pcm:{file:'audio/decoded.f32le',sha256:plan.audio.pcm.sha256}}
   const rejectSecrets=(v:any):void=>{if(v&&typeof v==='object'){if(!Array.isArray(v)&&Object.keys(v).some(k=>/(^|_)(token|secret|password|authorization|api_key|service_role)($|_)/i.test(k)))throw new SceneMotionError('인증 정보가 포함된 입력은 내보낼 수 없습니다.');Object.values(v).forEach(rejectSecrets)}};rejectSecrets(manifest)
   const text=JSON.stringify(manifest);if(Buffer.byteLength(text)>8*1024**2)throw new SceneMotionError('씬 준비 데이터가 큽니다. 씬별로 내보내 주세요.');await fs.writeFile(path.join(stage,'motion-input.json'),text)
   const ps="Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($env:AIR_MOTION_ZIP_SOURCE,$env:AIR_MOTION_ZIP_TARGET)";await run(powershell(),['-NoProfile','-NonInteractive','-Command',ps],{AIR_MOTION_ZIP_SOURCE:stage,AIR_MOTION_ZIP_TARGET:archive});const digest=hash(await fs.readFile(archive));await fs.writeFile(seal,digest,{flag:'wx'});sealed=true;return input(digest)
  }finally{if(!within(directory,stage))throw new SceneMotionError('준비 임시 경로가 다릅니다.');if(!sealed){await fs.rm(archive,{force:true});await fs.rm(seal,{force:true})}await fs.rm(stage,{recursive:true,force:true})}
  })
  function input(digest:string){return {contract:'air_motion_job/v1',renderer:'air_worker_canvas_ffmpeg',project_id:plan.projectId,plan_sha256:plan.planHash,bundle_sha256:digest,bundle:{local_path:archive},qualification:'reviewed_sources'}}
 }
 return {files,bundle,capability:async()=>{const data=await run(path.join(root,'AIRWorker.exe'),['--motion-runtime-check']);const result=JSON.parse(data.stdout.split(/\r?\n/).find(s=>s.startsWith('{'))||'{}');if(result.errors?.length||!result.capabilities)throw new SceneMotionError('Worker runtime 준비가 필요합니다.');return result.capabilities},submit:async payload=>(await call('/jobs/submit',{job_type:'render_air_motion',payload})).job_id,job:id=>call('/jobs/'+encodeURIComponent(id)),cancel:id=>call('/jobs/'+encodeURIComponent(id)+'/cancel',{}),verify:async(job,input)=>{
  assertMotionOutput(job.payload.native_result,input);if(job.payload.native_result.job_identity!==job.job_id)throw new SceneMotionError('출력 작업 identity가 다릅니다.')
  const output=await fs.realpath(job.output_path);if(!within(await fs.realpath(path.join(home,'output')),output))throw new SceneMotionError('격리 출력 밖의 영상은 연결할 수 없습니다.');if((await fs.stat(output)).size>500*1024**2)throw new SceneMotionError('출력 영상이 허용 크기를 초과했습니다.');const data=await fs.readFile(output),digest=hash(data);if(digest!==job.payload.native_result.mp4_sha256)throw new SceneMotionError('실제 MP4 SHA가 다릅니다.');return {path:output,sha256:digest}
 }}
}
