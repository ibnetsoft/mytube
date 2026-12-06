const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),load=require('./load-ts-module.cjs')
/** Export only existing recorded data, pixels and technical QA receipts into an isolated repository.
 * No new quality/anatomy/operating approval is created. */
async function dialogueFixture(root){
 const base=path.resolve(process.env.AIR_MOTION_DIALOGUE_FIXTURE_ROOT||'../output/air-motion-007r4-20261205/dialogue-half-repair'),raw=JSON.parse(fs.readFileSync(path.join(base,'input.json'))),plan=JSON.parse(fs.readFileSync(path.join(base,'plan.json'))),qa=JSON.parse(fs.readFileSync(path.join(base,'dialogue-qa.json'))),project=structuredClone(raw.project),id=project.id
 if(process.env.AIR_MOTION_DIALOGUE_MEDIA_ROOT)for(const [key,file]of Object.entries(raw.files)){if(!fs.existsSync(file))raw.files[key]=path.resolve(process.env.AIR_MOTION_DIALOGUE_MEDIA_ROOT,path.basename(file))}
 project.employee_email='pilot-owner@example.test';project.scene_ae_editing=true;project.status='in_progress'
 // This is an explicit saved test excerpt, not a rewrite of the complete production episode.
 const originalPayload=project.project_payload
 project.project_payload={subtitles:structuredClone(originalPayload.subtitles),lipsync:structuredClone(originalPayload.lipsync),structure:{scenes:[]},motion:{version:1,enabled:true,aspect:'16:9',fps:24,scenes:{},automation:{mode:'ae_only',max_ai_clips:1,max_ai_seconds:5}},strict_content_identity:false}
 const audio=structuredClone(raw.recording.audio),art=structuredClone(raw.image);audio.metadata.gcs_bucket='isolated-evidence';audio.metadata.gcs_path='local-recording.wav';art.project_id=id
 const directory=path.join(root,'isolated-data/inputs/std-projects',crypto.createHash('sha256').update(id).digest('hex'));fs.mkdirSync(path.join(directory,'assets'),{recursive:true})
 const fileMap={},hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
 function stage(key,source){const relative='assets/'+key+path.extname(source);const target=path.join(directory,relative);if(fs.existsSync(target)){if(hash(target)!==hash(source))throw Error('Refusing to overwrite a different original')}else fs.copyFileSync(source,target);return {file:relative,sha256:hash(target)}}
 const source=stage('source',raw.files.source);art.metadata.air_motion_local_path=source.file
 const voice=stage('recording',path.join(base,'assets/dialogue.wav'));audio.metadata.air_motion_local_path=voice.file
 const {scenePanelSource}=load('lib/stdScenePanelSource.ts'),fingerprint=scenePanelSource(project,{scene_number:8},[art]).fingerprint
 const direction={id:'editor_mouth_motion',kind:'direction',label:'입모양 움직임',at:0,x:.5,y:.5,note:'기존 저장 대사',face_motion:raw.faces.map(f=>({character:f.character,source_fingerprint:fingerprint,mouth:f.box.map((v,i)=>v/(i%2?1080:1920)),dialogue:[{row:f.row,text:project.project_payload.subtitles[f.row].text}]}))}
 const scene={id:'a317602c-749c-4b74-8b42-d796525b270f',project_id:id,scene_number:8,updated_at:'2026-12-05T00:00:00Z',metadata:{scene_effect_directions:[direction]},scene_text:''}
 const {freezeFaceMotion}=load('lib/stdFaceMotionFreeze.ts'),rows=project.project_payload.subtitles.map((row,i)=>({...row,editor_row:i,start:audio.metadata.row_timeline[i].start,end:audio.metadata.row_timeline[i].end})),input=freezeFaceMotion([direction],rows,{number:8,start:0,end:audio.metadata.duration_seconds,fps:24,frames:raw.frames})
 input.version=1;input.state_id=null;input.source_sha256=art.metadata.sha256
 const assets=[{id:art.id,kind:'image',sha256:art.metadata.sha256,width:1920,height:1080}],patches=[],receipts=[]
 for(const [i,face]of raw.faces.entries()){
  const sourceFace=plan.cuts[0].animation.faces[i],bindings=[]
  for(const pose of ['closed','half','open']){
   const key=face.key+'-'+pose,file=raw.files[key],item=stage(key,file);fileMap[key]=item
   assets.push({id:key,kind:'patch',sha256:item.sha256,width:1920,height:1080,parent:{id:art.id,sha256:art.metadata.sha256}})
   // Convert already-recorded HOLD pose frames to the existing opacity_keys contract.
   const keys=[];let last=-1
   for(const k of sourceFace.keys){const opacity=k.pose===pose?100:0;if(opacity!==last){keys.push([k.frame/24,opacity]);last=opacity}}
   bindings.push({pose,assetId:key,keys})
  }
  const proof=face.receipt.render_review
  if(proof.passed!==true||qa.decode?.passed!==true||Object.values(qa.characters).some(c=>c.pose_errors.length||c.outside_speech_nonclosed.length)||!fs.existsSync(path.join(base,'scene8-saved-dialogue-native-24fps.mp4')))throw Error('Existing actual technical QA evidence required')
  // A timing/byte rebind of existing preparation evidence; final human quality remains pending.
  receipts.push({...input.cues[i],source_sha256:art.metadata.sha256,patches:bindings.map(p=>assets.find(a=>a.id===p.assetId).sha256),render_review:{frame_sha256:hash(path.join(base,'decoded-dialogue-review.jpg')),passed:true,reason:'Existing R4 actual decoded technical QA; exact saved excerpt timing/PNG SHA rebound. Final user quality approval remains pending.'}});patches.push(bindings)
 }
 const prepared={assets,motion:{input,receipt:{version:1,cues:receipts},audioSha256:audio.metadata.sha256,patches}},handoff={id:'local-existing-r4-handoff',project_id:id,scene_number:8,asset_type:'other',status:'uploaded',created_at:'2026-12-05T00:00:00Z',metadata:{kind:'air_motion_prepared',state:'prepared',cut_id:'8:0',source_sha256:art.metadata.sha256,result:{air_motion_prepared:prepared},air_motion_files:fileMap,quality_approval:'pending_user_review',evidence:{original_input_sha256:hash(path.join(base,'input.json')),existing_mp4_sha256:hash(path.join(base,'scene8-saved-dialogue-native-24fps.mp4')),note:'Local test excerpt, original source/audio/patches preserved; no operating approval'}}}
 return {project,scene,assets:[art,audio,handoff],original:raw,base}
}
module.exports={dialogueFixture}
