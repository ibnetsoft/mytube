const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs');
const {blenderSettings,publicBlenderJob}=load('lib/stdBlenderScenePolicy.ts');
test('Story uses recorded lines, scene-local frames and trusted neighbours',()=>{
 const {storySource,blenderClock}=load('lib/stdBlenderScenePolicy.ts');
 const scenes=[{scene_number:1,scene_text:'before'},{scene_number:4,scene_text:'stale'},{scene_number:6,scene_text:'after'}];
 const clock=blenderClock(2,23,24,true);
 const source=storySource({project_payload:{subtitles:[{scene:4},{sceneNumber:4}]}},scenes,1,
    {metadata:{subtitle_timeline:[{text:'start',start:2.5,end:3},{text:'stop',start:9,end:23}]}},clock,'slow');
 assert.deepEqual(source.lines.map(l=>[l.start,l.end]),[[13,24],[169,504]]);
 assert.equal(source.current,'start stop');assert.equal(source.previous,'before');assert.equal(source.next,'after');
 const body={template:'script_3d',director:true,story:{current:'forged'},python:'run'};
 assert.deepEqual(blenderSettings(body,source),{template:'script_3d',director:true,title:'start stop',story:source});
 assert.throws(()=>blenderSettings(body));assert.throws(()=>blenderSettings({...body,director:false},source));
 assert.throws(()=>blenderClock(0,61,24,true));assert.throws(()=>blenderClock(0,21));
 assert.equal(blenderClock(0,60,24,true).frames,1440);
});
const settings={template:'bar_chart',title:'실제 수치',facts:'공급한 자료',motion:'hold',bars:[{label:'A',value:10},{label:'B',value:20}]};
test('Blender contract preserves exact values and refuses executable settings',()=>{
 assert.deepEqual(blenderSettings({...settings,python:'print(1)',director:true}),{...settings,director:true});
 for(const invalid of [{...settings,template:'python'},{...settings,bars:[{label:'A',value:Infinity},{label:'B',value:1}]},{...settings,bars:[{label:'A',value:0},{label:'B',value:0}]},{...settings,motion:'orbit'},{...settings,title:'x'.repeat(61)}])assert.throws(()=>blenderSettings(invalid));
});
test('Public job never exposes source paths, owner or lease',()=>{
 const p=publicBlenderJob({id:'j',project_id:'p',scene_number:1,status:'needs_review',owner_email:'private',lease_token:'secret',input:{source:{path:'private'},settings:{title:'Title'}},result:{sha256:'sha',gcs_path:'private'}});
 assert.equal(p.file_url,'/api/std/projects/p/assets/file?assetId=j');assert.equal(JSON.stringify(p).includes('private'),false);assert.equal(p.selected,false);
});
test('Only an explicitly selected reviewed Blender video overrides a still',()=>{
 const {resolveSceneMedia}=load('lib/stdSceneMedia.ts'),p={id:'p',project_payload:{}},scene={scene_number:1,metadata:{video_asset_id:'v'}};
 const common={project_id:'p',scene_number:1,status:'uploaded',metadata:{storage_provider:'gcs',gcs_bucket:'b',gcs_path:'p'}};
 const image={...common,id:'i',asset_type:'image'},video={...common,id:'v',asset_type:'video',metadata:{...common.metadata,kind:'blender_scene_video',visual_review:'owner_reviewed'}};
 assert.equal(resolveSceneMedia(p,scene,[image,video]).id,'v');
 assert.notEqual(resolveSceneMedia(p,scene,[image,{...video,asset_type:'other'}])?.id,'v');
});
