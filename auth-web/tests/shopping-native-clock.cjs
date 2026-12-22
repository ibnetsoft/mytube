const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const {shoppingNarrationClock}=load('lib/stdShoppingNarrationClock.ts'),{storySceneStarts}=load('lib/stdStoryNarrationClock.ts')
const shot=scene_number=>({scene_number,source_sha256:'a'.repeat(64),source_evidence:'Actual reviewed product',camera:{kind:'push_in'},ai_video:false,...(scene_number===2?{source_video:{reviewed:true,start_seconds:10,end_seconds:11}}:{})})
const project=()=>({project_payload:{shopping_automation:{settings:{source_strategy:'product_originals',source_video_policy:'auto'}},render_settings:{output_format:{version:1,mode:'shorts',aspect_ratio:'9:16'}},subtitles:[{scene_number:1,text:'hook'},{scene_number:3,text:'detail'}],structure:{scenes:[1,2,3].map(scene_number=>({scene_number,target_duration_seconds:scene_number===2?1:5})),shopping_product_visual_plan:{contract:'shopping_product_visual_plan/v1',strategy:'original_video_first',shots:[1,2,3].map(shot)}}}})
test('silent native footage keeps a bounded scene clock instead of collapsing into the spoken gap',()=>{
 const p=project(),c=shoppingNarrationClock(p);assert(c);assert.equal(c.silent[2],22/24)
 const t=[{start:0,end:2},{start:2+c.silent[2],end:7+c.silent[2]}],starts=storySceneStarts(c,t,t[1].end)
 assert.equal(starts[1],2);assert(Math.abs(starts[2]-starts[1]-22/24)<1e-9)
 assert(Math.ceil((starts[2]-starts[1])*24)+1<=24)
})
test('existing longform, legacy shopping, photo-only and fully spoken projects keep their recorded-clock path',()=>{
 for(const change of [p=>p.project_payload.shopping_automation.settings.source_video_policy=undefined,p=>p.project_payload.structure.shopping_product_visual_plan.strategy='product_originals',p=>p.project_payload.render_settings.output_format={version:1,mode:'longform',aspect_ratio:'16:9'},p=>p.project_payload.subtitles.splice(1,0,{scene_number:2,text:'spoken'})]){const p=project();change(p);assert.equal(shoppingNarrationClock(p),undefined)}
})
