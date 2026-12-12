import {createHash} from 'node:crypto'
import {requireMotionPilotOwner,requireMotionPilotQueue,motionPilotWorkerAllowed,assertMotionPilotFrames} from './airMotionPilot'
import {canonical} from './airMotionPlan'
import {AIR_MOTION_JOB, admitMotionJob, assertMotionJobInput, assertMotionOutput, connectPreparedMotion, supportsCentralMotion} from './airMotionWorker'
import {createStoredZip} from './stdStoredZip'
import {assetStorageRef} from './stdAssetStorage'
import {SceneMotionError, type SceneMotionLocal} from './stdAirMotionScene'
import {assertMotionStagingArchive,assertMotionStagingEnvironment} from './airMotionStaging'
import {motionStorageBucket,MOTION_STORAGE_BUCKETS} from './airMotionStorage'
import {verifyNarrationExcerptPcm} from './stdAirMotionNarrationExcerpt'

const sha=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex')
const bucket=motionStorageBucket(), MAX_FILE=150*1024**2, MAX_BUNDLE=256*1024**2
const id=(key:string)=>{const h=sha(key);return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`}
export async function requirePrivateMotionStorage(db:any){const q=await db.storage.getBucket(bucket);if(q.error||q.data?.public!==false)throw new SceneMotionError('Motion 저장소의 비공개 설정을 확인해 주세요.',503)}
export const motionResultPath=(project:string,job:string,lease:string)=>`std-projects/${project}/air-motion/results/${job}/${lease}.mp4`
function scoped(project:string,path:any){return typeof path==='string'&&!/[\\\x00-\x1f]/.test(path)&&!path.split('/').some(v=>v==='..'||v==='.'||!v)&&[`std-projects/${project}/`,`std/${project}/`].some(v=>path.startsWith(v))}

/** Keep the established GCS final-assembly/AE media contract. A new immutable
 * content-addressed archive is verified before it becomes a scene asset. */
export async function archiveCentralMotionOutput(project:string,job:string,digest:string,data:Buffer){
 if(!/^[a-zA-Z0-9_-]+$/.test(project)||!/^[a-zA-Z0-9_-]+$/.test(job)||sha(data)!==digest)throw new SceneMotionError('중앙 출력 archive identity가 다릅니다.')
 const store=await import('./gcsStorage');if(!await store.isGcsConfiguredAsync())throw new SceneMotionError('기존 최종 제작용 GCS archive 설정이 필요합니다.',503)
 const path=`std-projects/${project}/air-motion/verified/${job}/${digest}.mp4`,bucket=store.gcsBucketName();assertMotionStagingArchive(bucket);let existing:Buffer|undefined
 try{existing=await store.downloadGcsObject({bucket,objectPath:path})}catch(error:any){if(String(error?.code)!=='404')throw new SceneMotionError('영상 archive 상태를 확인하지 못했습니다.',503)}
 if(!existing){await store.uploadGcsBuffer({bucket,objectPath:path,data,contentType:'video/mp4'});existing=await store.downloadGcsObject({bucket,objectPath:path})}
 if(sha(existing)!==digest)throw new SceneMotionError('최종 제작용 영상 archive SHA가 다릅니다.')
 return {storage_provider:'gcs' as const,gcs_bucket:bucket,gcs_path:path}
}

/** Existing mono 48kHz WAVs need no platform binary on the web server.
 * Other recordings require an existing source-bound PCM preparation. The Worker
 * independently decodes the original and checks this exact PCM SHA again. */
export function recordingWavePcm(data:Buffer):Buffer|null {
 if(data.length<12||data.toString('ascii',0,4)!=='RIFF'||data.toString('ascii',8,12)!=='WAVE')return null
 let fmt:Buffer|undefined,body:Buffer|undefined
 for(let p=12;p+8<=data.length;){const size=data.readUInt32LE(p+4),end=p+8+size;if(end>data.length)throw new SceneMotionError('저장 WAV가 손상되었습니다.');const name=data.toString('ascii',p,p+4);if(name==='fmt ')fmt=data.subarray(p+8,end);if(name==='data'){if(body)throw new SceneMotionError('WAV data가 중복됩니다.');body=data.subarray(p+8,end)}p=end+(size%2)}
 if(!fmt||fmt.length<16||!body||!body.length)return null
 let code=fmt.readUInt16LE(0);if(code===0xfffe&&fmt.length>=40)code=fmt.readUInt16LE(24)
 const bits=fmt.readUInt16LE(14),stride=bits/8
 if(fmt.readUInt16LE(2)!==1||fmt.readUInt32LE(4)!==48000||![16,24,32].includes(bits)||body.length%stride)return null
 if(code===3&&bits===32){for(let p=0;p<body.length;p+=4)if(!Number.isFinite(body.readFloatLE(p)))throw new SceneMotionError('유효하지 않은 PCM입니다.');return Buffer.from(body)}
 if(code!==1)return null
 const pcm=Buffer.alloc(body.length/stride*4)
 for(let p=0,i=0;p<body.length;p+=stride,i+=4)pcm.writeFloatLE(bits===16?body.readInt16LE(p)/32768:bits===24?body.readIntLE(p,3)/8388608:body.readInt32LE(p)/2147483648,i)
 return pcm
}

/** No queue, credentials or runtime of its own: adapt the existing render queue
 * and private asset storage to the existing scene service and AIR Worker. */
export function createSceneMotionCentral(db:any,cleanupOnly=false,sceneToolRequest?:{id:string;attempt:number;attempt_id:string;operation_id?:string}):SceneMotionLocal {
 assertMotionStagingEnvironment()
 const prepared=new Map<string,{plan:any;compile:any;project:any}>(), buffers=new Map<string,Buffer>()
 async function download(path:string,max=MAX_FILE){const q=await db.storage.from(bucket).download(path);if(q.error||!q.data)throw new SceneMotionError('준비 자산을 읽지 못했습니다.',409,[{asset:path,prepare:'기존 준비 파일을 프로젝트 전용 비공개 저장소에 연결해 주세요.'}]);if(q.data.size>max)throw new SceneMotionError('준비 자산이 너무 큽니다.');return Buffer.from(await q.data.arrayBuffer())}
 async function checked(project:string,ref:any){
  const primary=assetStorageRef(ref),gcsPath=ref?.gcs_path||(ref?.storage_provider==='gcs'?ref.storage_path:null),gcsBucket=ref?.gcs_bucket||(ref?.storage_provider==='gcs'?ref.storage_bucket:null)
  const hasPrimary=(MOTION_STORAGE_BUCKETS as readonly string[]).includes(primary.bucket)&&scoped(project,primary.path),hasGcs=scoped(project,gcsPath)
  if((!hasPrimary&&!hasGcs)||!/^[a-f0-9]{64}$/.test(ref?.sha256))throw new SceneMotionError('프로젝트에 연결된 준비 자산의 저장 경로와 SHA가 필요합니다.',409,[{asset:ref?.id||'prepared_asset',prepare:'원본을 보존하고 같은 SHA의 기존 파일을 프로젝트 전용 content-assets 또는 기존 GCS 경로에 연결해 주세요.'}])
  const key=JSON.stringify([primary.bucket,primary.path,gcsBucket,gcsPath,ref.sha256]);let b=buffers.get(key)
  if(!b){
   if(hasPrimary){const q=await db.storage.from(primary.bucket).download(primary.path);if(q.data){if(q.data.size>MAX_FILE)throw new SceneMotionError('준비 자산이 너무 큽니다.');b=Buffer.from(await q.data.arrayBuffer())}else if(!hasGcs)throw new SceneMotionError('프로젝트 준비 자산을 읽지 못했습니다.',409,[{asset:ref.id,prepare:'기존 준비 파일을 원본 SHA와 같은 프로젝트 저장 경로에 연결해 주세요.'}])}
   if(!b&&hasGcs){const store=await import('./gcsStorage');assertMotionStagingArchive(store.gcsBucketName());if(gcsBucket!==store.gcsBucketName())throw new SceneMotionError('준비 GCS bucket이 다릅니다.');b=await store.downloadGcsObject({bucket:gcsBucket,objectPath:gcsPath})}
   if(!b||b.length>MAX_FILE)throw new SceneMotionError('준비 자산이 없거나 너무 큽니다.');if(sha(b)!==ref.sha256)throw new SceneMotionError('준비 자산 SHA가 다릅니다.');buffers.set(key,b);if([...buffers.values()].reduce((n,v)=>n+v.length,0)>MAX_BUNDLE)throw new SceneMotionError('씬 입력이 허용 크기를 초과했습니다.')
  }
  return b
 }
 function refs(project:string,records:any[]){const map=new Map<string,any>();for(const a of records){if(a.project_id!==project)throw new SceneMotionError('다른 프로젝트 자산입니다.');for(const v of [{...a.metadata,id:a.id},...Object.entries(a.metadata?.air_motion_files||{}).map(([id,v]:[string,any])=>({...v,id}))]){if(!v.storage_path&&!v.supabase_path&&!v.gcs_path)continue;const before=map.get(v.id);if(before&&canonical(before)!==canonical(v))throw new SceneMotionError('준비 파일 identity가 중복됩니다.');map.set(v.id,v)}}return map}
 async function files(project:any,records:any[],audio:any,sources:string[]=[]){
  await requireMotionPilotOwner(db,project.id,project.employee_email)
  const map=refs(project.id,records),voice=map.get(audio.id),bytes=await checked(project.id,voice);let pcm=recordingWavePcm(bytes)
  if(!pcm){const p=audio.metadata?.air_motion_pcm;if(p?.original_sha256!==audio.metadata.sha256||p?.sampleRate!==48000)throw new SceneMotionError('저장 음성의 기존 48kHz mono PCM 준비 결과가 필요합니다.',409,[{asset:audio.id,prepare:'기존 음성을 Worker에서 PCM으로 준비하고 원음 SHA·PCM SHA·샘플 수와 프로젝트 저장 경로를 연결해 주세요. 신규 TTS를 호출하지 않습니다.'}]);pcm=await checked(project.id,p);if(pcm.length!==p.sampleCount*4)throw new SceneMotionError('PCM 샘플 수가 다릅니다.')}
  if(!pcm.length||pcm.length%4||pcm.length>128*1024**2)throw new SceneMotionError('PCM 길이를 확인해 주세요.')
  buffers.set('pcm:'+audio.id,pcm)
  const dimensions:Record<string,any>={}
  for(const sourceId of sources){const a=records.find(v=>v.id===sourceId),b=await checked(project.id,map.get(sourceId));if(a?.asset_type==='psd'||/\.psd$/i.test(a?.file_name||'')){const {readPsd}=await import('ag-psd');const p=readPsd(b,{skipLayerImageData:true,skipCompositeImageData:true,skipThumbnail:true});dimensions[sourceId]={width:p.width,height:p.height}}
   else{const sharp=(await import('sharp')).default;const p=await sharp(b,{limitInputPixels:64*1024**2}).metadata();if(!p.width||!p.height)throw new SceneMotionError('원화 크기를 확인해 주세요.');dimensions[sourceId]={width:p.width,height:p.height}}}
  return {dimensions,pcm:{sampleRate:48000,sampleCount:pcm.length/4,sha256:sha(pcm)}}
 }
 async function row(jobId:string){const q=await db.from('remote_render_queue').select('*').eq('id',jobId).maybeSingle();if(q.error||!q.data)throw new SceneMotionError('중앙 Worker 작업을 읽지 못했습니다.',503);if(q.data.job_type!==AIR_MOTION_JOB)throw new SceneMotionError('다른 종류의 Worker 작업입니다.');await requireMotionPilotQueue(db,q.data,undefined,cleanupOnly);return q.data}
 async function bundle(plan:any,compile:any,records:any[],retryOf?:string){
  const map=refs(plan.projectId,records),entries:{path:string;data:Buffer}[]=[],assets=[];const seen=new Set<string>()
  for(const a of plan.assets){const ref=map.get(a.id);if(ref?.sha256!==a.sha256)throw new SceneMotionError('준비 파일과 Plan SHA가 다릅니다.');const path=`assets/${a.sha256}.${a.kind==='psd'?'psd':'png'}`;if(!seen.has(path)){entries.push({path,data:await checked(plan.projectId,ref)});seen.add(path)}assets.push({id:a.id,sha256:a.sha256,file:path})}
  const voice=map.get(plan.audio.assetId),pcm=buffers.get('pcm:'+plan.audio.assetId)
  if(!pcm||sha(pcm)!==plan.audio.pcm.sha256||voice?.sha256!==plan.audio.sha256)throw new SceneMotionError('서버 준비 음성과 Plan이 다릅니다.')
  entries.push({path:'audio/recording',data:await checked(plan.projectId,voice)})
  // No PCM file is shipped: the existing Worker independently decodes the original.
  const sourceIds=new Set([...plan.assets.map((a:any)=>a.id),plan.audio.assetId]);let removedLease=false
  const inputRecords=records.filter(a=>!['air_motion_scene_job','air_motion_scene_video'].includes(a.metadata?.kind)).map(a=>{
   // Existing preparation Workers retain their coordination lease after completion.
   // Keep the database record intact; never ship that lease to a render Worker.
   if(sourceIds.has(a.id)||!Object.prototype.hasOwnProperty.call(a.metadata||{},'worker_token'))return a
   const {worker_token,...metadata}=a.metadata;removedLease=true;return {...a,metadata}
  })
  const stableCompile={...compile,validation:{...compile.validation,scenes:compile.validation.scenes.map(({updated_at,...s}:any)=>s),assets:inputRecords}}
  if(removedLease&&!compile.serverCompiledToonPlan){const rebuilt=await connectPreparedMotion(stableCompile,inputRecords);if(rebuilt.state!=='prepared'||rebuilt.plan.planHash!==plan.planHash)throw new SceneMotionError('준비 lease를 제외한 source-bound handoff를 다시 확인해 주세요.')}
  // This plan is created exclusively by the server's reviewed-toon adapter.
  // Existing Workers already validate server-admitted reviewed compiled plans.
  // Public routes still accept only scene/action, never a client-supplied plan.
  if(compile.serverCompiledToonPlan&&canonical(compile.serverCompiledToonPlan)!==canonical(plan))throw new SceneMotionError('서버가 준비한 영상툰 Plan과 전달 Plan이 다릅니다.')
  const manifest={...(retryOf?{retry_of:retryOf}:{}),contract:'air_motion_bundle/v1',qualification:'reviewed_sources',...(compile.serverCompiledToonPlan?{plan}:{compile:stableCompile,preparationRecords:inputRecords}),assets,audio:{file:'audio/recording',sha256:voice.sha256},pcm:{file:'audio/decoded.f32le',sha256:sha(pcm)}}
  const noSecrets=(v:any):void=>{if(typeof v==='string'&&/^https?:/i.test(v)){const u=new URL(v);if(u.username||u.password||[...u.searchParams.keys()].some(k=>/token|signature|credential|api.key/i.test(k)))throw new SceneMotionError('서명 URL·인증 정보가 포함된 입력은 전달하지 않습니다.')}if(v&&typeof v==='object'){if(Object.keys(v).some(k=>/(^|_)(token|secret|password|authorization|api_key|service_role)($|_)/i.test(k)))throw new SceneMotionError('인증 정보가 포함된 입력은 전달하지 않습니다.');Object.values(v).forEach(noSecrets)}};noSecrets(manifest)
  const text=Buffer.from(JSON.stringify(manifest));if(text.length>8*1024**2)throw new SceneMotionError('준비 manifest가 너무 큽니다.');entries.push({path:'motion-input.json',data:text})
  const zip=createStoredZip(entries,new Date(1980,0,1));if(zip.length>MAX_BUNDLE)throw new SceneMotionError('입력 bundle이 너무 큽니다.');const digest=sha(zip),path=`std-projects/${plan.projectId}/air-motion/inputs/${plan.planHash}/${digest}.zip`
  const stored=await db.storage.from(bucket).upload(path,zip,{contentType:'application/zip',upsert:false})
  if(stored.error){const existing=await download(path,MAX_BUNDLE);if(sha(existing)!==digest)throw new SceneMotionError('기존 입력 bundle SHA가 다릅니다.')}
  prepared.set(plan.planHash,{plan,compile,project:compile.validation.project})
  return {contract:'air_motion_job/v1',renderer:'air_worker_canvas_ffmpeg',project_id:plan.projectId,plan_sha256:plan.planHash,bundle_sha256:digest,bundle:{storage_bucket:bucket,storage_path:path},qualification:'reviewed_sources'}
 }
 async function submit(input:any){
  const p=prepared.get(input.plan_sha256);if(!p)throw new SceneMotionError('현재 서버가 검증한 Plan이 필요합니다.');await admitMotionJob(input,p.plan,p.project.id)
  const pilot=await requireMotionPilotOwner(db,p.project.id,p.project.employee_email)
  assertMotionPilotFrames(p.plan.ledger.frameCount)
  const n=p.compile.frozen.ordered[0].number,jobId=id(canonical([input.project_id,n,input.plan_sha256,input.bundle_sha256]))
  const prior=await db.from('remote_render_queue').select('*').eq('id',jobId).maybeSingle();if(prior.error)throw new SceneMotionError('기존 작업 확인 실패',503)
  if(prior.data){await requireMotionPilotQueue(db,prior.data);if(canonical(prior.data.metadata?.air_motion)!==canonical(input)||prior.data.email!==p.project.employee_email)throw new SceneMotionError('기존 작업 identity가 다릅니다.');return jobId}
  const scene=await db.from('std_project_scenes').select('*').eq('project_id',input.project_id).eq('scene_number',n).single();if(scene.error)throw new SceneMotionError('씬을 읽지 못했습니다.',503)
  const dispatch=scene.data.metadata?.air_motion_dispatch
  if(dispatch&&dispatch.queue_id!==jobId){const previous=await db.from('remote_render_queue').select('status').eq('id',dispatch.queue_id).maybeSingle();if(previous.error||!previous.data||['pending','rendering'].includes(previous.data.status))throw new SceneMotionError('같은 씬의 기존 제작 작업을 먼저 확인하거나 취소해 주세요.')}
  const expectedScene=p.compile.validation.scenes.find((s:any)=>s.id===scene.data.id)
  if(!expectedScene||expectedScene.updated_at!==scene.data.updated_at)throw new SceneMotionError('씬 설정이 변경되었습니다. 다시 확인해 주세요.')
  const updated_at=new Date(Math.max(Date.now(),Date.parse(scene.data.updated_at)+1)).toISOString()
  const reserved=await db.from('std_project_scenes').update({metadata:{...scene.data.metadata,air_motion_dispatch:{queue_id:jobId,plan_sha256:input.plan_sha256}},updated_at}).eq('id',scene.data.id).eq('project_id',input.project_id).eq('updated_at',scene.data.updated_at).select('id').maybeSingle()
  if(reserved.error||!reserved.data)throw new SceneMotionError('다른 제작 요청 또는 씬 변경이 먼저 저장되었습니다.')
  const metadata={air_motion_pilot:pilot,std_web_project_id:p.project.id,scene_number:n,air_motion:input,...(sceneToolRequest?{scene_tool_request:sceneToolRequest}:{}),air_motion_expected:{source_assets:p.plan.assets.map((a:any)=>({id:a.id,sha256:a.sha256})),cuts:p.plan.cuts.map((c:any)=>({scene_id:c.sceneId,cut_id:c.cutId,start:c.start,end:c.end})),pcm_sha256:p.plan.audio.pcm.sha256,frame_count:p.plan.ledger.frameCount}}
  const q=await db.from('remote_render_queue').insert({id:jobId,project_id:1900000000,project_name:p.project.title||'STD scene',email:p.project.employee_email,job_type:AIR_MOTION_JOB,worker_group:'air-worker',status:'pending',priority:-100,progress:0,asset_file_id:jobId,asset_file_name:'motion-input.zip',render_mode:'air_worker_canvas_ffmpeg',metadata})
  if(q.error){const again=await db.from('remote_render_queue').select('*').eq('id',jobId).maybeSingle();if(again.error||canonical(again.data?.metadata?.air_motion)!==canonical(input)||again.data?.email!==p.project.employee_email)throw new SceneMotionError('중앙 작업 접수 결과를 확인하지 못했습니다. 같은 요청으로 복구해 주세요.',503)}
  return jobId
 }
 return {mode:'central',sceneToolRequest,files,bundle,submit,verifyExcerpt:async(project,records,parent,child,start,end)=>{
  await requireMotionPilotOwner(db,project.id,project.employee_email)
  const map=refs(project.id,records),full=recordingWavePcm(await checked(project.id,map.get(parent.id))),part=recordingWavePcm(await checked(project.id,map.get(child.id)))
  if(!full||!part)throw new SceneMotionError('전체 녹음과 씬 발췌의 검증된 48kHz mono WAV가 필요합니다.')
  verifyNarrationExcerptPcm(full,part,start,end)
 },capability:async()=>{
  await requirePrivateMotionStorage(db)
  const store=await import('./gcsStorage');if(!await store.isGcsConfiguredAsync())throw new SceneMotionError('기존 최종 제작용 GCS archive 설정이 필요합니다.',503);assertMotionStagingArchive(store.gcsBucketName())
  const q=await db.from('worker_tokens').select('worker_id,worker_group,capabilities,allowed_job_types,revoked_at,expires_at').eq('worker_group','air-worker');if(q.error)throw new SceneMotionError('Worker 권한 capability를 읽지 못했습니다.',503)
  let active;for(const w of q.data||[])if(w.worker_group==='air-worker'&&!w.revoked_at&&(!w.expires_at||Date.parse(w.expires_at)>Date.now())&&w.allowed_job_types?.includes(AIR_MOTION_JOB)&&supportsCentralMotion(w.capabilities)&&await motionPilotWorkerAllowed(db,w.worker_id)){active=w;break}
  if(!active)throw new SceneMotionError('중앙 Native 전달 capability가 승인된 Worker를 준비해 주세요.');return {air_motion:active.capabilities.air_motion}
 },job:async jobId=>{const r=await row(jobId),status=r.status==='completed'?(r.metadata.air_motion_output?'COMPLETED':'UPLOADING'):({pending:'QUEUED',rendering:r.worker_status||'RENDERING',failed:'FAILED',canceled:'CANCELED'} as any)[r.status];if(!status)throw new SceneMotionError('지원하지 않는 중앙 작업 상태입니다.');return {job_id:r.id,status,progress:r.progress,error_message:r.error_message,progress_message:r.message,payload:{...r.metadata.air_motion,native_result:r.metadata.air_motion_output},output_path:r.result_reference}},
 cancel:async jobId=>{const r=await row(jobId);if(['pending','rendering'].includes(r.status)){const q=await db.from('remote_render_queue').update({status:'canceled',worker_status:'CANCELED',message:'Canceled by project owner'}).eq('id',r.id).eq('status',r.status).select('id');if(q.error)throw new SceneMotionError('작업 취소 결과를 확인하지 못했습니다.',503)}},
 verify:async(job,input)=>{await requireMotionPilotQueue(db,await row(job.job_id));assertMotionOutput(job.payload.native_result,input);const r=await row(job.job_id),receipt=job.payload.native_result;if(receipt.job_identity!==r.id||r.result_reference!==motionResultPath(input.project_id,r.id,r.lease_id))throw new SceneMotionError('중앙 출력 작업·lease 경로가 다릅니다.');const data=await download(r.result_reference,500*1024**2),digest=sha(data);if(digest!==receipt.mp4_sha256)throw new SceneMotionError('실제 MP4 SHA가 다릅니다.');return {sha256:digest,path:r.result_reference,storage:await archiveCentralMotionOutput(input.project_id,r.id,digest,data)}},
 playback:async path=>{const q=await db.storage.from(bucket).createSignedUrl(path,60);if(q.error||!q.data?.signedUrl)throw new SceneMotionError('영상 재생 서명을 만들지 못했습니다.',503);return q.data.signedUrl},read:async path=>download(path,500*1024**2)}
}

/** Called only after Worker token + exact live lease validation in the route. */
export async function centralMotionTransfer(db:any,row:any,action:string){
 await requireMotionPilotQueue(db,row,row.worker_id)
 await requirePrivateMotionStorage(db)
 const input=assertMotionJobInput(row.metadata?.air_motion);if(!input.bundle.storage_path||input.bundle.storage_bucket!==bucket||row.metadata.std_web_project_id!==input.project_id)throw new SceneMotionError('중앙 저장소 작업이 아닙니다.')
 if(action==='download'){const q=await db.storage.from(bucket).createSignedUrl(input.bundle.storage_path,60);if(q.error)throw new SceneMotionError('입력 서명을 만들지 못했습니다.',503);return {signed_url:q.data.signedUrl,sha256:input.bundle_sha256}}
 if(action==='upload'){const path=motionResultPath(input.project_id,row.id,row.lease_id),q=await db.storage.from(bucket).createSignedUploadUrl(path,{upsert:false});if(q.error)throw new SceneMotionError('출력 서명을 만들지 못했습니다.',503);return {signed_url:q.data.signedUrl,output_ref:path}}
 if(action==='output'){const path=motionResultPath(input.project_id,row.id,row.lease_id),q=await db.storage.from(bucket).createSignedUrl(path,60);if(q.error)throw new SceneMotionError('출력 확인 서명을 만들지 못했습니다.',503);return {signed_url:q.data.signedUrl}}
 throw new SceneMotionError('지원하지 않는 전송입니다.',400)
}

export async function verifyCentralMotionOutcome(db:any,row:any,receipt:any,output:string){
 await requireMotionPilotQueue(db,row,row.worker_id)
 const input=assertMotionJobInput(row.metadata?.air_motion);if(input.bundle.storage_bucket!==bucket)throw new SceneMotionError('Motion 저장소 설정과 작업이 다릅니다.');assertMotionOutput(receipt,input)
 const expected=row.metadata.air_motion_expected
 if(receipt.job_identity!==row.id||canonical(receipt.source_assets)!==canonical(expected?.source_assets)||canonical(receipt.cuts)!==canonical(expected?.cuts)||receipt.pcm_sha256!==expected?.pcm_sha256||receipt.frame_count!==expected?.frame_count||output!==motionResultPath(input.project_id,row.id,row.lease_id))throw new SceneMotionError('출력 receipt와 서버 승인 Plan이 다릅니다.')
 await requirePrivateMotionStorage(db)
 const q=await db.storage.from(bucket).download(output);if(q.error||!q.data)throw new SceneMotionError('실제 MP4 저장 상태를 다시 확인해 주세요.',503);if(q.data.size>500*1024**2)throw new SceneMotionError('실제 MP4가 너무 큽니다.')
 const data=Buffer.from(await q.data.arrayBuffer());if(data.length<12||data.toString('ascii',4,8)!=='ftyp'||sha(data)!==receipt.mp4_sha256)throw new SceneMotionError('실제 MP4 무결성 검증 실패')
}
