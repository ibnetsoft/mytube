// Explicit isolated production-queue fixture; never edits an existing project or calls TTS/video providers.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
if(process.env.AIR_BLENDER_SMOKE_ENV)process.loadEnvFile(process.env.AIR_BLENDER_SMOKE_ENV);
const load=require('../auth-web/tests/load-ts-module.cjs'),root=path.resolve(__dirname,'..'),home=process.env.AIR_BLENDER_SMOKE_HOME;
if(!home)throw Error('Set an explicit AIR_BLENDER_SMOKE_HOME');
fs.mkdirSync(home,{recursive:true});const receiptFile=path.join(home,'web-queue-fixture.json');
const db=load(path.join(root,'auth-web/lib/supabaseAdmin.ts')).supabaseAdmin;
const jobs=load(path.join(root,'auth-web/lib/stdBlenderSceneJobs.ts'));
const {uploadGcsBuffer,downloadGcsObject}=load(path.join(root,'auth-web/lib/gcsStorage.ts'));
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
async function check(r){if(r.error)throw Error(JSON.stringify(r.error));return r.data}
async function main(){
 if(process.argv.includes('--prepare')){
  if(fs.existsSync(receiptFile))throw Error('Fixture already exists; inspect instead of duplicating');
  const id=crypto.randomUUID(),scene=crypto.randomUUID(),imageId=crypto.randomUUID(),audioId=crypto.randomUUID(),owner='blender-smoke@air-studio.invalid';
  const actor=process.argv.includes('--actor'),story=actor||process.argv.includes('--story');
  const image=story?null:fs.readFileSync(process.env.AIR_BLENDER_SMOKE_IMAGE);let wav=Buffer.alloc(44+48000*2*2);
  wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(48000,24);wav.writeUInt32LE(96000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
  // --actor takes a separate Korean QA recording. Other fixtures use a silent WAV.
  if(actor)wav=fs.readFileSync(process.env.AIR_BLENDER_SMOKE_WAV);
  const duration=actor?4.8288:2;
  const timeline=actor?[{text:'안녕하세요. 오늘은 저와 함께 시작해 볼까요?',voice_id:'fixture',scene_number:1,start:0,end:duration,dialogue_kind:'dialogue',dialogue_speaker:'주인공'}]:story?[{text:'로켓이 점화됩니다.',voice_id:'',scene_number:1,start:0,end:.75},{text:'발사대를 떠나 하늘로 솟아오릅니다.',voice_id:'',scene_number:1,start:.85,end:2}]:[{text:'',voice_id:'',scene_number:1,start:0,end:2}];
  const p={id,employee_email:owner,title:'[TEST] Blender scene integration',status:'in_progress',project_payload:{script:'',subtitles:timeline,tts_speed:1},progress_payload:{tts_asset_id:audioId}};
  if(actor)p.project_payload.lipsync={enabled:true};
  p.project_payload.script=timeline.map(t=>t.text).join(' ');
  await check(await db.from('std_projects').insert(p));
  await check(await db.from('std_project_scenes').insert({id:scene,project_id:id,scene_number:1,scene_title:'Blender smoke fixture',scene_text:p.project_payload.script,metadata:{image_asset_id:story?undefined:imageId,duration_seconds:duration}}));
  const original=image&&await uploadGcsBuffer({objectPath:`std-projects/${id}/blender-test/original.png`,data:image,contentType:'image/png'});
  const silent=await uploadGcsBuffer({objectPath:`std-projects/${id}/blender-test/fixture.wav`,data:wav,contentType:'audio/wav'});
  await check(await db.from('std_project_assets').insert([
   ...(image?[{id:imageId,project_id:id,scene_id:scene,scene_number:1,asset_type:'image',status:'uploaded',file_name:'fixture.png',mime_type:'image/png',file_size:image.length,metadata:{...original,gcs_bucket:original.bucket,gcs_path:original.path,storage_provider:'gcs',sha256:hash(image),fixture_only:true}}]:[]),
   {id:audioId,project_id:id,asset_type:'audio',status:'uploaded',file_name:'fixture.wav',mime_type:'audio/wav',file_size:wav.length,metadata:{gcs_bucket:silent.bucket,gcs_path:silent.path,storage_provider:'gcs',sha256:hash(wav),audio_role:'narration',duration_seconds:duration,tts_speed:1,scene_timing_starts:[0],subtitle_timeline:timeline,fixture_only:true}},
  ]));
  const job=await jobs.queueBlenderScene(id,owner,1,actor?{template:'script_3d',director:true,cinema:true,physical:true,capture:true,cast:[{role:'주인공',model:'jun_scan'}],note:'따뜻한 방송 스튜디오. 정장 차림의 가상 성인 남성. 카메라 aim [0,0,1.63], span 0.86, 시청자에게 직접 말하는 장면. 눈높이에서 얼굴을 정면 클로즈업한 채 고정. 입 모양이 선명하게 보이도록 하고 편안하게 인사해 줘.'}:story?{template:'script_3d',director:true,note:'새벽 발사장, 점화와 이륙의 두 컷. 로켓을 따라 올라가는 카메라.'}:{template:'product_card',title:'AIR 제품 소개',facts:'실제 입력 이미지 보존\n확정된 장면 길이 유지',motion:'hold',bars:[],director:process.argv.includes('--director')});
  const r={fixture_only:true,project_id:id,scene_id:scene,owner,job_id:job.id,source_sha256:image?hash(image):null,audio_sha256:hash(wav)};
  fs.writeFileSync(receiptFile,JSON.stringify(r,null,2));console.log(JSON.stringify({project_id:id,job_id:job.id,status:job.status}));return;
 }
 const r=JSON.parse(fs.readFileSync(receiptFile,'utf8'));
 if(r.fixture_only!==true||r.owner!=='blender-smoke@air-studio.invalid')throw Error('Not the owned fixture');
 const job=await check(await db.from('std_blender_scene_jobs').select('*').eq('id',r.job_id).eq('project_id',r.project_id).eq('owner_email',r.owner).single());
 if(job.result?.gcs_path){const bytes=await downloadGcsObject({bucket:job.result.gcs_bucket,objectPath:job.result.gcs_path});if(hash(bytes)!==job.result.sha256)throw Error('Stored candidate SHA mismatch');fs.writeFileSync(path.join(home,'queue-output.mp4'),bytes)}
 if(job.result?.review_sha256){
  const bytes=await downloadGcsObject({bucket:job.result.gcs_bucket,objectPath:`std-projects/${r.project_id}/blender/${r.job_id}/review-${job.result.review_sha256}.mp4`});
  if(hash(bytes)!==job.result.review_sha256)throw Error('Review SHA mismatch');
  fs.writeFileSync(path.join(home,'queue-review.mp4'),bytes);
 }
 if(process.argv.includes('--apply')){
  if(process.env.AIR_BLENDER_SMOKE_PLAYBACK_REVIEWED!==(job.result?.review_sha256||job.result?.sha256))throw Error('Explicit actual-output review hash required');
  await jobs.applyBlenderScene(job,r.owner,job.result.sha256,true,job.result.review_sha256);
 }
 const scene=await check(await db.from('std_project_scenes').select('metadata').eq('id',r.scene_id).single());
 const audio=await check(await db.from('std_project_assets').select('metadata').eq('project_id',r.project_id).eq('asset_type','audio').single());
 if(audio.metadata.sha256!==r.audio_sha256)throw Error('Original fixture recording changed');
 const fresh=await check(await db.from('std_blender_scene_jobs').select('status').eq('id',job.id).single());
 if(fresh.status==='completed'){
  const project=await check(await db.from('std_projects').select('*').eq('id',r.project_id).single());
  const assets=await check(await db.from('std_project_assets').select('*').eq('project_id',r.project_id));
  if(job.result.review_sha256){
   const lips=load(path.join(root,'auth-web/lib/stdLipSync.ts')).reviewedLipSyncAssets;
   if(lips(project,[{id:r.scene_id,scene_number:1,metadata:scene.metadata}],assets).get(1)?.id!==job.id)throw Error('Speech verification failed');
  }
  const resolve=load(path.join(root,'auth-web/lib/stdSceneMedia.ts')).resolveSceneMedia;
  if(resolve(project,{id:r.scene_id,scene_number:1,metadata:scene.metadata},assets)?.id!==job.id)throw Error('Final composition did not select the reviewed Blender clip');
 }
 const out={...r,status:fresh.status,result:job.result,error:job.error,selected_asset:scene.metadata?.video_asset_id,audio_preserved:true};
 fs.writeFileSync(path.join(home,'queue-readback.json'),JSON.stringify(out,null,2));
 console.log(JSON.stringify({status:fresh.status,sha256:job.result?.sha256,error:job.error,selected_asset:out.selected_asset,audio_preserved:true}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
