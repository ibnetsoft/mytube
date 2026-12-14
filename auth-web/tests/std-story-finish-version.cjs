const assert=require('node:assert/strict'),{matchingFinishVersion:matches}=require('../../scripts/std_web_runtime.cjs').load('stdStoryFinishVersion')
const run={state:'completed',stage:'done',id:'r',project_id:'p',render_job_id:'j',final_asset_id:'f',final_sha256:'b'.repeat(64),voice_sha256:'c'.repeat(64)}
const master={kind:'motion_final',sha256:run.final_sha256,gcs_bucket:'private',job_id:'j'}
const sha='a'.repeat(64),m={kind:'story_finish_version',contract:'story_finish_version/v1',production_run_id:'r',job_id:'j',source_asset_id:'f',source_sha256:run.final_sha256,final_voice_sha256:run.voice_sha256,sha256:sha,gcs_bucket:'private',upload_excluded:true,review:{render_sha256:sha,decoded:true,audio_source_verified:true},gcs_path:'std-motion/j/versions/'+run.final_sha256+'/'+sha+'.mp4'}
const asset={project_id:'p',asset_type:'other',status:'uploaded',mime_type:'video/mp4',metadata:m}
assert(matches(run,asset,master))
for(const change of [{cancel_requested:true},{state:'running'},{id:'another'},{project_id:'q'},{voice_sha256:'x'},{final_asset_id:'x'},{final_sha256:'x'}])assert(!matches({...run,...change},asset,master))
for(const change of [{job_id:'x'},{review:{}},{upload_excluded:false},{gcs_bucket:'elsewhere'},{gcs_path:'unrelated'},{sha256:'x'}])assert(!matches(run,{...asset,metadata:{...m,...change}},master))
console.log('PASS only completed, verified, private versions of the current source and narration')
