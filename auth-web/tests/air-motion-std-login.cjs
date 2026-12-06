const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),load=require('./load-ts-module.cjs')
const session=load('lib/airMotionPilotSession.ts'),email='ejsh0519@naver.com',id='b1111111-1111-4111-a111-111111111111',other='c1111111-1111-4111-a111-111111111111',primary='synthetic-primary-std-login'
function fixture(){
 const state={profile:{id,email,pin_code:'test-pin',is_approved:true,membership:'std'},auth:{data:{session:null,user:null},error:{status:401}}},out={}
 const db={from:()=>({select(){return this},ilike(){return this},or(){return this},maybeSingle:async()=>({data:state.profile,error:null})})}
 const js=ts.transpileModule(fs.readFileSync('app/api/std/login/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
 new Function('exports','require',js)(out,n=>n==='@/lib/supabaseAdmin'?{supabaseAdmin:db}:n==='@/lib/desktopSession'?{signDesktopSessionToken:()=>primary}:n==='@/lib/airMotionPilotSession'?session:n==='@supabase/supabase-js'?{createClient:()=>({auth:{signInWithPassword:async()=>state.auth}})}:n==='@/lib/supabaseTransport'?{supabaseTransport:()=>{throw Error('No live network')}}:n==='@/lib/walletStage1'?{ensureStage1WalletForUser:async()=>null,publicStage1Wallet:()=>null}:require(n))
 return {state,post:(password='test-pin',loginEmail=email)=>out.POST(new Request('https://example.test/api/std/login',{method:'POST',body:JSON.stringify({email:loginEmail,password})}))}
}
let old
test.before(()=>{old=process.env.DESKTOP_SESSION_SECRET;process.env.DESKTOP_SESSION_SECRET='synthetic-std-login-signing-secret-at-least-32-bytes'})
test.after(()=>{if(old===undefined)delete process.env.DESKTOP_SESSION_SECRET;else process.env.DESKTOP_SESSION_SECRET=old})
test('active STD PIN login binds the approved UID to the existing primary token',async()=>{
 const f=fixture();let r=await f.post('wrong');assert.equal(r.status,401);assert.equal(r.headers.get('set-cookie'),null)
 r=await f.post();assert.equal(r.status,200);assert.equal((await r.clone().json()).session_token,primary)
 const proof=r.cookies.get(session.PILOT_SESSION_COOKIE)?.value;assert.deepEqual(session.verifyMotionPilotSession(proof,primary),{id,email});assert.match(r.headers.get('set-cookie'),/HttpOnly/);assert.match(r.headers.get('set-cookie'),/Secure/);assert.match(r.headers.get('set-cookie'),/SameSite=strict/i)
})
test('other accounts and unapproved profiles never receive Native proof from STD PIN login',async()=>{
 const f=fixture();f.state.profile={...f.state.profile,id:other,email:'admin@example.test'};let r=await f.post('test-pin','admin@example.test');assert.equal(r.status,200);assert.equal(r.headers.get('set-cookie'),null)
 f.state.profile={id,email,pin_code:'test-pin',is_approved:false};r=await f.post();assert.equal(r.headers.get('set-cookie'),null)
})
test('STD password login requires the actual GoTrue UID and email before granting Native proof',async()=>{
 const f=fixture();f.state.profile.pin_code='';f.state.auth={data:{session:{access_token:'synthetic-auth-session'},user:{id,email}},error:null};let r=await f.post();assert.equal(r.status,200);assert.deepEqual(session.verifyMotionPilotSession(r.cookies.get(session.PILOT_SESSION_COOKIE)?.value,primary),{id,email})
 f.state.auth.data.user.id=other;r=await f.post();assert.equal(r.headers.get('set-cookie'),null)
 f.state.auth.data.user={id,email:'other@example.test'};r=await f.post();assert.equal(r.headers.get('set-cookie'),null)
})
