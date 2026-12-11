// Checks only the explicitly created private technical fixture, never a user production.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),rt=require('./std_web_runtime.cjs')
const sharp=require(path.join(rt.web,'node_modules/sharp')),db=rt.load('supabaseAdmin').supabaseAdmin
const base=process.env.STD_VIDEO_TOON_SMOKE_ORIGIN||'http://127.0.0.1:3221'
if(!['http://127.0.0.1:3221','https://studio.airing.work'].includes(base))throw Error('Unknown verification origin')
const check=async q=>{const r=await q;if(r.error)throw Error(r.error.message);return r.data},sha=b=>crypto.createHash('sha256').update(b).digest('hex')
async function main(){
 const auth=JSON.parse(fs.readFileSync(path.join(rt.root,'.codex-temp/video-toon-live.json'),'utf8')),scope=JSON.parse(fs.readFileSync(path.join(rt.root,'.codex-temp/acting-smoke.json'),'utf8'))
 assert.equal(auth.projectId,scope.project_id)
 const project=await check(db.from('std_projects').select('*').eq('id',scope.project_id).single());assert.equal(project.title,'[기술 검증 전용] 영상툰 연기·메신저')
 const job=await check(db.from('std_project_assets').select('*').eq('id',scope.job_id).eq('project_id',scope.project_id).single()),m=job.metadata
 assert.equal(m.state,'applied',m.error||m.progress);assert.ok(m.result.asset_ids.length)
 const headers={Authorization:'Bearer '+auth.token},api=base+`/api/std/projects/${scope.project_id}`,response=await fetch(api+'/video-toon?scene=1',{headers}),data=await response.json();assert.equal(response.status,200);assert.equal(data.preview_error,null)
 assert.deepEqual(data.draft.scenes['1'],m.result.scene);assert.equal(data.preview.contract,'video_toon/v2');assert.equal(data.audio_id,auth.project.progress_payload.tts_asset_id)
 const folder=path.join(rt.root,'output/video-toon-acting-verification');fs.mkdirSync(folder,{recursive:true});const files=[]
 for(const id of m.result.asset_ids){
  const a=data.assets.find(a=>a.id===id);assert.ok(a);assert.equal(a.metadata.preparation.job_id,job.id);assert.equal(a.metadata.review.sha256,a.metadata.sha256);assert.equal(a.metadata.review.passed,true)
  const r=await fetch(api+`/assets/file?assetId=${id}`,{headers});assert.equal(r.status,200);const bytes=Buffer.from(await r.arrayBuffer());assert.equal(sha(bytes),a.metadata.sha256)
  fs.writeFileSync(path.join(folder,id+'.png'),bytes)
  if(a.metadata.role==='pose'){
   const reference=path.join(rt.root,'output/codex-local-console/video-toon-preparation',job.id,'sources','complete-'+a.metadata.preparation.source_pose_id+'.png'),original=fs.readFileSync(reference);assert.equal(sha(original),a.metadata.preparation.source_sha256)
   const source=await sharp(original).ensureAlpha().raw().toBuffer({resolveWithObject:true}),actual=await sharp(bytes).ensureAlpha().raw().toBuffer({resolveWithObject:true});assert.deepEqual(actual.info,source.info)
   const b=a.metadata.preparation.state.edit_bounds,w=source.info.width,h=source.info.height,box=[Math.floor(b[0]*w),Math.floor(b[1]*h),Math.ceil(b[2]*w),Math.ceil(b[3]*h)];let outside=0,changed=0,alpha=0
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;let different=false;for(let c=0;c<4;c++)different||=source.data[i+c]!==actual.data[i+c];if(different){changed++;if(x<box[0]||x>=box[2]||y<box[1]||y>=box[3])outside++}if(source.data[i+3]!==actual.data[i+3])alpha++}
   assert.equal(outside,0);assert.ok(changed>0);if(a.metadata.preparation.state.silhouette==='fixed')assert.equal(alpha,0)
   files.push({id,sha256:sha(bytes),changed_pixels:changed,changed_outside_edit_bounds:outside,changed_alpha_pixels:alpha,pixel_evidence:a.metadata.preparation.pixel_evidence})
  }
 }
 const lib=rt.load('stdVideoToon'),actor=data.preview.scene.actors[0],cue=actor.cues.find(c=>c.phase==='end'&&c.offset_seconds===.17);assert.ok(cue)
 const at=lib.toonCueTime(cue,data.preview.lines,data.preview.fps);assert.equal(at,45/24);assert.notEqual(lib.toonActorAt(actor,data.preview,at-1/24).poseId,cue.pose_asset_id);assert.equal(lib.toonActorAt(actor,data.preview,at).poseId,cue.pose_asset_id)
 const audio=await check(db.from('std_project_assets').select('metadata').eq('id',data.audio_id).single()),voice=await fetch(api+`/assets/file?assetId=${data.audio_id}`,{headers});assert.equal(sha(Buffer.from(await voice.arrayBuffer())),audio.metadata.sha256)
 const report={test_only:true,origin:base,project_id:scope.project_id,job_id:job.id,state:m.state,authenticated_artwork:true,configuration_db_readback:true,previous_configuration_versions:data.versions.length,recorded_audio_unchanged:true,event_at_seconds:at,event_frame:45,contract:data.preview.contract,files,quality_notes:m.quality_notes||[]}
 fs.writeFileSync(path.join(folder,'preparation-verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({...report,files:files.map(f=>({id:f.id,changed_pixels:f.changed_pixels,changed_outside_edit_bounds:f.changed_outside_edit_bounds,changed_alpha_pixels:f.changed_alpha_pixels}))}))
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
