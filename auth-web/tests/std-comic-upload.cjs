const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const path = require('node:path')
const compile = file => ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText
const cache = {}
function lib(name) {
 if(cache[name]) return cache[name]
 const exports={};cache[name]=exports
 new Function('exports','require',compile(path.join(__dirname,'../lib',name+'.ts')))(exports,id=>id.startsWith('node:')?require(id):id.endsWith('.json')?require(path.join(__dirname,'../lib',id)):lib(path.basename(id)))
 return exports
}
let project, authorized = true, filters = [], signed = 0, failures = 0, claimIds = [], claimIdentities=[]
const sourceScene={id:'scene-id',scene_number:1,image_prompt:'The actual stored portrait source prompt.',video_prompt:''}
const exportsRoute={}
new Function('exports','require',compile(path.join(__dirname,'../app/api/std/projects/[projectId]/assets/init/route.ts')))(exportsRoute,id=>{
 if(id.startsWith('node:')) return require(id)
 if(id==='next/server') return {NextResponse:{json:(body,opts={})=>({body,status:opts.status||200})}}
 if(id.endsWith('stdWeb')) return {requireStdUser:async()=>authorized?{ok:true,requester:{email:'owner@test.invalid'}}:{ok:false,response:{status:401}}}
 if(id.endsWith('supabaseAdmin')) return {supabaseAdmin:{from:table=>({select(){return this},upsert(row){claimIds.push(row.id);claimIdentities.push(row.metadata.content_identity);return this},async single(){if(failures-- > 0)return {status:521,error:{title:'origin unavailable'}};return {data:{id:'upload-claim'}}},eq(k,v){filters.push([k,v]);return this},async maybeSingle(){return {data:table==='std_project_scenes'?sourceScene:project}}})}}
 if(id.endsWith('gcsStorage')) return {sanitizeGcsObjectName:s=>s,buildStdGcsObjectPath:()=> 'test/file.png',isGcsConfiguredAsync:async()=>true,createGcsSignedUploadUrl:async()=>{signed++;return {signedUrl:'https://example.invalid/upload',bucket:'test'}}}
 return lib(path.basename(id))
})
const call=(scene=1,type='image')=>exportsRoute.POST(new Request('https://test.invalid',{method:'POST',body:JSON.stringify({asset_type:type,mime_type:type==='video'?'video/mp4':'image/png',file_name:type==='video'?'a.mp4':'a.png',scene_number:scene,comic:{version:1,mode:'comic'}})}),{params:{projectId:'p'}})
;(async()=>{
 project={id:'p',status:'in_progress',project_payload:{structure:{manual_workflow_contract:'script_manual_workflow/v1',render_settings:{output_format:{version:1,mode:'shorts',aspect_ratio:'9:16'}},scenes:[{scene_number:1,scene_id:'S1'}]}}}
 assert.equal((await call()).status,200)
 assert.equal(claimIdentities.at(-1).visual_sha256,lib('stdContentIdentity').sceneVisualHash(sourceScene,'image'),'Manual shorts bind the real DB scene prompt instead of the empty plan field')
 assert.equal(claimIdentities.at(-1).scene_id,sourceScene.id)
 signed=0
 project={id:'p',status:'in_progress',project_payload:{}}
 assert.equal((await call()).status,422,'standard hook remains protected even if caller supplies mode')
 assert.equal((await call(13)).status,422,'standard generated scenes remain protected')
 project.project_payload.render_settings={comic:{version:1,mode:'comic'}}
 assert.equal((await call()).status,200)
 assert.equal((await call(13)).status,200)
 project.project_payload.render_settings.comic.mode='moving_comic'
 assert.equal((await call(13,'video')).status,200,'manual clips are accepted after the opening twelve scenes')
 assert(filters.some(([k,v])=>k==='employee_email'&&v==='owner@test.invalid'))
 project.status='approved'; assert.equal((await call()).status,409)
 project=null; assert.equal((await call()).status,404)
 authorized=false; assert.equal((await call()).status,401)
 assert.equal(signed,3)
 authorized=true; project={id:'p',status:'in_progress',project_payload:{}}; failures=1; claimIds=[]
 assert.equal((await call(null,'thumbnail')).status,200,'temporary database outage is retried')
 assert.equal(claimIds.length,2); assert.equal(claimIds[0],claimIds[1],'retry reuses the claim ID')
 const legacySource={pregenerated_structure:{scenes:Array.from({length:12},(_,i)=>({scene_number:i+1,video_prompt_required:true}))}}
 project={id:'10b3d223-1457-415a-ba40-7b947c6c1b3d',status:'review_requested',project_payload:{},source_payload:legacySource}
 for(const n of [12,13,18]) assert.equal((await call(n,'video')).status,200,`topic 3197 scene ${n} accepts video`)
 assert.equal((await call(19,'video')).status,409,'topic 3197 keeps later scenes protected')
 project={...project,id:'other'}
 assert.equal((await call(13,'video')).status,409,'other legacy topics retain their configured range')
 project={id:'p',status:'in_progress',project_payload:{strict_content_identity:true,structure:{required_video_scene_count:18,motion_graphic_video_scenes:[19,60,70]}}}
 for(const n of [1,18,19,20,60,70,101]) assert.equal((await call(n,'image')).status,200,`scene ${n} accepts a source image`)
 for(const n of [1,18,19,60,70]) assert.equal((await call(n,'video')).status,200,`scene ${n} accepts selected video`)
 for(const n of [20,50,101]) assert.equal((await call(n,'video')).status,422,`scene ${n} rejects unselected video`)
 console.log('PASS: upload opt-in uses persisted owned project; standard restrictions and auth remain intact')
})().catch(e=>{console.error(e);process.exitCode=1})
