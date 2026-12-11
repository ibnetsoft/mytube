const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const {sceneToolCatalog}=load('lib/stdSceneToolCatalog.ts')
const {STD_SCENE_DIRECTIONS}=load('lib/stdSceneEffectCatalog.ts')
const {issueSceneMotionGrant,readSceneMotionGrant}=load('lib/stdSceneToolGrant.ts')
test('scene director discovers existing effects, distinct renderers and preparation dependencies',()=>{
 const c=sceneToolCatalog(),ids=new Set(c.tools.map(t=>t.id));assert.equal(ids.size,c.tools.length)
 assert.deepEqual(c.effect_choices.directions,STD_SCENE_DIRECTIONS);assert.equal(c.decisions.length,10)
 for(const id of ['toon_prepare','motion_prepare','motion_render','ae_render','layer_prepare','panel_compose','sfx_generate','output_review'])assert(ids.has(id))
 for(const t of c.tools)for(const id of t.requires)assert(ids.has(id))
})
test('Native delegation is request/identity/time bound and tamper resistant',()=>{
 const original=process.env.DESKTOP_SESSION_SECRET;process.env.DESKTOP_SESSION_SECRET='synthetic-test-secret-'.repeat(3)
 try{
  const proof=issueSceneMotionGrant('request-a',{id:'verified-auth-id',email:'owner@example.invalid'},1000)
  assert.deepEqual(readSceneMotionGrant(proof,'request-a','owner@example.invalid',1001),{user_id:'verified-auth-id'})
  assert.equal(readSceneMotionGrant(proof,'request-b','owner@example.invalid',1001),null)
  assert.equal(readSceneMotionGrant(proof,'request-a','other@example.invalid',1001),null)
  assert.equal(readSceneMotionGrant(proof,'request-a','owner@example.invalid',1000+8*3600000),null)
  assert.equal(readSceneMotionGrant('x'+proof,'request-a','owner@example.invalid',1001),null)
 }finally{if(original===undefined)delete process.env.DESKTOP_SESSION_SECRET;else process.env.DESKTOP_SESSION_SECRET=original}
})
