const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),ts=require('typescript');
function fixture(){
 const state={authorized:true,owned:true,worker:true,director:false,queued:0};
 const db={from(table){const q={select(){return q},eq(key,value){if(table==='std_projects'&&key==='employee_email')assert.equal(value,'owner@test');return q},gte(){return q},async maybeSingle(){return {data:state.owned?{id:'p',status:'draft'}:null}},async limit(){return {data:state.worker?[{director_ready:state.director}]:[]}}};return q}};
 const out={};new Function('exports','require',ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../app/api/std/projects/[projectId]/blender-scene/route.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(out,id=>({
 'next/server':{NextResponse:{json:(body,options={})=>({body,status:options.status||200})}},
 '@/lib/stdWeb':{requireStdUser:async()=>state.authorized?{ok:true,requester:{email:'owner@test'}}:{ok:false,response:{status:401}}},
 '@/lib/supabaseAdmin':{supabaseAdmin:db},
 '@/lib/stdBlenderSceneJobs':{queueBlenderScene:async()=>{state.queued++;return {id:'j'}},applyBlenderScene:()=>{}},
 '@/lib/stdBlenderScenePolicy':{publicBlenderJob:v=>v,blenderEditable:()=>true},
 })[id]);
 return {state,post:(body={})=>out.POST({json:async()=>({action:'generate',scene_number:1,settings:{director:false},...body})},{params:{projectId:'p'}})}
}
test('Blender API requires authentication and owner matching',async()=>{const f=fixture();f.state.authorized=false;assert.equal((await f.post()).status,401);f.state.authorized=true;f.state.owned=false;assert.equal((await f.post()).status,404);assert.equal(f.state.queued,0)});
test('Offline or unavailable Astra workers cannot receive generation requests',async()=>{const f=fixture();f.state.worker=false;assert.equal((await f.post()).status,409);f.state.worker=true;assert.equal((await f.post({settings:{director:true}})).status,409);assert.equal(f.state.queued,0);assert.equal((await f.post()).status,200);assert.equal(f.state.queued,1)});
test('Ready Astra worker accepts a director request',async()=>{
 const f=fixture();f.state.director=true;
 assert.equal((await f.post({settings:{director:true}})).status,200);
 assert.equal(f.state.queued,1);
});
