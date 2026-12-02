const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript')
const m={};new Function('exports',ts.transpile(fs.readFileSync('lib/stdSceneRefresh.ts','utf8'),{module:1,target:9}))(m)
test('refresh changes one scene and retains all unrelated edits, media and clips',()=>{
 const first={scene_number:1,scene_text:'keep dialogue',metadata:{edited:true}},second={scene_number:2,scene_text:'local speech',image_url:'old',metadata:{local:true}}
 const before={project:{id:'p',project_payload:{subtitles:[{text:'unsaved'}],wuxia_state_clips:{s1:{id:'keep'},s2:{id:'old'}}}},scenes:[first,second],assets:[{id:'keep',project_id:'p',scene_number:1}]}
 const next=m.mergeSceneRefresh(before,'p',2,{scene:{scene_number:2,video_prompt:'new prompt',metadata:{server:true}},assets:[{id:'clip',project_id:'p',scene_number:2},{id:'foreign',project_id:'q',scene_number:2}],state_ids:['s2'],state_clips:{s2:{id:'new'}}},'blob:new-image','blob:clip')
 assert.equal(next.scenes[0],first);assert.equal(next.scenes[1].scene_text,'local speech');assert.equal(next.scenes[1].video_url,'blob:clip')
 assert.equal(next.project.project_payload.subtitles,before.project.project_payload.subtitles);assert.deepEqual(next.project.project_payload.wuxia_state_clips.s1,{id:'keep'})
 assert.equal(next.assets.some(a=>a.id==='foreign'),false);assert.equal(m.mergeSceneRefresh(before,'q',2,{},'',''),before)
})
