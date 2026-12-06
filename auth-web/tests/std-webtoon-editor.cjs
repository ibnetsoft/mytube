const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs');
const {isWebtoonDirectionProject}=load('auth-web/lib/stdWebtoonEditor.ts'),{isWuxiaMovingtoon}=load('auth-web/lib/stdWuxiaPresentation.ts');
const h=load('auth-web/lib/stdSceneCuts.ts');const hash='a'.repeat(64),image='b'.repeat(64);
test('shared webtoon editor does not change the fantasy project into a wuxia renderer',()=>{
 const p={category_name:'웹툰',scene_ae_editing:true,project_payload:{direction_editor_profile:'webtoon/v1',structure:{scenes:[]}}};
 assert(isWebtoonDirectionProject(p));assert(!isWuxiaMovingtoon(p));assert(isWebtoonDirectionProject({project_payload:{image_style:'wuxia_webtoon'}}));
 assert(!isWebtoonDirectionProject({project_payload:{image_style:'realistic'}}));
});
test('ordinary scene cuts bind to current video, image and editor clock with replacement protection',()=>{
 const p={id:'p',project_payload:{}},assets=[{id:'v',project_id:'p',scene_number:1,asset_type:'video',status:'uploaded',created_at:'2026-12-03',metadata:{sha256:hash,duration_seconds:5}},{id:'i',project_id:'p',scene_number:1,asset_type:'image',status:'uploaded',metadata:{sha256:image}}];
 const src=h.sceneVideoCutSource(p,1,assets,4);assert.equal(src.asset_id,'v');assert.equal(src.play_seconds,4);
 p.project_payload.scene_cut_index={contract:'scene_cut_index/v1',scenes:[{scene_number:1,source_kind:'video_asset',fps:24,clip_asset_id:'v',clip_sha256:hash,source_state_sha256:image,reviewed_source_sha256:hash,review_status:'reviewed_actual_frames',duration_frames:96,editor_duration_seconds:4,source_window:{source_in_seconds:0,play_seconds:4,start_offset_seconds:0,duration_seconds:5},cuts:[{id:'c',title:'현재 구도',start_frame:0,end_frame:96}]}]};
 assert.equal(h.sceneCutView(p,1,4,src).cuts.length,1);
 for(const replaced of [{...src,asset_id:'new'}, {...src,source_state_sha256:'c'.repeat(64)},null])assert(h.sceneCutView(p,1,4,replaced).stale);
 assert.equal(h.sceneVideoCutSource(p,1,[...assets,{...assets[0],id:'new',created_at:'2026-12-04'}],4).asset_id,'new');
 assert.equal(h.sceneVideoCutSource(p,1,assets,4,'missing-ae-job'),null);
 assert.equal(h.sceneVideoCutSource({id:'other'},1,assets,4),null);
 const rows=[{id:'spoken',dialogue_kind:'dialogue',text:'여긴 그대로군.',start_num:20,end_num:22},{id:'narration',dialogue_kind:'narration',text:'그가 돌아왔다.',start_num:22,end_num:24},{id:'next',dialogue_kind:'dialogue',text:'다음 씬',start_num:24,end_num:25}];
 assert.deepEqual(h.sceneCutDialogue(p.project_payload.scene_cut_index.scenes[0].cuts[0],rows,20,24).map(r=>r.id),['spoken','narration']);
});
