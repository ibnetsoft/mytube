const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),ts=require('typescript'),load=require('./load-ts-module.cjs'),{memoryDb}=require('./std-air-motion-test-support.cjs'),{dialogueFixture}=require('./std-air-motion-dialogue-fixture.cjs')
const sha=b=>crypto.createHash('sha256').update(b).digest('hex')
async function centralFixture(out, tokenId='bridgeToken1', secretEncoding='hex'){
 const fixture=await dialogueFixture(path.join(out,'fixture'));fixture.project.employee_email='ejsh0519@naver.com'
 process.env.DESKTOP_SESSION_SECRET='local-pilot-test-key-32-bytes-never-operational'
 const owner={id:'b1111111-1111-4111-a111-111111111111',email:fixture.project.employee_email,is_approved:true},pilot={contract:'air_motion_pilot/v1',enabled:true,accounts:[{user_id:owner.id,project_ids:[fixture.project.id]}],worker_ids:['bridge-worker']}
 const objects=new Map(),prefix=`std-projects/${fixture.project.id}/prepared/`
 for(const asset of fixture.assets){
  const metadata=asset.metadata,root=path.join(out,'fixture/isolated-data/inputs/std-projects',sha(fixture.project.id))
  if(metadata.air_motion_local_path){const file=path.join(root,metadata.air_motion_local_path),key=prefix+path.basename(file);objects.set(key,fs.readFileSync(file));metadata.storage_bucket='content-assets';metadata.storage_path=key;metadata.storage_provider='supabase';delete metadata.air_motion_local_path}
  for(const [id,ref]of Object.entries(metadata.air_motion_files||{})){const file=path.join(root,ref.file),key=prefix+path.basename(file);objects.set(key,fs.readFileSync(file));metadata.air_motion_files[id]={sha256:ref.sha256,storage_bucket:'content-assets',storage_path:key}}
 }
 const capability={...load('lib/airMotionWorker.ts').airMotionCapability(),transports:['supabase-scoped/v1']},secret=crypto.randomBytes(32).toString(secretEncoding),raw=`awt_${tokenId}_${secret}`
 const db=memoryDb({global_settings:[{key:'air_motion_pilot',value:JSON.stringify(pilot)}],profiles:[owner],std_projects:[fixture.project],std_project_scenes:[fixture.scene],std_project_assets:fixture.assets,remote_render_queue:[],remote_hermes_queue:[],worker_tokens:[{token_id:tokenId,worker_id:'bridge-worker',token_hash:sha(secret),allowed_job_types:['render_video','render_air_motion'],worker_group:'air-worker',capabilities:{air_motion:capability}}]})
 let origin='http://127.0.0.1:1';const signs=new Map(),rpcCalls=[],completions=new Map(),gcsObjects=new Map()
 db.storage={getBucket:async()=>({data:{public:false}}),from(bucket){if(bucket!=='content-assets')throw Error('Unexpected bucket');return {download:async key=>objects.has(key)?{data:new Blob([objects.get(key)]),error:null}:{data:null,error:{message:'not found'}},upload:async(key,b)=>{if(objects.has(key))return {error:{statusCode:'409'}};objects.set(key,Buffer.from(b));return {data:{path:key}}},createSignedUrl:async key=>{const t=crypto.randomUUID();signs.set(t,{key,method:'GET'});return {data:{signedUrl:origin+'/storage/'+t}}},createSignedUploadUrl:async key=>{const t=crypto.randomUUID();signs.set(t,{key,method:'PUT'});return {data:{signedUrl:origin+'/storage/'+t}}}}}}
 db.rpc=async(name,a)=>{
  rpcCalls.push({name,args:a});const rows=db.state.remote_render_queue,now=Date.now()
  if(name==='claim_worker_render_job'){
   const row=rows.find(r=>r.status==='pending'&&a.p_allowed_job_types.includes(r.job_type)&&r.worker_group===a.p_worker_group)
   if(!row||rows.some(r=>r.status==='rendering'&&Date.parse(r.lease_expires_at)>now))return {data:[]}
   Object.assign(row,{status:'rendering',worker_status:'CLAIMED',worker_id:a.p_worker_id,worker_instance_id:a.p_worker_instance_id,lease_id:crypto.randomUUID(),lease_expires_at:new Date(now+300000).toISOString(),attempt_number:1});return {data:[structuredClone(row)]}
  }
  const row=rows.find(r=>r.id===a.p_job_id)
  const valid=row&&row.status==='rendering'&&row.lease_id===a.p_lease_id&&row.worker_instance_id===a.p_worker_instance_id&&Date.parse(row.lease_expires_at)>now
  if(name==='renew_worker_render_job_lease'){if(!valid)return {data:[]};row.lease_expires_at=new Date(now+300000).toISOString();return {data:[structuredClone(row)]}}
  if(name==='report_worker_render_job_progress'){if(!valid)return {data:[]};Object.assign(row,{worker_status:a.p_worker_status,progress:a.p_progress,message:a.p_message});return {data:[structuredClone(row)]}}
  if(name==='report_worker_render_job_outcome'){
   const old=completions.get(a.p_job_id+':'+a.p_idempotency_key)
   if(old)return {data:{outcome:old===a.p_request_hash?'already_reported':'idempotency_conflict',http_status:old===a.p_request_hash?200:409}}
   if(!valid||row.worker_id!==a.p_worker_id)return {data:{outcome:'lease_conflict',http_status:409}}
   Object.assign(row,{status:a.p_success?'completed':'failed',worker_status:a.p_success?'COMPLETED':'FAILED',result_reference:a.p_result_reference,error_message:a.p_error_message,progress:a.p_success?100:row.progress});completions.set(a.p_job_id+':'+a.p_idempotency_key,a.p_request_hash);return {data:{outcome:row.status,http_status:200}}
  }
  throw Error('Unexpected isolated RPC '+name)
 }
 const gcs={gcsBucketName:()=> 'isolated-gcs',isGcsConfiguredAsync:async()=>true,uploadGcsBuffer:async({objectPath,data,buffer})=>{gcsObjects.set(objectPath,Buffer.from(data||buffer));return {bucket:'isolated-gcs',path:objectPath}},downloadGcsObject:async({bucket,objectPath})=>{if(bucket!=='isolated-gcs'||!gcsObjects.has(objectPath))throw Object.assign(Error('Owned GCS fixture not found'),{code:404});return gcsObjects.get(objectPath)},createGcsSignedReadUrl:async()=>origin+'/unused-gcs-signed-reference'}
 let requester={email:fixture.project.employee_email,user:{id:owner.id},profile:owner}
 const cache=new Map(),mocks={'@supabase/supabase-js':{createClient:()=>({auth:{getUser:async()=>({data:{user:null},error:{message:'invalid synthetic token'}})}})},'@/lib/supabaseAdmin':{supabaseAdmin:db},'./supabaseAdmin':{supabaseAdmin:db},'./gcsStorage':gcs,'@/lib/gcsStorage':gcs,'@/lib/stdWeb':{requireStdUser:async req=>req.headers.get('Authorization')==='Bearer bridge-owner-test'?{ok:true,requester}:{ok:false,response:new Response('',{status:401})}}}
 function evaluate(file){const full=path.resolve(file);if(cache.has(full))return cache.get(full);const out={};cache.set(full,out);const code=ts.transpileModule(fs.readFileSync(full,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;new Function('exports','require',code)(out,name=>{if(mocks[name])return mocks[name];if(name.startsWith('@/'))return evaluate(name.slice(2)+'.ts');if(name.startsWith('.')){const p=path.resolve(path.dirname(full),name),found=['','.ts','.cjs','.json'].map(x=>p+x).find(p=>fs.existsSync(p)&&fs.statSync(p).isFile());if(!found)throw Error('Missing '+name);return /\.(cjs|json)$/.test(found)?require(found):evaluate(found)}return require(name)});return out}
 const native=evaluate('app/api/std/projects/[projectId]/air-motion/route.ts'),auth=evaluate('lib/workerAuth.ts'),claims=evaluate('app/api/worker-central/jobs/claim/route.ts')
 const pilotProof=evaluate('lib/airMotionPilotSession.ts').issueMotionPilotSession(owner.id,owner.email,'bridge-owner-test')
 const params={projectId:fixture.project.id},endpoint='http://127.0.0.1/api/std/projects/'+fixture.project.id+'/air-motion'
 const scene=(action,method='POST',token='bridge-owner-test')=>native[method](new Request(endpoint+(method==='GET'?'?action='+action+'&scene=8':''),{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Cookie:'air_motion_pilot_session='+pilotProof},...(method==='POST'?{body:JSON.stringify({action,scene:8})}:{})}),{params})
 return {fixture,owner,pilot,pilotProof,setRequester:value=>{requester=value},db,objects,gcs,gcsObjects,signs,raw,capability,rpcCalls,completions,native,auth,claims,evaluate,scene,setOrigin:value=>{origin=value},sha}
}
module.exports={centralFixture}
