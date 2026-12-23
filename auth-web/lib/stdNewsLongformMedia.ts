import {createHash} from 'node:crypto'
import fs from 'node:fs'
import {supabaseAdmin as db} from './supabaseAdmin'
import {runTts} from './stdTtsGenerate'
import {createGcsSignedReadUrl,downloadGcsObject,uploadGcsBuffer} from './gcsStorage'
import {foreignMp4Info} from './foreignShortsMp4'
import {newsCaptionText} from './newsCaptionText'
import {newsMotionMetrics,newsMotionEditVisuals,sameMotionOverlay} from './newsMotionPolicy'
const sha=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex')
const canonical=(v:any):any=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v
function licensed(a:any,sources:any[]=[]){
 if(a.license==='US-GOV-PD'){
  const photo=/^https:\/\/www\.dvidshub\.net\/image\/(\d+)(?:\/|$)/.exec(a.page_url||'')
  const item=photo&&a.kind==='image'&&a.acquisition==='public_dvids_photo'&&new RegExp('^https://d1ldvf68ux039x\\.cloudfront\\.net/thumbs/photos/\\d{4}/'+photo[1]+'/\\d+w_q\\d+\\.jpg$').test(a.url)
  return a.policy_url==='https://www.dvidshub.net/about/copyright'&&a.license_notice==='PUBLIC DOMAIN'&&a.credit?.startsWith('U.S. Navy')&&(item||a.kind==='video'&&/^https:\/\/www\.dvidshub\.net\/video\/\d+(?:\/|$)/.test(a.page_url)&&/^https:\/\/d34w7g4gy10iej\.cloudfront\.net\/video\/\d{4}\/DOD_\d+\/[A-Za-z0-9_-]+\.mp4$/.test(a.url))
 }
 if(a.license==='AIR-Studio-original'){
  if(a.authorship!=='source_bound_infographic/v1'||a.policy_url!=='air-studio:original-graphic/v1'||!a.url?.startsWith('air-studio://infographics/')||typeof a.authored_spec_json!=='string'||sha(a.authored_spec_json)!==a.authored_spec_sha256)return false
  const spec=JSON.parse(a.authored_spec_json)
  if(JSON.stringify(canonical(spec))!==JSON.stringify(canonical(a.chart_spec))||!['bars','lengths','dimensions','process'].includes(spec.kind)||!Array.isArray(spec.rows)||spec.rows.length<2||spec.rows.length>4||spec.kind==='dimensions'&&(spec.rows.length!==2||spec.unit!=='m'))return false
  return spec.rows.every((row:any)=>{const source=sources.find(s=>s.id===row.source_id);if(!source||typeof row.quote!=='string'||row.quote.length<12||row.quote.length>600||!source.text.replace(/\s/g,'').includes(row.quote.replace(/\s/g,'')))return false;if(spec.kind==='process')return typeof row.value==='string'&&row.value.length>0;const tokens=row.quote.replace(/,/g,'').match(/\d+(?:\.\d+)?/g)||[];if(typeof row.value!=='number'||!Number.isFinite(row.value)||row.value<=0)return false;const c=row.calculation;if(c)return c.conversion==='ft_to_m'&&spec.unit==='m'&&Number.isFinite(c.input)&&Number.isInteger(c.digits)&&c.digits>=0&&c.digits<=2&&tokens.includes(String(c.input))&&/\bfeet\b|\bft\b|피트/i.test(row.quote)&&Math.abs(row.value-Number((c.input*.3048).toFixed(c.digits)))<1e-8;return tokens.includes(String(row.value))})
 }
 if(a.license==='NASA-media-guidelines')return a.policy_url==='https://www.nasa.gov/nasa-brand-center/images-and-media/'&&/^https:\/\/(assets.science.nasa.gov|images-assets.nasa.gov|science.nasa.gov|www.nasa.gov)\//.test(a.url)&&/^https:\/\/(science.nasa.gov|www.nasa.gov|images-api.nasa.gov)\//.test(a.page_url)
 if(a.license==='KOGL-1')return a.policy_url==='https://www.kogl.or.kr/info/licenseType1.do'&&/^https:\/\/nanuri.ktv.go.kr\//.test(a.page_url)&&/^https:\/\/cdnplay.g.ktv.go.kr\/Lowres\//.test(a.url)&&a.acquisition==='public_preview_no_login'&&/^[a-f0-9]{64}$/.test(a.playlist_sha256)&&/^[a-f0-9]{64}$/.test(a.transport_sha256)
 if(a.license==='CC-BY-2.0')return a.policy_url==='https://creativecommons.org/licenses/by/2.0/'&&/^https:\/\/commons.wikimedia.org\/wiki\/File:/.test(a.page_url)&&/^https:\/\/upload.wikimedia.org\//.test(a.url)
 return false
}
async function read(q:any){const r=await q;if(r.error)throw Error('뉴스 롱폼 저장 정보를 확인하지 못했습니다.');return r.data}
async function active(input:any){const j=await read(db.from('std_news_longform_jobs').select('*').eq('id',input.job_id).eq('lease_token',input.lease_token).maybeSingle());if(!j||j.state!=='running'||j.cancel_requested||Date.parse(j.lease_until)<=Date.now())throw Error('뉴스 롱폼 제작이 취소되었거나 실행 권한이 바뀌었습니다.');return j}
async function reuseNarration(j:any,project:any,doc:any){
 if(!j.settings.reuse_job_id)return null
 const parent=await read(db.from('std_news_longform_jobs').select('id,state,project_id,document,output').eq('id',j.settings.reuse_job_id).eq('owner_email',j.owner_email).single())
 if(parent?.state!=='completed'||parent.document?.script!==doc.script||parent.document.voice_id!==doc.voice_id||parent.document.tts_model_id!==doc.tts_model_id||parent.document.tts_speed!==doc.tts_speed)throw Error('재편집 원본의 확정 대본·성우 연결이 다릅니다.')
 const prior=await read(db.from('std_projects').select('id,project_payload,progress_payload').eq('id',parent.project_id).eq('employee_email',j.owner_email).single())
 if(prior.project_payload?.script!==doc.script||prior.project_payload.voice_id!==doc.voice_id||JSON.stringify((prior.project_payload.subtitles||[]).map((s:any)=>[s.text,s.voice_id]))!==JSON.stringify(doc.subtitles.map((s:any)=>[s.text,s.voice_id])))throw Error('원본 프로젝트의 사용자 수정본을 보존했습니다. 녹음 재사용을 중단합니다.')
 const original=await read(db.from('std_project_assets').select('*').eq('id',prior.progress_payload?.tts_asset_id).eq('project_id',prior.id).eq('asset_type','audio').single())
 const final=await read(db.from('std_project_assets').select('metadata').eq('id',parent.output?.asset_id).eq('project_id',prior.id).eq('asset_type','video').single())
 if(original.metadata?.sha256!==final.metadata?.audio_sha256)throw Error('원본 완성본에서 사용한 녹음과 현재 선택 녹음이 다릅니다.')
 const bytes=await downloadGcsObject({bucket:original.metadata.gcs_bucket,objectPath:original.metadata.gcs_path})
 if(sha(bytes)!==original.metadata.sha256)throw Error('재사용할 실제 녹음 해시가 다릅니다.')
 const h=sha(j.id+'reused-narration'),id=`${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`
 const asset={id,project_id:project.id,asset_type:'audio',status:'uploaded',file_name:'news-reused-narration.mp3',mime_type:original.mime_type,file_size:bytes.length,metadata:{...original.metadata,reused_from_project:prior.id,reused_from_asset:original.id,reused_for_news_job:j.id}}
 await active({job_id:j.id,lease_token:j.lease_token})
 await read(db.from('std_project_assets').upsert(asset,{onConflict:'id'}))
 const timeline=asset.metadata.subtitle_timeline
 if(!Array.isArray(timeline)||timeline.length!==doc.subtitles.length||timeline.some((s:any,i:number)=>s.text!==doc.subtitles[i].text))throw Error('재사용 녹음의 실제 발화 시계가 다릅니다.')
 const changed=await read(db.from('std_projects').update({progress_payload:{...project.progress_payload,tts_asset_id:id},project_payload:{...project.project_payload,subtitles:doc.subtitles.map((s:any,i:number)=>({...s,start:timeline[i].start,end:timeline[i].end}))}}).eq('id',project.id).eq('employee_email',j.owner_email).eq('updated_at',project.updated_at).select('id').maybeSingle())
 if(!changed)throw Error('재편집 프로젝트가 변경되어 사용자 수정본을 보존했습니다.')
 return asset
}
function documentFor(j:any){
 const p=j.plan,voice=j.settings.voice_id||'FGY2WhTYpPnrIDTdsKH5'
 if(!p||!Array.isArray(p.scenes)||p.scenes.length<6||p.scenes.length>180)throw Error('근거 검토를 마친 뉴스 대본이 필요합니다.')
 const scenes=p.scenes.map((s:any,i:number)=>({chapter:s.chapter,scene_number:i+1,scene_id:`news-${i+1}`,title:s.headline,scene_text:s.text,visual_action:s.points.join(' / '),spoken_blocks:[{kind:'narration',text:s.text}],news_graphic:{kind:s.graphic,points:s.points,...(j.settings.edit_profile==='explainer_news_v1'?{caption_text:newsCaptionText(s.text),infographic:s.infographic||null}:{})},citations:s.citations,footage_source_id:s.footage_source_id}))
 const subtitles=scenes.map((s:any,i:number)=>({id:i+1,index:i,scene_number:i+1,scene_index:i,text:s.scene_text,...(j.settings.edit_profile==='explainer_news_v1'?{display_text:newsCaptionText(s.scene_text)}:{}),start:i*5,end:(i+1)*5,voice_id:voice,dialogue_kind:'narration'})),format={version:1,mode:'longform',aspect_ratio:'16:9'}
 return {title:p.title,script:scenes.map((s:any)=>s.scene_text).join('\n'),subtitles,voice_id:voice,tts_speed:1,tts_model_id:'eleven_multilingual_v2',strict_content_identity:true,news_longform:{job_id:j.id,settings_hash:j.settings_hash,as_of:j.settings.as_of},render_settings:{output_format:format,subtitle_font_family:j.settings.language==='ja'?'Noto Sans JP':'Noto Sans KR',subtitle_font_size:j.settings.font_scale===1.5?'6':'4',subtitle_pos_y:j.settings.font_scale===1.5?13:10},structure:{language:j.settings.language,scenes,output_format:format,news_longform:{version:1,target_seconds:j.settings.target_seconds}},quality_notes:p.quality_notes}
}
export async function newsLongformMedia(input:any){
 let j=await active(input)
 if(input.action==='register'){
  if(j.settings?.contract!=='news_longform/v1')throw Error('뉴스 롱폼 제작 계약을 확인하세요.');const document=documentFor(j),project=await read(db.rpc('std_news_longform_register',{p_id:j.id,p_lease:j.lease_token,p_evidence:input.evidence_sha256,p_document:document}));return {project_id:project}
 }
 if(!j.project_id||!j.document)throw Error('뉴스 프로젝트 연결을 확인하세요.')
 const project=await read(db.from('std_projects').select('*').eq('id',j.project_id).eq('employee_email',j.owner_email).single()),doc=j.document,payload=project.project_payload
 if(project.submitted_at||!['claimed','in_progress'].includes(project.status)||payload?.script!==doc.script||payload.voice_id!==doc.voice_id||payload.tts_speed!==doc.tts_speed||payload.tts_model_id!==doc.tts_model_id||JSON.stringify(payload.render_settings)!==JSON.stringify(doc.render_settings)||JSON.stringify((payload.subtitles||[]).map((s:any)=>[s.text,s.voice_id]))!==JSON.stringify(doc.subtitles.map((s:any)=>[s.text,s.voice_id])))throw Error('웹 대본·성우·화면 설정이 변경되었습니다. 사용자 수정본을 보존했습니다.')
 const scenes=await read(db.from('std_project_scenes').select('scene_number,scene_text,metadata').eq('project_id',project.id).order('scene_number').limit(181))
 if(scenes.length!==doc.structure.scenes.length||scenes.some((s:any,i:number)=>s.scene_text!==doc.structure.scenes[i].scene_text||JSON.stringify(s.metadata?.citations)!==JSON.stringify(doc.structure.scenes[i].citations)||JSON.stringify(s.metadata?.news_graphic)!==JSON.stringify(doc.structure.scenes[i].news_graphic)))throw Error('웹 뉴스 장면·근거·그래픽이 변경되었습니다. 수정본을 보존했습니다.')
 if(input.action==='voice'){
  let asset=project.progress_payload?.tts_asset_id?await read(db.from('std_project_assets').select('*').eq('id',project.progress_payload.tts_asset_id).eq('project_id',project.id).eq('asset_type','audio').in('status',['uploaded','assigned']).maybeSingle()):null
  if(!asset&&j.settings.reuse_job_id)asset=await reuseNarration(j,project,doc)
  if(!asset){const response=await runTts({provider:'elevenlabs',model_id:doc.tts_model_id,voice_id:doc.voice_id,speed:1,voice_segments:doc.subtitles.map((s:any)=>({text:s.text,voice_id:s.voice_id})),preserve_existing_audio:true,spoken_gap_seconds:.17,news_longform_job:j.id,news_longform_lease:j.lease_token},{requester:{email:j.owner_email,user:{id:project.user_id}}},project,true),result=await response.json();if(!response.ok||!result.asset?.id)throw Error('뉴스 내레이션 생성·저장을 확인하지 못했습니다. 보관 녹음을 보존합니다.');asset=await read(db.from('std_project_assets').select('*').eq('id',result.asset.id).eq('project_id',project.id).single())}
  await active(input);const timeline=asset.metadata?.subtitle_timeline
  if(!Array.isArray(timeline)||timeline.length!==doc.subtitles.length||timeline.some((s:any,i:number)=>s.text!==doc.subtitles[i].text)||!asset.metadata?.gcs_path)throw Error('실제 뉴스 녹음·발화 시계가 대본과 다릅니다.')
  const bytes=await downloadGcsObject({bucket:asset.metadata.gcs_bucket,objectPath:asset.metadata.gcs_path});if(sha(bytes)!==asset.metadata.sha256)throw Error('저장된 뉴스 음원 해시가 다릅니다.')
  return {project_id:project.id,asset_id:asset.id,audio_sha256:sha(bytes),timeline,audio_url:await createGcsSignedReadUrl({bucket:asset.metadata.gcs_bucket,objectPath:asset.metadata.gcs_path,expiresInMinutes:30}),evidence_sha256:j.evidence_hash,settings_hash:j.settings_hash}
 }
 if(input.action==='visual_edit'){
  if(j.settings.automation!=='news_auto_v1')throw Error('뉴스 전체 자동 제작의 재검수 요청을 확인하세요.')
  const selected=await read(db.from('std_project_assets').select('metadata').eq('project_id',project.id).eq('id',project.progress_payload.tts_asset_id).single()),edit=input.edit,review=input.review
  if(review?.method!=='actual_selected_frames/v1'||review.usable!==true||!Array.isArray(review.bad_shots)||review.bad_shots.length||!Number.isInteger(review.sample_count)||review.sample_count<1||!/^[a-f0-9]{64}$/.test(review.sample_manifest_hash||'')||review.audio_sha256!==selected.metadata.sha256||!Array.isArray(edit)||edit.length!==j.plan.scenes.length)throw Error('실제 녹음과 컷별 표본 검토가 필요합니다.')
  for(let i=0;i<edit.length;i++){
   const s=edit[i];if(s.scene!==i+1||!Array.isArray(s.shots)||s.shots.length<1||s.shots.length>(j.settings.presentation==='motion_overlay_v1'?12:5))throw Error('자동 재편집의 장면 구성을 확인하세요.')
   for(const shot of s.shots){const a=j.plan.media_catalog.find((x:any)=>x.id===shot.asset_id);if(!a||!licensed(a,j.sources)||a.sampled_review?.usable!==true||!Number.isFinite(shot.start)||shot.start<0||a.kind==='video'&&!a.sampled_windows?.some((w:any)=>w.start===shot.start)||typeof shot.narration_anchor!=='string'||shot.narration_anchor.length<4||!j.plan.scenes[i].text.includes(shot.narration_anchor)||!shot.composition||!shot.visible_subject)throw Error('확정한 기사·자료 목록 안에서 재편집하세요.')}
  }
  if(j.settings.presentation==='motion_overlay_v1'){
   for(const scene of edit)for(const s of scene.shots)if(s.overlay){const c=j.plan.media_catalog.find((a:any)=>a.id===s.overlay.asset_id);if(!c||!licensed(c,j.sources)||c.sampled_review?.usable!==true)throw Error('실제 검수된 원문 도식만 반투명 정보로 사용하세요.')}
   const selectedAudio=await read(db.from('std_project_assets').select('metadata').eq('project_id',project.id).eq('id',project.progress_payload.tts_asset_id).single());const metrics=newsMotionMetrics(newsMotionEditVisuals(edit,selectedAudio.metadata.subtitle_timeline,review.duration),j.plan.media_catalog,j.plan.scenes,review.duration)
   if(j.plan.analysis?.visual_subject_kind==='naval'&&j.plan.media_catalog.some((a:any)=>a.chart_spec?.kind==='dimensions')&&!metrics.dimension_shots)throw Error('공개 제원을 움직이는 자료영상 위에 연결하세요.')
  }
  const hash=sha(JSON.stringify(canonical(edit)))
  const previous=project.progress_payload.news_visual_edit_asset_id?await read(db.from('std_project_assets').select('id,metadata').eq('project_id',project.id).eq('id',project.progress_payload.news_visual_edit_asset_id).single()):null
  if(previous?.metadata.edit_hash===hash&&previous.metadata.audio_sha256===selected.metadata.sha256)return previous.metadata
  const revision=(Number(previous?.metadata.revision)||0)+1,record={kind:'news_visual_edit',news_longform_job:j.id,evidence_hash:j.evidence_hash,audio_sha256:selected.metadata.sha256,edit_hash:hash,revision,edit,review},data=Buffer.from(JSON.stringify(record)),digest=sha(data),h=sha(j.id+hash+revision),id=`${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`
  const stored=await uploadGcsBuffer({objectPath:`std-projects/${project.id}/news-edits/${digest}.json`,data,contentType:'application/json'})
  if(sha(await downloadGcsObject({bucket:stored.bucket,objectPath:stored.path}))!==digest)throw Error('자동 컷 수정 이력의 저장 해시가 다릅니다.')
  await active(input)
  const existing=await read(db.from('std_project_assets').select('id,metadata').eq('project_id',project.id).eq('id',id).maybeSingle())
  if(!existing)await read(db.from('std_project_assets').insert({id,project_id:project.id,asset_type:'other',status:'uploaded',file_name:`news-visual-edit-${revision}.json`,mime_type:'application/json',file_size:data.length,metadata:{...record,sha256:digest,storage_provider:'gcs',gcs_bucket:stored.bucket,gcs_path:stored.path}}))
  else if(existing.metadata.sha256!==digest)throw Error('보관한 컷 수정 이력이 변경되었습니다.')
  const saved=await read(db.from('std_projects').update({progress_payload:{...project.progress_payload,news_visual_edit_asset_id:id}}).eq('id',project.id).eq('employee_email',j.owner_email).eq('updated_at',project.updated_at).select('id').maybeSingle())
  if(!saved)throw Error('뉴스 프로젝트 수정본을 보존하고 컷 후보 저장을 중단했습니다.')
  return record
 }
 if(input.action==='music'){
  if(j.settings.automation!=='news_auto_v1'||j.settings.music!=='elevenlabs')throw Error('뉴스 배경음악 설정을 확인하세요.')
  const selected=await read(db.from('std_project_assets').select('metadata').eq('project_id',project.id).eq('id',project.progress_payload.tts_asset_id).single())
  if(selected.metadata.sha256!==input.audio_sha256||!Number.isFinite(selected.metadata.subtitle_timeline?.at(-1)?.end)||!Number.isFinite(input.duration)||Math.abs(selected.metadata.subtitle_timeline.at(-1).end-input.duration)>.2)throw Error('배경음악과 실제 뉴스 녹음의 연결이 다릅니다.')
  if(input.reuse_parent===true){
   if(!j.settings.reuse_job_id)throw Error('배경음악 재사용 원본을 확인하세요.')
   const parent=await read(db.from('std_news_longform_jobs').select('id,state,project_id,output').eq('id',j.settings.reuse_job_id).eq('owner_email',j.owner_email).single())
   if(parent?.state!=='completed')throw Error('완성된 원본의 음악만 재사용하세요.')
   const parentProject=await read(db.from('std_projects').select('id').eq('id',parent.project_id).eq('employee_email',j.owner_email).single())
   const final=await read(db.from('std_project_assets').select('metadata').eq('project_id',parentProject.id).eq('id',parent.output.asset_id).eq('asset_type','video').single())
   if(final.metadata.audio_sha256!==input.audio_sha256||!final.metadata.sound_mix?.music_asset_id)throw Error('원본 영상의 실제 음성·음악 연결이 다릅니다.')
   const original=await read(db.from('std_project_assets').select('*').eq('project_id',parentProject.id).eq('id',final.metadata.sound_mix.music_asset_id).single())
   if(original.metadata?.kind!=='news_generated_bgm'||original.metadata.provider!=='elevenlabs'||original.metadata.sha256!==final.metadata.sound_mix.music_sha256)throw Error('원본에 사용된 ElevenLabs 음악을 확인하세요.')
   const bytes=await downloadGcsObject({bucket:original.metadata.gcs_bucket,objectPath:original.metadata.gcs_path});if(sha(bytes)!==original.metadata.sha256)throw Error('재사용할 실제 음악 해시가 다릅니다.')
   await active(input);const binding=sha(j.id+input.audio_sha256+original.id+original.metadata.sha256),h=sha(j.id+'reused-bgm'+binding),id=`${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`
   let asset=project.progress_payload.news_bgm_asset_id?await read(db.from('std_project_assets').select('*').eq('project_id',project.id).eq('id',project.progress_payload.news_bgm_asset_id).single()):null
   if(asset&&(asset.id!==id||asset.metadata.binding!==binding))throw Error('사용자가 선택한 음악을 보존했습니다.')
   if(!asset){
    asset={id,project_id:project.id,asset_type:'other',status:'uploaded',file_name:'news-reused-bgm.mp3',mime_type:original.mime_type,file_size:bytes.length,metadata:{...original.metadata,binding,evidence_sha256:j.evidence_hash,source_audio_sha256:input.audio_sha256,reused_from_project:parentProject.id,reused_from_asset:original.id,reused_for_news_job:j.id}}
    await read(db.from('std_project_assets').upsert(asset,{onConflict:'id'}))
    const changed=await read(db.from('std_projects').update({progress_payload:{...project.progress_payload,news_bgm_asset_id:id}}).eq('id',project.id).eq('employee_email',j.owner_email).eq('updated_at',project.updated_at).select('id').maybeSingle())
    if(!changed)throw Error('프로젝트가 변경되어 원본 음악 후보를 보존했습니다.')
   }
   return {project_id:project.id,asset_id:id,audio_sha256:sha(bytes),duration_seconds:asset.metadata.duration_seconds,binding,reused:true,audio_url:await createGcsSignedReadUrl({bucket:asset.metadata.gcs_bucket,objectPath:asset.metadata.gcs_path,expiresInMinutes:30})}
  }
  const duration=Math.min(600,input.duration),binding=sha(JSON.stringify(canonical({job:j.id,evidence:j.evidence_hash,audio:input.audio_sha256,prompt:input.prompt,duration,provider:'elevenlabs'})))
  let asset=project.progress_payload.news_bgm_asset_id?await read(db.from('std_project_assets').select('*').eq('id',project.progress_payload.news_bgm_asset_id).eq('project_id',project.id).maybeSingle()):null
  if(asset&&asset.metadata?.binding!==binding)throw Error('선택한 뉴스 배경음악이 변경되었습니다.')
  if(!asset){
   const {generateNewsMusic}=await import('./newsGeneratedMusic'),generated=await generateNewsMusic({jobId:j.id,prompt:input.prompt,duration,binding},()=>active(input))
   const stored=await uploadGcsBuffer({objectPath:`std-projects/${project.id}/news-bgm/${generated.record.sha256}.mp3`,data:generated.bytes,contentType:'audio/mpeg'})
   if(sha(await downloadGcsObject({bucket:stored.bucket,objectPath:stored.path}))!==generated.record.sha256)throw Error('뉴스 음악 저장소 재조회 해시가 다릅니다.')
   await active(input);const h=sha(j.id+'bgm'+binding),id=`${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`
   asset={id,project_id:project.id,asset_type:'other',status:'uploaded',file_name:'news-bgm.mp3',mime_type:'audio/mpeg',file_size:generated.bytes.length,metadata:{kind:'news_generated_bgm',audio_role:'bgm',provider:'elevenlabs',model_id:generated.record.model_id,binding,sha256:generated.record.sha256,duration_seconds:duration,source_audio_sha256:input.audio_sha256,evidence_sha256:j.evidence_hash,storage_provider:'gcs',gcs_bucket:stored.bucket,gcs_path:stored.path,prompt:input.prompt}}
   await read(db.from('std_project_assets').upsert(asset,{onConflict:'id'}))
   const saved=await read(db.from('std_projects').update({progress_payload:{...project.progress_payload,news_bgm_asset_id:id}}).eq('id',project.id).eq('employee_email',j.owner_email).eq('updated_at',project.updated_at).select('id').maybeSingle())
   if(!saved)throw Error('뉴스 프로젝트가 변경되어 음악 후보를 보존했습니다.')
  }
  return {project_id:project.id,asset_id:asset.id,audio_sha256:asset.metadata.sha256,duration_seconds:asset.metadata.duration_seconds,binding,audio_url:await createGcsSignedReadUrl({bucket:asset.metadata.gcs_bucket,objectPath:asset.metadata.gcs_path,expiresInMinutes:30})}
 }
 if(input.action!=='finish')throw Error('뉴스 롱폼 미디어 요청을 확인하세요.')
 const r=input.receipt,bytes=fs.readFileSync(r.file)
 if(r.full_decode_passed!==true||r.audio_preserved!==true||sha(bytes)!==r.sha256||r.evidence_sha256!==j.evidence_hash||r.settings_hash!==j.settings_hash||!Array.isArray(r.quality_notes)||!Array.isArray(r.visuals)||r.visuals.length!==doc.structure.scenes.length)throw Error('뉴스 출력 파일·자료·설정 검증을 확인하세요.')
 const audio=await read(db.from('std_project_assets').select('metadata').eq('id',project.progress_payload.tts_asset_id).eq('project_id',project.id).single())
 if(audio.metadata.sha256!==r.audio_sha256)throw Error('선택한 뉴스 녹음이 변경되었습니다.')
 let autoEdit:any=null
 if(j.settings.automation==='news_auto_v1'){
  const selected=await read(db.from('std_project_assets').select('metadata').eq('project_id',project.id).eq('id',project.progress_payload.news_visual_edit_asset_id).single());autoEdit=selected?.metadata
  if(autoEdit?.kind!=='news_visual_edit'||autoEdit.news_longform_job!==j.id||autoEdit.evidence_hash!==j.evidence_hash||autoEdit.audio_sha256!==r.audio_sha256||autoEdit.edit_hash!==r.visual_edit_hash||autoEdit.review?.usable!==true||r.automation_review?.method!=='actual_selected_frames/v1'||r.automation_review.usable!==true||!Array.isArray(r.automation_review.bad_shots)||r.automation_review.bad_shots.length||r.automation_review.audio_sha256!==r.audio_sha256||r.automation_review.full_decode_passed!==true||r.automation_review.output_sha256!==r.sha256)throw Error('실제 녹음·자동 재검수·최종 출력의 연결을 확인하세요.')
 }
 if(j.settings.music==='elevenlabs'){
  const music=await read(db.from('std_project_assets').select('metadata').eq('project_id',project.id).eq('id',project.progress_payload.news_bgm_asset_id).single()),mix=r.sound_mix
  if(music.metadata?.kind!=='news_generated_bgm'||music.metadata.provider!=='elevenlabs'||mix?.music_asset_id!==project.progress_payload.news_bgm_asset_id||mix.music_sha256!==music.metadata.sha256||mix.narration_sha256!==r.audio_sha256||mix.full_decode_passed!==true||!Number.isFinite(mix.reference_correlation)||mix.reference_correlation<.97||!/^[a-f0-9]{64}$/.test(mix.full_mix_sha256||''))throw Error('ElevenLabs 음악과 최종 믹싱 검증을 확인하세요.')
 }
 const info=foreignMp4Info(bytes,'landscape');if(info.duration_seconds>5400||Math.abs(info.duration_seconds-r.duration)>.15)throw Error('뉴스 최종 영상의 실제 길이를 확인하세요.')
 if(info.duration_seconds<j.settings.target_seconds*.9||info.duration_seconds>j.settings.target_seconds*1.1)throw Error('실제 녹음 길이가 목표 분량의 허용 범위(±10%)를 벗어났습니다. 녹음·출력 후보를 보존했으니 기사 근거와 분량을 확인하세요.')
 for(const v of r.visuals){
  if(!['graphic','public_video','licensed_media'].includes(v.kind))throw Error('뉴스 화면 유형을 확인하세요.')
  if(j.settings.visual_mode==='media_first'&&v.kind!=='licensed_media')throw Error('자료화면 우선 제작을 설명 카드로 대체할 수 없습니다.')
  if(v.kind==='licensed_media'){
   if(j.settings.visual_mode!=='media_first'||!Array.isArray(v.shots)||v.shots.length<(['smooth_news_v1','subject_news_v1','explainer_news_v1'].includes(j.settings.edit_profile)?1:3)||v.shots.length>(j.settings.presentation==='motion_overlay_v1'?12:5)||Math.abs(v.shots.reduce((n:number,s:any)=>n+s.duration,0)-v.duration)>.05)throw Error('실제 자료화면의 편집 구간을 확인하세요.')
   for(const s of v.shots){const a=j.plan.media_catalog?.find((x:any)=>x.id===s.asset_id);if(!a||a.sampled_review?.usable!==true||a.full_decode_passed!==true||a.sha256!==s.source_sha256||a.credit!==s.credit||a.license!==s.license||a.kind!==s.kind||a.source_id!==s.source_id||!licensed(a,j.sources)||!/^[a-f0-9]{64}$/.test(a.policy_sha256)||!/^[a-f0-9]{64}$/.test(a.page_sha256)||s.start<0||s.duration<=0||s.duration>(['smooth_news_v1','subject_news_v1','explainer_news_v1'].includes(j.settings.edit_profile)?16:12)||s.kind==='video'&&s.start+s.duration+(s.transition_handle||0)>a.duration+.05||s.kind==='image'&&s.start!==0||Array.isArray(a.sampled_windows)&&!a.sampled_windows.some((w:any)=>w.start===s.start&&s.start+s.duration+(s.transition_handle||0)<=w.end+.02))throw Error('자료화면의 실제 원본·검토·이용 근거가 다릅니다.')}
  }
  if(v.kind==='public_video'){const source=j.sources.find((s:any)=>s.id===v.source_id);if(j.settings.visual_mode==='graphics'||!source||!['KOGL-0','KOGL-1'].includes(source.license)||source.license!==v.license||!source.license_evidence||!/^[a-f0-9]{64}$/.test(v.source_sha256))throw Error('공공영상의 실제 이용 근거를 확인하세요.')}
 }
 if(['smooth_news_v1','subject_news_v1','explainer_news_v1'].includes(j.settings.edit_profile)){
  if(r.fps!==30||r.font_scale!==j.settings.font_scale||r.edit_profile!==j.settings.edit_profile||r.transition_seconds!==.3)throw Error('뉴스 편집·글자·프레임 설정이 다릅니다.')
  const seen=new Map<string,any[]>();let previous=''
  for(const s of r.visuals.flatMap((v:any)=>v.shots||[])){
   const key=s.source_sha256,start=s.start
   const prior=seen.get(key)||[]
   if(!['subject_news_v1','explainer_news_v1'].includes(j.settings.edit_profile)&&s.asset_id===previous||s.kind==='image'&&prior.length||s.kind==='video'&&prior.some(p=>start<p.start+p.duration+(p.transition_handle||0)&&start+s.duration+(s.transition_handle||0)>p.start))throw Error('동일 자료화면 구간이 반복됩니다.')
   prior.push({...s,start});seen.set(key,prior);previous=s.asset_id
  }
 }
 if(['subject_news_v1','explainer_news_v1'].includes(j.settings.edit_profile)){
  for(let i=0;i<r.visuals.length;i++){
   const shots=r.visuals[i].shots,selected=(autoEdit?.edit||j.plan.visual_edit)?.[i]?.shots
   if(!Array.isArray(selected)||shots.length!==selected.length)throw Error('확정한 기사·자료화면 연결이 다릅니다.')
   const text=doc.structure.scenes[i].scene_text
   for(let n=0;n<shots.length;n++){
    const s=shots[n],chosen=selected[n]
    if(!(j.settings.edit_profile==='explainer_news_v1'?['direct_subject','same_subject_archive','data_explanation','comparison_subject']:['direct_subject','same_subject_archive']).includes(s.relation)||typeof s.narration_anchor!=='string'||s.narration_anchor.length<4||!text.includes(s.narration_anchor)||!s.visible_subject||!s.composition||['asset_id','start','relation','narration_anchor','visible_subject','composition'].some(k=>s[k]!==chosen[k]))throw Error('각 자료 컷은 실제 보도 대상·행동을 보여주어야 합니다.')
    if(j.settings.presentation==='motion_overlay_v1'&&!sameMotionOverlay(s.overlay,chosen.overlay))throw Error('선택한 반투명 정보·측정 위치가 출력과 다릅니다.')
   }
  }
 }
 if(j.settings.presentation==='motion_overlay_v1'){
  if(r.presentation!==j.settings.presentation||r.pacing?.version!==j.settings.presentation)throw Error('움직이는 배경·정보 오버레이 검증이 필요합니다.')
  for(const scene of r.visuals)for(const s of scene.shots)if(s.overlay){const c=j.plan.media_catalog.find((a:any)=>a.id===s.overlay.asset_id);if(!c||!licensed(c,j.sources)||c.sampled_review?.usable!==true)throw Error('정보 오버레이의 실제 근거·검토 연결이 다릅니다.')}
  const metrics=newsMotionMetrics(r.visuals,j.plan.media_catalog,j.plan.scenes,info.duration_seconds)
  if(j.plan.analysis?.visual_subject_kind==='naval'&&j.plan.media_catalog.some((a:any)=>a.chart_spec?.kind==='dimensions')&&!metrics.dimension_shots)throw Error('공개 제원을 움직이는 자료영상 위에 연결하세요.')
  for(const key of ['video_seconds','photo_seconds','overlay_seconds','ceremony_seconds'])if(Math.abs(Number(metrics[key as keyof typeof metrics])-r.pacing[key])>.05)throw Error('출력의 실제 동영상·정보 노출 시간 검증이 다릅니다.')
 }else if(j.settings.edit_profile==='explainer_news_v1'){
  const all=r.visuals.flatMap((v:any)=>v.shots),catalog=new Map<string,any>((j.plan.media_catalog||[]).map((a:any)=>[a.id,a])),graphics=all.filter((s:any)=>catalog.get(s.asset_id)?.authorship==='source_bound_infographic/v1'),ceremony=all.filter((s:any)=>catalog.get(s.asset_id)?.coverage==='ceremony'),seconds=graphics.reduce((n:number,s:any)=>n+s.duration,0)
  const naval=j.plan.analysis?.visual_subject_kind!=='general'
  if(seconds/info.duration_seconds<.25||seconds/info.duration_seconds>.60||ceremony.reduce((n:number,s:any)=>n+s.duration,0)/info.duration_seconds>.1001||!all.some((s:any)=>naval?catalog.get(s.asset_id)?.coverage==='underway':catalog.get(s.asset_id)?.authorship!=='source_bound_infographic/v1'))throw Error('실제 대상 화면과 원문 데이터 인포그래픽을 교차해 구성하세요.')
  for(let i=0;i<r.visuals.length;i++)for(const s of r.visuals[i].shots){const a=catalog.get(s.asset_id);if((a?.authorship==='source_bound_infographic/v1')!==(s.relation==='data_explanation')||a?.chart_scene&&a.chart_scene!==i+1)throw Error('설명과 실제 그래프 연결이 다릅니다.')}
 }
 const stored=await uploadGcsBuffer({objectPath:`std-projects/${project.id}/news-longform/${r.sha256}.mp4`,data:bytes,contentType:'video/mp4'})
 if(sha(await downloadGcsObject({bucket:stored.bucket,objectPath:stored.path}))!==r.sha256)throw Error('저장된 뉴스 MP4 재조회 해시가 다릅니다.')
 j=await active(input)
 const h=sha(j.id+r.sha256),id=`${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`
 const shots=r.visuals.flatMap((v:any)=>v.shots||[])
 const originals=new Set((j.plan.media_catalog||[]).filter((a:any)=>a.authorship==='source_bound_infographic/v1').map((a:any)=>a.id))
 const output={infographic_shots:shots.filter((s:any)=>originals.has(s.asset_id)).length,infographic_seconds:shots.filter((s:any)=>originals.has(s.asset_id)).reduce((n:number,s:any)=>n+s.duration,0),fps:r.fps||24,font_scale:r.font_scale||1,voice_id:doc.voice_id,edit_profile:r.edit_profile||'legacy',project_id:project.id,asset_id:id,title:project.title,duration:info.duration_seconds,public_video_scenes:r.visuals.filter((v:any)=>v.kind==='public_video').length,graphic_scenes:r.visuals.filter((v:any)=>v.kind==='graphic').length,media_scenes:r.visuals.filter((v:any)=>v.kind==='licensed_media').length,video_shots:shots.filter((s:any)=>s.kind==='video'&&!originals.has(s.asset_id)).length,photo_shots:shots.filter((s:any)=>s.kind==='image').length,media_credits:(j.plan.media_catalog||[]).map(({id,credit,page_url,policy_url,license}:any)=>({id,credit,page_url,policy_url,license})),sources:j.sources.map((s:any)=>({id:s.id,url:s.url,title:s.title,published_at:s.published_at,license:s.license}))}
 const metadata={kind:'news_longform_final',news_longform_job:j.id,evidence_sha256:j.evidence_hash,settings_hash:j.settings_hash,audio_sha256:r.audio_sha256,sha256:r.sha256,full_decode_passed:true,fps:r.fps||24,font_scale:r.font_scale||1,voice_id:doc.voice_id,edit_profile:r.edit_profile||'legacy',duration_seconds:info.duration_seconds,width:info.width,height:info.height,storage_provider:'gcs',gcs_bucket:stored.bucket,gcs_path:stored.path,visuals:r.visuals,sources:output.sources,review:{method:'source_claim_review_and_recording_clock',perceptual_audio_review:'not_performed',quality_notes:r.quality_notes}}
 Object.assign(output,{automation:j.settings.automation||null,music:j.settings.music,music_asset_id:project.progress_payload.news_bgm_asset_id||null,visual_edit_revision:autoEdit?.revision||null})
 if(j.settings.presentation==='motion_overlay_v1')Object.assign(output,{presentation:j.settings.presentation,pacing:r.pacing,infographic_shots:shots.filter((s:any)=>s.overlay).length,infographic_seconds:shots.reduce((sum:number,s:any)=>sum+(s.overlay?.duration||0),0)})
 Object.assign(metadata,{sound_mix:r.sound_mix||null,automation_review:r.automation_review||null,visual_edit_hash:autoEdit?.edit_hash||null})
 Object.assign(metadata,{presentation:j.settings.presentation||null,pacing:r.pacing||null})
 const ok=await read(db.rpc('std_news_longform_commit',{p_id:j.id,p_lease:j.lease_token,p_project_revision:project.updated_at,p_asset:{id,asset_type:'video',file_name:'news-longform.mp4',mime_type:'video/mp4',file_size:bytes.length,metadata},p_output:output}))
 if(ok!==true)throw Error('저장 중 뉴스 작업 또는 웹 프로젝트가 변경되었습니다. 출력 후보를 보존했습니다.')
 return output
}
