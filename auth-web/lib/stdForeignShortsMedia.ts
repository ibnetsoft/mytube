import {createHash} from 'node:crypto'
import fs from 'node:fs'
import {supabaseAdmin as db} from './supabaseAdmin'
import {runTts} from './stdTtsGenerate'
import {createGcsSignedReadUrl,downloadGcsObject,uploadGcsBuffer} from './gcsStorage'
import {shoppingMp4Info} from './stdShoppingMedia'
import {foreignMp4Info} from './foreignShortsMp4'
import {foreignStyle} from './foreignShorts'
const sha=(data:Buffer|string)=>createHash('sha256').update(data).digest('hex')
async function read(q:any){const r=await q;if(r.error)throw Error('해외 재편집의 저장 정보를 확인하지 못했습니다.');return r.data}
async function active(input:any){
 const j=await read(db.from('std_foreign_shorts_jobs').select('*').eq('id',input.job_id).eq('lease_token',input.lease_token).maybeSingle())
 if(!j||j.state!=='running'||j.cancel_requested||Date.parse(j.lease_until)<=Date.now())throw Error('재편집이 취소되었거나 실행 권한이 바뀌었습니다.')
 if(!j.sources.some((s:any)=>s.id===input.video_id))throw Error('현재 작업의 원본 영상이 아닙니다.')
 return j
}
function documentFor(input:any,job:any){
 const p=input.plan;if(!p||typeof p.title!=='string'||!Array.isArray(p.scenes)||p.scenes.length<1||p.scenes.length>30)throw Error('확정 편집 대본이 필요합니다.')
 const selected=job.settings.contract==='foreign_shorts/v2'?foreignStyle(job.settings):null,narration=selected?.narration!=='off'
 const voice='FGY2WhTYpPnrIDTdsKH5',sourceDuration=Number(input.source_duration),scenes:any[]=[],subtitles:any[]=[];let previous=0,planned=0
 if(!/^[a-f0-9]{64}$/.test(input.source_sha256)||!Number.isFinite(sourceDuration)||sourceDuration<=0||sourceDuration>1800)throw Error('원본 파일·길이를 확인하세요.')
 for(const [i,s] of p.scenes.entries()){
  if(typeof s.text!=='string'||narration&&!s.text.trim()||s.text.length>500||!Number.isFinite(s.source_start)||!Number.isFinite(s.source_end)||s.source_start<previous||s.source_end<=s.source_start||s.source_end>sourceDuration+.05)throw Error('원본 시간과 발화 연결을 확인하세요.')
  previous=s.source_end;const duration=s.source_end-s.source_start
  scenes.push({scene_number:i+1,scene_id:`source-${i+1}`,title:String(s.reason||'원본 구간').slice(0,200),scene_text:s.text||String(s.event||s.reason||'원본 영상 구간'),visual_action:s.event||s.reason||'원본 영상 구간',source_start:s.source_start,source_end:s.source_end,duration_seconds:duration,spoken_blocks:narration?[{kind:'narration',text:s.text}]:[],...(selected?{caption_start:s.caption_start??s.source_start,caption_end:s.caption_end??s.source_end}:{} )})
  subtitles.push({id:i+1,index:i,scene_number:i+1,scene_index:i,text:s.text,start:planned,end:planned+duration,voice_id:voice,dialogue_kind:'narration'});planned+=duration
 }
 const script=scenes.map(s=>s.scene_text).join('\n'),format={version:1,mode:'shorts',aspect_ratio:selected?.layout==='square'?'1:1':'9:16'}
 return {title:p.title.slice(0,200),script,subtitles,voice_id:voice,tts_speed:1,tts_model_id:'eleven_multilingual_v2',strict_content_identity:true,
  render_settings:{output_format:format,subtitle_font_family:job.settings.language==='ja'?'Noto Sans JP':'Noto Sans KR',subtitle_font_size:'8',subtitle_pos_y:20},
  structure:{language:job.settings.language,scenes,output_format:format,shorts_production:{version:1,target_seconds:job.settings.target_seconds,structure:'explain'}},...(selected?{foreign_style:selected}:{}),quality_notes:p.quality_notes||[]}
}
async function projectFor(input:any,j:any){
 const item=await read(db.from('std_foreign_shorts_items').select('*').eq('job_id',j.id).eq('video_id',input.video_id).maybeSingle());if(!item)throw Error('원본에 연결된 프로젝트가 없습니다.')
 const project=await read(db.from('std_projects').select('*').eq('id',item.project_id).eq('employee_email',j.owner_email).single())
 if(!project||project.submitted_at||!['claimed','in_progress'].includes(project.status)||project.project_payload?.script!==item.plan.script)throw Error('웹 프로젝트가 변경되었습니다. 기존 편집 내용을 보존했습니다.')
 const expected=item.plan.subtitles.map((s:any)=>s.text),current=(project.project_payload?.subtitles||[]).map((s:any)=>s.text)
 if(JSON.stringify(expected)!==JSON.stringify(current)||project.project_payload.voice_id!==item.plan.voice_id)throw Error('확정 발화·성우 설정이 변경되었습니다. 자동 교체하지 않았습니다.')
 if(JSON.stringify(project.project_payload.render_settings)!==JSON.stringify(item.plan.render_settings))throw Error('웹 영상·자막 배치가 변경되었습니다. 자동 출력을 보류하고 수정본을 보존했습니다.')
 if(j.settings.contract==='foreign_shorts/v2'&&(JSON.stringify(project.project_payload.foreign_style)!==JSON.stringify(item.plan.foreign_style)||j.settings.narration==='off'&&JSON.stringify(project.project_payload.subtitles)!==JSON.stringify(item.plan.subtitles)))throw Error('웹 스타일·원본 자막 시계가 변경되었습니다. 수정본을 보존했습니다.')
 const scenes=await read(db.from('std_project_scenes').select('scene_number,scene_text,metadata').eq('project_id',project.id).order('scene_number').limit(31))
 if(scenes.length!==item.plan.structure.scenes.length||scenes.some((s:any,i:number)=>s.scene_number!==i+1||s.scene_text!==item.plan.structure.scenes[i].scene_text||s.metadata?.source_start!==item.plan.structure.scenes[i].source_start||s.metadata?.source_end!==item.plan.structure.scenes[i].source_end||j.settings.narration==='off'&&(s.metadata?.caption_start!==item.plan.structure.scenes[i].caption_start||s.metadata?.caption_end!==item.plan.structure.scenes[i].caption_end)))throw Error('웹 씬의 원본 구간·대본이 변경되었습니다. 기존 수정본을 보존했습니다.')
 return {item,project}
}
export async function foreignShortsMedia(input:any){
 const j=await active(input)
 if(input.action==='source_preview'){
  if(j.phase!=='analysis'||j.recommendation?.source_sha256!==input.receipt?.source_sha256)throw Error('분석 원본의 미리보기만 저장할 수 있습니다.')
  return storePreview(input,j,'portrait')
 }
 if(input.action==='register'){
  const document=documentFor(input,j),scriptHash=sha(document.script)
  const id=await read(db.rpc('std_foreign_shorts_register',{p_id:j.id,p_lease:j.lease_token,p_video:input.video_id,p_source_hash:input.source_sha256,p_script_hash:scriptHash,p_document:document}))
  return {project_id:id,script_sha256:scriptHash}
 }
 const {item,project}=await projectFor(input,j)
 if(input.action==='voice'){
  if(j.settings.narration==='off')throw Error('내레이션 없는 편집은 음성을 생성하지 않습니다.')
  let asset=project.progress_payload?.tts_asset_id?await read(db.from('std_project_assets').select('*').eq('id',project.progress_payload.tts_asset_id).eq('project_id',project.id).eq('asset_type','audio').in('status',['uploaded','assigned']).maybeSingle()):null
  if(!asset){
   const body={provider:'elevenlabs',model_id:'eleven_multilingual_v2',voice_id:project.project_payload.voice_id,speed:1,voice_segments:project.project_payload.subtitles.map((s:any)=>({text:s.text,voice_id:s.voice_id})),preserve_existing_audio:true,spoken_gap_seconds:.17,foreign_shorts_job:j.id,foreign_shorts_lease:j.lease_token}
   const response=await runTts(body,{requester:{email:j.owner_email,user:{id:project.user_id}}},project,true)
   const result=await response.json();if(!response.ok||!result.asset?.id)throw Error('내레이션 생성·저장을 확인하지 못했습니다. 기존 녹음은 보존됩니다.')
   asset=await read(db.from('std_project_assets').select('*').eq('id',result.asset.id).eq('project_id',project.id).single())
  }
  await active(input)
  const timeline=asset.metadata?.subtitle_timeline
  if(!Array.isArray(timeline)||timeline.length!==item.plan.subtitles.length||timeline.some((s:any,i:number)=>s.text!==item.plan.subtitles[i].text)||!asset.metadata?.gcs_path)throw Error('실제 녹음·발화 시간축이 확정 대본과 다릅니다.')
  const bytes=await downloadGcsObject({bucket:asset.metadata.gcs_bucket,objectPath:asset.metadata.gcs_path});if(sha(bytes)!==asset.metadata.sha256)throw Error('저장된 음원 해시가 다릅니다.')
  return {project_id:project.id,asset_id:asset.id,audio_sha256:sha(bytes),timeline,audio_url:await createGcsSignedReadUrl({bucket:asset.metadata.gcs_bucket,objectPath:asset.metadata.gcs_path,expiresInMinutes:30}),script_sha256:item.script_hash}
 }
 if(input.action==='preview'||input.action==='finish'){
  if(input.action==='preview'&&j.phase!=='preview'||input.action==='finish'&&j.phase&&j.phase!=='final')throw Error('미리보기 확인과 최종 제작 단계를 확인하세요.')
  if(item.final_asset_id){const prior=await read(db.from('std_project_assets').select('id,metadata').eq('id',item.final_asset_id).eq('project_id',project.id).single());return {video_id:input.video_id,title:project.title,project_id:project.id,asset_id:prior.id,duration:prior.metadata.duration_seconds,quality_notes:prior.metadata.review?.quality_notes||[]}}
  const receipt=input.receipt,bytes=fs.readFileSync(receipt.file)
  if(receipt.full_decode_passed!==true||sha(bytes)!==receipt.sha256||receipt.source_sha256!==item.source_hash||receipt.script_sha256!==item.script_hash||!Array.isArray(receipt.quality_notes)||receipt.audio_preserved!==true)throw Error('출력 파일의 원본·음성·디코드 검증이 필요합니다.')
  const modern=j.settings.contract==='foreign_shorts/v2'
  const info=modern?foreignMp4Info(bytes,j.settings.layout):shoppingMp4Info(bytes);if(info.duration_seconds>181||info.duration_seconds<.25||Math.abs(info.duration_seconds-receipt.duration)>.15)throw Error('최종 쇼츠의 실제 길이를 확인하세요.')
  if(modern&&(receipt.settings_hash!==j.settings_hash||receipt.narration!==j.settings.narration||!/^[a-f0-9]{64}$/.test(receipt.expected_audio_sha256)))throw Error('선택한 소리·화면 구성의 미리보기 지문이 다릅니다.')
  if(j.settings.narration!=='off'){
   const audio=await read(db.from('std_project_assets').select('metadata').eq('id',project.progress_payload.tts_asset_id).eq('project_id',project.id).single())
   if(audio.metadata.sha256!==receipt.audio_sha256)throw Error('선택한 원본 녹음이 바뀌었습니다.')
  }else if(receipt.audio_sha256!==null)throw Error('내레이션 없는 구성의 녹음 연결을 확인하세요.')
  if(input.action==='preview')return storePreview(input,j,j.settings.layout)
  const objectPath=`std-projects/${project.id}/foreign-shorts/${receipt.sha256}.mp4`,stored=await uploadGcsBuffer({objectPath,data:bytes,contentType:'video/mp4'})
  if(sha(await downloadGcsObject({bucket:stored.bucket,objectPath:stored.path}))!==receipt.sha256)throw Error('저장소 MP4 재조회 해시가 다릅니다.')
  await active(input)
  const h=sha(j.id+input.video_id+receipt.sha256),id=`${h.slice(0,8)}-${h.slice(8,12)}-5${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`
  const metadata={kind:'foreign_shorts_final',foreign_shorts_job:j.id,source_video_id:input.video_id,source_sha256:item.source_hash,script_sha256:item.script_hash,audio_sha256:receipt.audio_sha256,sha256:receipt.sha256,full_decode_passed:true,duration_seconds:info.duration_seconds,width:info.width,height:info.height,storage_provider:'gcs',gcs_bucket:stored.bucket,gcs_path:stored.path,review:{method:'source_clock_and_file_checks',perceptual_audio_review:'not_performed',quality_notes:receipt.quality_notes},source_ranges:receipt.source_ranges,...(modern?{narration:j.settings.narration,style:foreignStyle(j.settings),expected_audio_sha256:receipt.expected_audio_sha256}:{} )}
  const ok=await read(db.rpc('std_foreign_shorts_commit',{p_id:j.id,p_lease:j.lease_token,p_video:input.video_id,p_project_revision:project.updated_at,p_asset:{id,asset_type:'video',file_name:'foreign-shorts.mp4',mime_type:'video/mp4',file_size:bytes.length,metadata}}))
  if(ok!==true)throw Error('저장 중 실행 상태 또는 웹 프로젝트가 바뀌었습니다. 출력 후보는 보존했습니다.')
  return {video_id:input.video_id,title:project.title,project_id:project.id,asset_id:id,duration:info.duration_seconds,quality_notes:receipt.quality_notes}
 }
 throw Error('해외 재편집 미디어 요청을 확인하세요.')
}
async function storePreview(input:any,j:any,layout:string){
 const r=input.receipt,bytes=fs.readFileSync(r.file)
 if(r.full_decode_passed!==true||r.audio_preserved!==true||sha(bytes)!==r.sha256||r.settings_hash!==j.settings_hash)throw Error('실제 미리보기 파일·설정 연결을 확인하세요.')
 const info=foreignMp4Info(bytes,layout)
 if(info.duration_seconds>181||Math.abs(info.duration_seconds-r.duration)>.15)throw Error('미리보기 길이를 확인하세요.')
 const stored=await uploadGcsBuffer({objectPath:`foreign-shorts-previews/${j.id}/${r.sha256}.mp4`,data:bytes,contentType:'video/mp4'})
 if(sha(await downloadGcsObject({bucket:stored.bucket,objectPath:stored.path}))!==r.sha256)throw Error('저장된 미리보기 해시가 다릅니다.')
 await active(input)
 return {kind:'style_preview',video_id:input.video_id,sha256:r.sha256,source_sha256:r.source_sha256,settings_hash:j.settings_hash,duration:info.duration_seconds,width:info.width,height:info.height,narration:r.narration,full_decode_passed:true,gcs_bucket:stored.bucket,gcs_path:stored.path}
}
