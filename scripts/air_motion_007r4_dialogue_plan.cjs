/* Local saved-dialogue excerpt: existing recording validator, lipSyncPlan and Core. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const root=path.resolve(__dirname,'..'),load=require('../auth-web/tests/load-ts-module.cjs')
const core=load(path.join(root,'auth-web/lib/airMotionPlan.ts'))
const recording=load(path.join(root,'auth-web/lib/stdSceneRecordingContract.ts'))
const lip=load(path.join(root,'auth-web/lib/stdLipSync.ts'))
const hash=b=>crypto.createHash('sha256').update(b).digest('hex')
async function main(){
 const out=path.resolve(process.argv[2]);assert(out.startsWith(path.join(root,'output')+path.sep))
 const d=JSON.parse(fs.readFileSync(path.join(out,'input.json'),'utf8')),scope=new Set([8]),local={recording:d.recording,scope}
 assert(recording.needsSceneRecording(d.project,[d.image]),'Do not bypass a full narration conflict')
 recording.validateSceneRecording(d.project,scope,d.recording)
 const selected=lip.lipSyncPlan(d.project,d.scenes,[d.image],true,local)
 assert.equal(selected.length,1);assert(selected[0].image_id);assert.equal(selected[0].shots.length,2)
 assert.equal(selected[0].image.metadata.sha256,d.source_sha256)
 assert.throws(()=>lip.lipSyncPlan({...d.project,progress_payload:{tts_asset_id:'conflicting-full-recording'}},d.scenes,[d.image],true,local),/전체 확정 음성 충돌/)
 const wrong=structuredClone(d.recording);wrong.timeline[0].speaker='another-character';wrong.audio.metadata.row_timeline[0].speaker='another-character'
 assert.throws(()=>recording.validateSceneRecording(d.project,scope,wrong),/저장 음성과 대사/)
 // Use the existing selector's virtual panel source ID, retaining its exact SHA.
 const source={id:selected[0].image_id,kind:'image',sha256:d.source_sha256,width:1920,height:1080},assets=[source],files={[source.id]:d.files.source}
 for(const [id,file]of Object.entries(d.files))if(id!=='source'){
  assets.push({id,kind:'patch',sha256:hash(fs.readFileSync(file)),width:1920,height:1080,parent:{id:source.id,sha256:source.sha256}});files[id]=file
 }
 const faces=d.faces.map(f=>{
  const row=d.project.project_payload.subtitles[f.row],t=d.recording.timeline[f.row]
  const start=Math.round(t.start*24),end=Math.min(d.frames,Math.round(t.end*24))
  return {mode:'mouth',sourceId:source.id,character:f.character,boxes:[f.box.map((v,i)=>v/(i%2?1080:1920))],ranges:[{start,end}],
   patches:['closed','half','open'].map(pose=>({pose,assetId:f.key+'-'+pose})),keys:f.keys,
   speech:[{row:f.row,text:row.text,speaker:row.dialogue_speaker,voiceId:row.voice_id,kind:'dialogue',start:t.start,end:t.end}],
   audioSha256:d.recording.audio.metadata.sha256,receiptHash:hash(JSON.stringify({prior_source_bound_receipt:f.receipt,derived_asset_hashes:assets.filter(a=>a.id.startsWith(f.key+'-')),mapping:'existing popup source pixel boxes; local technical reuse'}))}
 })
 const key={t:0,x:.5,y:.5,scale:1,rotation:0,opacity:100}
 const snapshot={contract:'air_motion_snapshot/v1',projectId:d.project.id,scope:{kind:'scene_excerpt',projectOrigin:null},aspect:'16:9',assets,
  cuts:[{sceneId:'8',cutId:'r4-dialogue-excerpt',start:0,end:{numerator:String(d.frames),denominator:'24'},assetId:source.id,
   motion:{source:'image',fit:'contain',direction:'Existing scene8 popup composition; two actual saved dialogue voices; fixed camera',keys:[key,{...key,t:1}],effects:[],transition:'cut'},
   animation:{version:1,states:[{assetId:source.id,start:0,end:d.frames}],ambient:[],faces}}],
  audio:{assetId:d.recording.audio.id,sha256:d.recording.audio.metadata.sha256,contract:'scene_editor_recording/v1',pcm:d.pcm},
  sourceContracts:[{contract:'scene_editor_recording/v1',sha256:hash(core.canonical(d.recording.audio.metadata))},{contract:'editor_face_motion',sha256:hash(core.canonical(faces))}]}
 const plan=await core.compileMotionPlan(snapshot);await core.validateMotionPlan(plan)
 assert.equal(plan.ledger.frameCount,d.frames)
 fs.writeFileSync(path.join(out,'plan.json'),JSON.stringify(plan,null,2));fs.writeFileSync(path.join(out,'asset-map.json'),JSON.stringify(files,null,2))
 fs.writeFileSync(path.join(out,'validation.json'),JSON.stringify({existing_scene_recording_validator:true,existing_lipSyncPlan:true,source_image_id:source.id,source_sha256:source.sha256,
  full_recording_conflict_rejected:true,wrong_speaker_rejected:true,canonical_plan_validated:true,rows:d.project.project_payload.subtitles.map(r=>({text:r.text,speaker:r.dialogue_speaker,voice_id:r.voice_id,start:r.start,end:r.end})),
  half_pose:d.half_pose,production_approved:false,qualification:'local technical excerpt from saved dialogue; not a new live web submission'},null,2))
 console.log('PASS scene v1, lipSyncPlan, source/voice binding, conflict negatives and canonical Core:',d.frames,'frames')
}
main().catch(e=>{console.error(e);process.exitCode=1})
