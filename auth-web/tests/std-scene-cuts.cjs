const assert=require('node:assert/strict'),path=require('node:path'),test=require('node:test')
const h=require('./load-ts.cjs')(path.resolve('auth-web/lib/stdSceneCuts.ts'))
const hash='a'.repeat(64),state='b'.repeat(64)
const entry=()=>({scene_number:5,fps:24,duration_frames:72,editor_duration_seconds:3,clip_asset_id:'clip',clip_sha256:hash,source_state_sha256:state,reviewed_source_sha256:hash,review_status:'reviewed_actual_frames',cuts:[{id:'c1',title:'관계숏',start_frame:0,end_frame:24},{id:'c2',title:'반응',start_frame:24,end_frame:72}],planned_cuts:[{id:'plan1',title:'계획',start_frame:0,end_frame:80}]})
const window={source_in_seconds:0,play_seconds:3,start_offset_seconds:0,duration_seconds:3}
const project=e=>({project_payload:{scene_cut_index:{contract:'scene_cut_index/v1',fps:24,scenes:[{source_window:window,...e}]},wuxia_state_clips:{'scene-plate-5':{asset_id:'clip',sha256:hash,source_state_sha256:state,...window}}}})
test('current source-bound shot metadata is separate from dialogue rows and edit segments',()=>{
 const p=project(entry());p.project_payload.subtitles=Array.from({length:9},(_,i)=>({id:i}));p.project_payload.source_frame_edl=[1,2,3]
 assert.equal(h.sceneCutView(p,5,3).cuts.length,2);assert.equal(h.sceneCutView(p,5,3).planned.length,1)
 assert.equal(h.sceneCutView({project_payload:{subtitles:p.project_payload.subtitles}},5,3).cuts.length,0)
})
test('replaced video, artwork, timing or unreviewed metadata hides old thumbnails and seeking',()=>{
 for(const patch of [{clip_asset_id:'new'},{clip_sha256:'c'.repeat(64)},{source_state_sha256:'d'.repeat(64)},{source_window:{...window,source_in_seconds:1}},{editor_duration_seconds:4},{editor_duration_seconds:undefined},{cuts:{}},{review_status:'planned'}]){
  const v=h.sceneCutView(project({...entry(),...patch}),5,3);assert(v.stale);assert.equal(v.cuts.length,0);assert.equal(v.planned.length,1)
 }
})
test('gaps, overlap, duplicate IDs and out-of-window thumbnails are rejected',()=>{
 for(const cuts of [[{id:'a',title:'a',start_frame:1,end_frame:72}],[{id:'a',title:'a',start_frame:0,end_frame:30},{id:'a',title:'b',start_frame:30,end_frame:72}],[{id:'a',title:'a',start_frame:0,end_frame:72,thumbnail:{asset_id:'t',sha256:hash,frame:72}}]]){
  assert.equal(h.sceneCutView(project({...entry(),cuts}),5,3).cuts.length,0)
 }
})
test('cut seek and overlapping dialogue use exact current editor time, including a cut inside a line',()=>{
 const rows=[{id:'r1',text:'앞 대사',kind:'dialogue',start_num:20,end_num:21.5,subtitleIndex:8},{id:'r2',text:'다음 대사',kind:'dialogue',start_num:21.5,end_num:23,subtitleIndex:9}],cut=entry().cuts[1]
 assert.deepEqual(h.sceneCutSeek(cut,rows,20,24),{seconds:21,subtitleIndex:8});assert.equal(h.sceneCutDialogue(cut,rows,20,24).length,2)
 const plan={...cut,speech_anchors:[{row_id:'r1',text:'삭제된 대사'}]};assert.equal(h.sceneCutDialogue(plan,rows,20,24,true).length,0)
})
