// Register an actually rendered, reviewed shopping edit as a new final version.
// No TTS, scene regeneration, publication, or alteration of source recordings.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),rt=require('./std_web_runtime.cjs');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const uid=(sha,label)=>{const h=hash(Buffer.from(sha+':'+label));return `${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`};
async function deliver({baseline,directory}){
 const before=JSON.parse(fs.readFileSync(baseline,'utf8')),dir=path.resolve(directory),receipt=JSON.parse(fs.readFileSync(path.join(dir,'receipt.json'),'utf8'));
 const verification=JSON.parse(fs.readFileSync(path.join(dir,'verification.json'),'utf8'));
 if(receipt.contract!=='shopping_editorial/v1'||verification.final_sha256!==receipt.final_sha256||verification.decoded_frames!==receipt.frames||verification.visual_review!=='reviewed_actual_output')throw Error('Actual output review and full decode receipt required');
 const db=rt.load('supabaseAdmin').supabaseAdmin,gcs=rt.load('gcsStorage'),read=r=>{if(r.error)throw Error(r.error.message);return r.data};
 const p=read(await db.from('std_projects').select('*').eq('id',before.id).single().abortSignal(AbortSignal.timeout(15000)));
 const payload=p.project_payload,progress=p.progress_payload||{};
 if(p.employee_email!==before.employee_email||rt.load('stdOutputFormat').outputFormatForProject(p).mode!=='shorts'||payload.shopping_automation?.settings?.source_strategy!=='product_originals'||payload.shopping_automation?.settings?.publication_scope!=='save_only'||['cancelled','canceled','approved','paid'].includes(p.status))throw Error('Project ownership, source-first edit scope or save-only state changed');
 const revisionId=uid(receipt.final_sha256,'edit'),queueId=uid(receipt.final_sha256,'queue'),old=payload.shopping_editorial_revision;
 if(p.updated_at!==before.updated_at&&old?.revision_id!==revisionId)throw Error('Project changed after source review; preserve current web edits');
 if(progress.tts_asset_id!==before.progress_payload.tts_asset_id)throw Error('Approved narration selection changed');
 const voice=read(await db.from('std_project_assets').select('id,metadata').eq('project_id',p.id).eq('id',progress.tts_asset_id).single().abortSignal(AbortSignal.timeout(10000)));
 if(voice.metadata.sha256!==receipt.source_audio_sha256)throw Error('Approved recording source binding differs');
 const original=await gcs.downloadGcsObject({bucket:voice.metadata.gcs_bucket,objectPath:voice.metadata.gcs_path});
 if(hash(original)!==receipt.source_audio_sha256)throw Error('Stored original recording hash differs');
 const active=read(await db.from('remote_render_queue').select('id').contains('metadata',{std_web_project_id:p.id}).in('status',['pending','rendering']).limit(1).abortSignal(AbortSignal.timeout(10000)));
 if(active.length)throw Error('Another output is running; preserve its selection');
 const history=await rt.load('stdRenderQueue').getStdProjectRenderHistory(p.id),existing=history.find(q=>q.id===queueId);
 if(existing){if(existing.metadata?.sha256!==receipt.final_sha256||old?.revision_id!==revisionId)throw Error('Edit receipt differs');return {already_delivered:true,queue_id:queueId,render_version:existing.render_version};}
 const version=old?.revision_id===revisionId?old.render_version:rt.load('stdRenderVersion').nextStdRenderVersion(history),now=new Date().toISOString();
 const files=[['final.mp4','video','video/mp4','motion_final',receipt.final_sha256],['cover.png','thumbnail','image/png','shopping_editorial_cover',receipt.cover_sha256],['narration.wav','audio','audio/wav','shopping_editorial_audio_excerpt',receipt.derived_audio_sha256]];
 const assets=[];
 for(const [name,type,mime,kind,expected]of files){
  const bytes=fs.readFileSync(path.join(dir,name));if(hash(bytes)!==expected)throw Error('Reviewed local file changed');
  if(type==='video'){const info=rt.load('stdShoppingMedia').shoppingMp4Info(bytes);if(Math.abs(info.duration_seconds-receipt.duration_seconds)>.05)throw Error('Final duration differs');}
  const objectPath=`std-renders/${queueId}/${name}`,stored=await gcs.uploadGcsBuffer({objectPath,data:bytes,contentType:mime});
  const reread=await gcs.downloadGcsObject({bucket:stored.bucket,objectPath:stored.path});if(hash(reread)!==expected)throw Error('Stored output readback differs');
  const id=uid(receipt.final_sha256,name),metadata={kind,storage_provider:'gcs',gcs_bucket:stored.bucket,gcs_path:stored.path,sha256:expected,...(type!=='audio'?{width:1080,height:1920}:{}),render_version:version,remote_render_queue_id:queueId,editorial_revision_id:revisionId,source_audio_asset_id:voice.id,source_audio_sha256:receipt.source_audio_sha256,duration_seconds:receipt.duration_seconds,review:{paid_voice_review:false,perceptual_voice_review:'not_performed',visual_review:verification.visual_review},quality_notes:receipt.quality_notes};
  const found=read(await db.from('std_project_assets').select('id,metadata').eq('id',id).maybeSingle());
  if(found){if(found.metadata.sha256!==expected||found.metadata.editorial_revision_id!==revisionId)throw Error('Versioned asset differs');}
  else read(await db.from('std_project_assets').insert({id,project_id:p.id,asset_type:type,file_name:`shopping-v${version}-${name}`,mime_type:mime,file_size:bytes.length,status:'uploaded',uploaded_by:p.user_id,metadata}));
  assets.push({id,metadata});
 }
 const [final,cover,audio]=assets;
 const plan={contract:receipt.contract,revision_id:revisionId,render_version:version,source_project_updated_at:before.updated_at,direction:'첫 2초부터 시선을 잡고, 상품은 크게 보여주고, 지루한 설명과 여백은 줄여줘.',source_final_asset_id:before.progress_payload.shopping_final_asset_id,source_audio_asset_id:voice.id,source_audio_sha256:receipt.source_audio_sha256,final_asset_id:final.id,cover_asset_id:cover.id,derived_audio_asset_id:audio.id,duration_seconds:receipt.duration_seconds,subtitles:receipt.subtitles,shots:receipt.shots.map(({source,...s})=>s),quality_notes:receipt.quality_notes,recorded_at:now};
 // Archive the exact reviewed project independently; never store secrets or another project.
 const snapshot=Buffer.from(JSON.stringify(before)),archive=await gcs.uploadGcsBuffer({objectPath:`std-renders/${queueId}/source-project.json`,data:snapshot,contentType:'application/json'});
 const archiveId=uid(receipt.final_sha256,'source-project');
 if(!read(await db.from('std_project_assets').select('id').eq('id',archiveId).maybeSingle()))read(await db.from('std_project_assets').insert({id:archiveId,project_id:p.id,asset_type:'other',file_name:`shopping-v${version}-source-project.json`,mime_type:'application/json',file_size:snapshot.length,status:'uploaded',uploaded_by:p.user_id,metadata:{kind:'shopping_editorial_source_snapshot',gcs_bucket:archive.bucket,gcs_path:archive.path,sha256:hash(snapshot),source_updated_at:before.updated_at,editorial_revision_id:revisionId}}));
 if(old?.revision_id!==revisionId){
  const assetUrl=id=>`/api/std/projects/${p.id}/assets/file?assetId=${id}`;
  const nextPayload={...payload,shopping_editorial_revision:plan,shopping_editorial_history:[...(payload.shopping_editorial_history||[]),{revision_id:revisionId,render_version:version,final_asset_id:final.id,source_snapshot_asset_id:archiveId}],shorts_cover_design:{...payload.shorts_cover_design,contract:'shorts-cover/v1',width:1080,height:1920,revision:revisionId,background_asset_id:cover.id,final_asset_id:cover.id,background_url:assetUrl(cover.id),url:assetUrl(cover.id),text_layers:[],editorial_render_version:version}};
  const changed=read(await db.from('std_projects').update({project_payload:nextPayload,progress_payload:{...progress,shopping_final_asset_id:final.id,remote_render_queue_id:queueId,remote_task_id:queueId,latest_render_version:version,shorts_cover_completed:true,shopping_editorial_revision_id:revisionId},updated_at:now}).eq('id',p.id).eq('employee_email',before.employee_email).eq('updated_at',before.updated_at).eq('status',before.status).select('id').maybeSingle());
  if(!changed)throw Error('Concurrent web change: new files retained as candidates, current project preserved');
 }
 // Completed external render registration occurs only after the revision CAS.
 // Retry with the same receipt repairs this final step without producing a new version.
 read(await db.from('remote_render_queue').insert({id:queueId,project_id:rt.load('stdRenderQueue').stdWebPseudoProjectId(p.topic_queue_id),project_name:p.title,email:p.employee_email,status:'completed',progress:100,message:`v${version} · 상품 중심 재편집 ${receipt.duration_seconds}초`,render_mode:'gcs_portrait_v1',asset_file_id:revisionId,asset_file_name:'editorial-recipe.json',result_file_id:final.id,result_file_name:'final.mp4',completed_at:now,updated_at:now,metadata:{std_web_project_id:p.id,topic_queue_id:p.topic_queue_id,render_version:version,previous_render_queue_id:history[0]?.id||null,source:'codex_verified_editorial_render',editorial_profile:'concise_source/v1',editorial_revision_id:revisionId,gcs_bucket:final.metadata.gcs_bucket,gcs_path:final.metadata.gcs_path,sha256:receipt.final_sha256,audio_asset_id:audio.id,source_audio_asset_id:voice.id,duration_seconds:receipt.duration_seconds,admin_publish_ready:false,admin_publish_status:'not_requested',review:verification,quality_notes:receipt.quality_notes}}));
 const after=read(await db.from('std_projects').select('id,progress_payload').eq('id',p.id).single());
 if(after.progress_payload.tts_asset_id!==voice.id||after.progress_payload.shopping_final_asset_id!==final.id)throw Error('Selected final/original audio readback differs');
 return {project_id:p.id,render_version:version,queue_id:queueId,final_asset_id:final.id,cover_asset_id:cover.id,source_audio_unchanged:true,stored_sha_readback:true,publication:'save_only'};
}
module.exports={deliver};
if(require.main===module){const [baseline,directory]=process.argv.slice(2);deliver({baseline,directory}).then(r=>{fs.writeFileSync(path.join(directory,'delivery.json'),JSON.stringify(r,null,2));console.log(JSON.stringify(r));}).catch(e=>{console.error(e.message);process.exitCode=1;});}
