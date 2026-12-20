const {test}=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs');
const {productVisualPlan,productVideoForScene}=load('lib/shoppingProductVisuals.ts'),{shortsSelectedVideoScenes}=load('lib/stdShortsProduction.ts');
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
test('all source motion cuts participate in rendering; AI count does not turn other cuts into stills',()=>{
 const p=project();assert.deepEqual(shortsSelectedVideoScenes(p),[1,2,3]);assert.equal(productVideoForScene(p,1).engine,'flow');assert.equal(productVideoForScene(p,2).engine,'source_photo_motion');
 assert.equal(productVisualPlan(project('longform')),null);assert.equal(productVisualPlan({}),null);
 const invalid=project();invalid.project_payload.structure.shopping_product_visual_plan.shots[1].scene_number=1;assert.throws(()=>productVisualPlan(invalid));
});
