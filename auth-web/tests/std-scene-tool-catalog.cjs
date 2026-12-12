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
 const original=process.env.SUPABASE_SERVICE_ROLE_KEY;process.env.SUPABASE_SERVICE_ROLE_KEY='synthetic-test-secret-'.repeat(3)
 try{
  const proof=issueSceneMotionGrant('request-a',{id:'verified-auth-id',email:'owner@example.invalid'},1000)
  assert.deepEqual(readSceneMotionGrant(proof,'request-a','owner@example.invalid',1001),{user_id:'verified-auth-id'})
  assert.equal(readSceneMotionGrant(proof,'request-b','owner@example.invalid',1001),null)
  assert.equal(readSceneMotionGrant(proof,'request-a','other@example.invalid',1001),null)
  assert.equal(readSceneMotionGrant(proof,'request-a','owner@example.invalid',1000+8*3600000),null)
  assert.equal(readSceneMotionGrant('x'+proof,'request-a','owner@example.invalid',1001),null)
 }finally{if(original===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=original}
})


test('web-only session keys do not change the existing worker delegation trust root',()=>{
 const before={...process.env};process.env.SUPABASE_SERVICE_ROLE_KEY='synthetic-shared-service-'.repeat(3);delete process.env.SCENE_MOTION_GRANT_SECRET;
 try{
  process.env.DESKTOP_SESSION_SECRET='synthetic-web-only-'.repeat(3);
  const proof=issueSceneMotionGrant('r',{id:'verified-auth-id',email:'owner@example.invalid'},1000);
  delete process.env.DESKTOP_SESSION_SECRET;
  assert.deepEqual(readSceneMotionGrant(proof,'r','owner@example.invalid',1001),{user_id:'verified-auth-id'});
  process.env.SUPABASE_SERVICE_ROLE_KEY='another-shared-service-'.repeat(3);
  assert.equal(readSceneMotionGrant(proof,'r','owner@example.invalid',1001),null);
 }finally{for(const k of ['SUPABASE_SERVICE_ROLE_KEY','DESKTOP_SESSION_SECRET','SCENE_MOTION_GRANT_SECRET']){if(before[k]===undefined)delete process.env[k];else process.env[k]=before[k]}}
});


test('in-flight v1 delegations remain signed by their original web session key',()=>{
 const original=process.env.DESKTOP_SESSION_SECRET;process.env.DESKTOP_SESSION_SECRET='synthetic-legacy-web-key-'.repeat(3);
 try{
  const body=Buffer.from(JSON.stringify({v:1,request_id:'legacy-r',user_id:'verified-auth-id',owner:'owner@example.invalid',exp:2000})).toString('base64url');
  const proof=body+'.'+require('node:crypto').createHmac('sha256',process.env.DESKTOP_SESSION_SECRET).update(body).digest('base64url');
  assert.deepEqual(readSceneMotionGrant(proof,'legacy-r','owner@example.invalid',1001),{user_id:'verified-auth-id'});
  assert.equal(readSceneMotionGrant(proof,'other-r','owner@example.invalid',1001),null);
 }finally{if(original===undefined)delete process.env.DESKTOP_SESSION_SECRET;else process.env.DESKTOP_SESSION_SECRET=original}
});


test('the explicit delegation key is independent of rotated database service credentials',()=>{
 const before={...process.env};process.env.SCENE_MOTION_GRANT_SECRET='synthetic-explicit-domain-'.repeat(3);
 try{
  process.env.SUPABASE_SERVICE_ROLE_KEY='synthetic-web-service-'.repeat(3);
  const proof=issueSceneMotionGrant('r',{id:'verified-auth-id',email:'owner@example.invalid'},1000);
  process.env.SUPABASE_SERVICE_ROLE_KEY='synthetic-worker-service-'.repeat(3);
  process.env.SCENE_MOTION_GRANT_SECRET+='\n';
  assert.deepEqual(readSceneMotionGrant(proof,'r','owner@example.invalid',1001),{user_id:'verified-auth-id'});
  process.env.SCENE_MOTION_GRANT_SECRET='a-different-explicit-key-'.repeat(3);
  assert.equal(readSceneMotionGrant(proof,'r','owner@example.invalid',1001),null);
 }finally{for(const k of ['SUPABASE_SERVICE_ROLE_KEY','SCENE_MOTION_GRANT_SECRET']){if(before[k]===undefined)delete process.env[k];else process.env[k]=before[k]}}
});
