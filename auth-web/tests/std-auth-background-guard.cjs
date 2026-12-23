const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),load=require('./load-ts-module.cjs')
function fixture(){
 let calls=0,dbReads=0,admin=true,authStatus=401
 const cache=load('lib/stdRejectedSessionCache.ts').createRejectedSessionCache()
 const profile={id:'owner-id',email:'owner@test',is_admin:true}
 const db={from(){let email;return {select(){return this},eq(k,v){if(k==='email')email=v;return this},or(){return this},async maybeSingle(){dbReads++;return {data:email&&email!=='owner@test'?{id:'target',email}: {...profile,is_admin:admin},error:null}}}}}
 const exported={};new Function('exports','require',ts.transpileModule(fs.readFileSync('lib/stdWeb.ts','utf8'),{compilerOptions:{module:1,target:9}}).outputText)(exported,id=>{
  if(id==='next/server')return {NextResponse:Response}
  if(id==='@supabase/supabase-js')return {createClient:()=>({auth:{getUser:async token=>{calls++;return authStatus===200||token==='fresh'?{data:{user:{id:'owner-id',email:'owner@test'}},error:null}:{data:{user:null},error:{status:authStatus}}}}})}
  if(id==='./supabaseAdmin')return {supabaseAdmin:db}
  if(id==='./stdRejectedSessionCache')return {rejectedStdSessions:cache}
  if(id==='./desktopSession')return {getEmailFromDesktopToken:token=>token==='pin'?'owner@test':null}
  return {}
 })
 return {calls:()=>calls,dbReads:()=>dbReads,admin:v=>admin=v,status:v=>authStatus=v,auth:(token,target)=>exported.requireStdUser(new Request('https://test/std',{headers:{Authorization:'Bearer '+token,...(target?{'x-impersonate-email':target}:{})}}))}
}
test('legacy placeholders are rejected before GoTrue, repeated failed tokens are cached, fresh auth stays fresh',async()=>{
 const h=fixture();assert.equal((await h.auth('std_impersonate_123')).response.status,401);assert.equal(h.calls(),0)
 assert.equal((await h.auth('expired')).response.status,401);assert.equal((await h.auth('expired')).response.status,401);assert.equal(h.calls(),1)
 assert((await h.auth('fresh')).ok);assert((await h.auth('fresh')).ok);assert.equal(h.calls(),3)
})
test('permission changes are never positively cached; server failures are not remembered as invalid credentials',async()=>{
 const h=fixture();assert.equal((await h.auth('pin','target@test')).requester.email,'target@test');h.admin(false);assert.equal((await h.auth('pin','target@test')).response.status,403)
 h.status(500);await h.auth('temporary');await h.auth('temporary');assert.equal(h.calls(),2)
})
