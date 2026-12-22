const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs');
const {blenderSettings,publicBlenderJob}=load('lib/stdBlenderScenePolicy.ts');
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
