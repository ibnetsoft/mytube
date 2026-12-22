const {test}=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs');
const {productVisualPlan,productVideoForScene,productScreenLabels}=load('lib/shoppingProductVisuals.ts'),{shortsSelectedVideoScenes}=load('lib/stdShortsProduction.ts');
const {shortsVideoPromptForScene}=load('lib/stdShortsProduction.ts');
const {validatedShoppingSettings,SHOPPING_AUTOMATION_CONTRACT}=load('lib/stdShoppingSettings.ts');
const {defaultAssetSelection}=load('lib/shoppingAssetLibrary.ts');
const base={contract:SHOPPING_AUTOMATION_CONTRACT,product_url:'https://shop.example.com/item',format:'auto',visual_style:'auto',look:'clean_studio',length_mode:'fixed',target_seconds:30,assets:defaultAssetSelection(),paid_voice_review:false,music:'none'};
test('new shopping entry defaults to seller originals and accepts zero or multiple AI videos',()=>{
 assert.equal(validatedShoppingSettings(base).source_strategy,'product_originals');
 for(const n of [0,2,5,24])assert.equal(validatedShoppingSettings({...base,video_scene_count:n}).video_scene_count,n);
 for(const n of [-1,25,1.5,'2'])assert.throws(()=>validatedShoppingSettings({...base,video_scene_count:n}));
 assert.throws(()=>validatedShoppingSettings({...base,source_strategy:'unknown'}));
});
const project=(mode='shorts')=>({project_payload:{render_settings:{output_format:{version:1,mode,aspect_ratio:mode==='shorts'?'9:16':'16:9'}},structure:{shopping_product_visual_plan:{contract:'shopping_product_visual_plan/v1',shots:[1,2,3].map((n)=>({scene_number:n,source_sha256:'a'.repeat(64),camera:{kind:'pan_right'},source_evidence:'Actual selected black garment original',ai_video:n!==2}))}}}});

test('new concise plans retain exact hook and speech limits; old plans and longform keep their behavior',()=>{
 const p=project(),plan=p.project_payload.structure.shopping_product_visual_plan;
 plan.editorial_profile='concise_source/v1';plan.concise_edit={contract:'shopping_concise_edit/v1',hook_seconds:2,max_hook_spoken_units:10,max_spoken_units:100,target_seconds:20,product_first:true,repeat_to_fill:false};
 assert.equal(productVisualPlan(p),plan);
 for(const patch of [{hook_seconds:5},{repeat_to_fill:true},{max_spoken_units:500},{target_seconds:0}]){const bad=structuredClone(p);Object.assign(bad.project_payload.structure.shopping_product_visual_plan.concise_edit,patch);assert.throws(()=>productVisualPlan(bad));}
 assert(productVisualPlan(project()));const longform=structuredClone(p);longform.project_payload.render_settings.output_format={version:1,mode:'longform',aspect_ratio:'16:9'};assert.equal(productVisualPlan(longform),null);
});

test('new source-photo plans use executable camera data and retain unsupported authored wishes as original data',()=>{
 const p=project(),plan=p.project_payload.structure.shopping_product_visual_plan;
 const wishes='Start on only the right laptop and reveal the hidden monitor';plan.shots[1].video_prompt=wishes;
 assert.equal(shortsVideoPromptForScene(p,2),wishes);
 plan.editorial_profile='concise_source/v1';plan.concise_edit={contract:'shopping_concise_edit/v1',hook_seconds:2,max_hook_spoken_units:10,max_spoken_units:100,target_seconds:20,product_first:true,repeat_to_fill:false};
 const prompt=shortsVideoPromptForScene(p,2);assert(prompt.includes('full framed source plane visible from the first frame'));assert(prompt.includes('1.06'));assert(!prompt.includes(wishes));assert.equal(plan.shots[1].video_prompt,wishes);
 const execution=productVideoForScene(p,2);assert.equal(execution.video_prompt,prompt);assert.equal(execution.camera_execution.maximum_zoom,1.06);assert.equal(execution.camera_execution.full_source_plane_from_first_frame,true);assert.equal(plan.shots[1].video_prompt,wishes);
 plan.shots[0].video_prompt='A justified real AI action';assert.equal(shortsVideoPromptForScene(p,1),'A justified real AI action');
});
test('all source motion cuts participate in rendering; AI count does not turn other cuts into stills',()=>{
 const p=project();assert.deepEqual(shortsSelectedVideoScenes(p),[1,2,3]);assert.equal(productVideoForScene(p,1).engine,'flow');assert.equal(productVideoForScene(p,2).engine,'source_photo_motion');
 assert.equal(productVisualPlan(project('longform')),null);assert.equal(productVisualPlan({}),null);
 const invalid=project();invalid.project_payload.structure.shopping_product_visual_plan.shots[1].scene_number=1;assert.throws(()=>productVisualPlan(invalid));
});
test('editable product labels use the recorded scene clock without becoming speech',()=>{
 const p=project();p.project_payload.structure.scenes=[{scene_number:1,screen_text:['상품 원본 사진']},{scene_number:2},{scene_number:3,screen_text:['09 BLACK · M','판매페이지 원본 사진']}];
 const scenes=[1,2,3].map(n=>({scene_number:n}));assert.deepEqual(productScreenLabels(p,scenes,[0,3.718005,8.172336],23.03898),[{start:0,end:3.718005,text:'상품 원본 사진'},{start:8.172336,end:23.03898,text:'09 BLACK · M\n판매페이지 원본 사진'}]);
 assert.deepEqual(productScreenLabels(project('longform'),scenes,[0,4,8],12),[]);
});
