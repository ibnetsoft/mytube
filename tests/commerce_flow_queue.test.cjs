const {test}=require('node:test');
const assert=require('node:assert/strict');
const rt=require('../scripts/std_web_runtime.cjs');
const {generationMimeFor,generationMime,shoppingGenerationMime,generationMimes}=rt.load('stdSceneVideoRequests');
test('only portrait apparel plans enter the isolated shopping Flow queue',()=>{
  const apparel={project_payload:{structure:{shopping_asset_plan:{contract:'shopping_asset_plan/v1'}},render_settings:{output_format:{version:1,mode:'shorts',aspect_ratio:'9:16'}}}};
  assert.equal(generationMimeFor(apparel),shoppingGenerationMime);
  assert.equal(generationMimeFor({}),generationMime);
  assert.equal(generationMimeFor({project_payload:{...apparel.project_payload,render_settings:{output_format:{version:1,mode:'longform',aspect_ratio:'16:9'}}}}),generationMime);
  assert.equal(generationMimeFor({project_payload:{render_settings:apparel.project_payload.render_settings}}),generationMime);
  assert.ok(generationMimes.includes(shoppingGenerationMime));
  assert.notEqual(generationMime,shoppingGenerationMime);
});
