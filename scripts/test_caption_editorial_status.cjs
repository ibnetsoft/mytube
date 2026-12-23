const assert=require('node:assert/strict'),rt=require('./std_web_runtime.cjs');
const {isCaptionOnlyShoppingEditorial,hasReadyCaptionOnlyShoppingEditorial,editorialTimeRange}=rt.load('stdShoppingEditorial');
const {savedStdOutputStepStatus}=rt.load('stdOutputStepStatus');
const hash='a'.repeat(64),clone=x=>structuredClone(x);
const project={id:'qa-project',project_payload:{narration_mode:'none',strict_content_identity:true,content_identity:{script_sha256:hash},
 render_settings:{output_format:{version:1,mode:'shorts',aspect_ratio:'9:16'}},
 shorts_cover_design:{contract:'shorts-cover/v1',width:1080,height:1920,final_asset_id:'cover'},
 shopping_editorial_revision:{contract:'shopping_editorial/v1',caption_contract:'shopping_caption_ad/v1',revision_id:'edit',render_version:1,
 final_asset_id:'final',narration_mode:'none',duration_seconds:17.4,shots:[{}],subtitles:[{text:'화면 문구',screen_only:true,spoken:false,start_num:0,end_num:17.4}],source_audio_asset_id:null,derived_audio_asset_id:null}},
 progress_payload:{shopping_final_asset_id:'final',latest_render_version:1,narration_required:false,shorts_cover_completed:true}};
const final={id:'final',project_id:'qa-project',asset_type:'video',status:'uploaded',metadata:{kind:'motion_final',gcs_path:'std-projects/qa-project/final.mp4',sha256:hash,
 narration_mode:'none',review:{audio_streams:0,visual_review:'reviewed_actual_output_samples'},editorial_revision_id:'edit',render_version:1,content_identity:{script_sha256:hash}}};
assert.equal(isCaptionOnlyShoppingEditorial(project),true);
assert.equal(hasReadyCaptionOnlyShoppingEditorial(project,[final]),true);
const status=savedStdOutputStepStatus(project,[final]);
assert.equal(editorialTimeRange(project.project_payload.shopping_editorial_revision.subtitles[0]),'0.00–17.40초');
assert.equal(editorialTimeRange({start:1.8,end:4.2}),'1.80–4.20초');
assert.equal(editorialTimeRange({start_time:'4.2',end_time:'6.6'}),'4.20–6.60초');
assert.equal(editorialTimeRange({}),'시간 정보 없음');
assert.equal(editorialTimeRange({start_num:5,end_num:2}),'시간 정보 없음');
assert.equal(status.isTtsDone,true);assert.equal(status.isSubtitlesDone,true);assert.equal(status.isThumbnailDone,true);
assert.equal(hasReadyCaptionOnlyShoppingEditorial(project,[]),false);
for(const mutate of [p=>p.progress_payload.latest_render_version=2,p=>p.progress_payload.shopping_final_asset_id='other',p=>p.progress_payload.script_changed_requires_audio_regeneration=true,p=>p.project_payload.shopping_editorial_revision.source_audio_asset_id='approved-voice',p=>p.project_payload.shopping_editorial_revision.derived_audio_asset_id='excerpt',p=>p.project_payload.shopping_editorial_revision.subtitles=[],p=>p.project_payload.shopping_editorial_revision.subtitles[0].spoken=true,p=>p.project_payload.shopping_editorial_revision.subtitles[0].end_num=20,p=>p.project_payload.content_identity.script_sha256='b'.repeat(64)]){
 const p=clone(project);mutate(p);assert.equal(hasReadyCaptionOnlyShoppingEditorial(p,[final]),false);
 assert.equal(savedStdOutputStepStatus(p,[final]).isTtsDone,false);
}
for(const mutate of [a=>a.project_id='another-owner-project',a=>a.status='failed',a=>a.metadata.review.audio_streams=1,a=>a.metadata.review.visual_review='pending',a=>a.metadata.sha256='',a=>a.metadata.editorial_revision_id='old',a=>a.metadata.render_version=0,a=>delete a.metadata.gcs_path]){
 const a=clone(final);mutate(a);assert.equal(hasReadyCaptionOnlyShoppingEditorial(project,[a]),false);
}
const longform=clone(project);longform.project_payload.render_settings.output_format={version:1,mode:'longform',aspect_ratio:'16:9'};
assert.equal(isCaptionOnlyShoppingEditorial(longform),false);assert.equal(savedStdOutputStepStatus(longform,[final]).isTtsDone,false);
const narrated=clone(project);delete narrated.project_payload.shopping_editorial_revision;narrated.project_payload.narration_mode='voice';
narrated.progress_payload.tts_completed=true;narrated.progress_payload.subtitle_tts_completed=true;
assert.equal(savedStdOutputStepStatus(narrated,[]).isTtsDone,true);assert.equal(savedStdOutputStepStatus(narrated,[]).isSubtitlesDone,true);
narrated.progress_payload.script_changed_requires_audio_regeneration=true;assert.equal(savedStdOutputStepStatus(narrated,[]).isTtsDone,false);
const pending=clone(project);pending.progress_payload.shorts_cover_completed=false;assert.equal(savedStdOutputStepStatus(pending,[final]).isThumbnailDone,false);
console.log('Caption-only saved status: reviewed final, stale/missing/wrong-scope assets, narration and longform regressions passed.');
