const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),ts=require('typescript')
const load=(file,mocks={})=>{const out={};new Function('exports','require',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:1,target:9}}).outputText)(out,id=>id in mocks?mocks[id]:require(id));return out}
const {privateKey,publicKey}=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=privateKey.export({format:'jwk'});jwk.kid=crypto.randomUUID()
process.env.AIR_CHAT_REALTIME_SIGNING_JWK=JSON.stringify(jwk);process.env.NEXT_PUBLIC_SUPABASE_URL='https://test.supabase.co'
const m=load('lib/stdAiChatRealtimeToken.ts')
test('broker tokens verify, expire in five minutes and grant only an owner topic receive role',()=>{
 const r=m.chatRealtimeToken('Owner@example.invalid',1000,1200),[h,b,s]=r.token.split('.'),claims=JSON.parse(Buffer.from(b,'base64url'))
 assert(crypto.verify('sha256',Buffer.from(h+'.'+b),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(s,'base64url')))
 assert.equal(claims.exp,1200);assert.equal(claims.role,'anon');assert.equal(claims.purpose,'air_chat_realtime/v1');assert.equal(claims.sub,undefined);assert.equal(claims.email,undefined)
 assert.equal(claims.chat_topic,m.chatRealtimeTopic('owner@example.invalid'));assert.notEqual(claims.chat_topic,m.chatRealtimeTopic('other@example.invalid'))
 assert(!r.token.includes(jwk.d));assert(!JSON.stringify(claims).includes('Owner@example.invalid'))
 assert.throws(()=>m.chatRealtimeToken('owner',1000,999),/expired/)
})
test('route authenticates and resolves authorized impersonation before issuing credentials',async()=>{
 let owner='real@example.invalid',ok=true,desktop=false,calls=[]
 const route=load('app/api/std/ai-chat/realtime/route.ts',{'@/lib/stdWeb':{requireStdUser:async()=>ok?{ok:true,requester:{email:owner}}:{ok:false,response:Response.json({error:'expired'},{status:401})}},'@/lib/desktopSession':{getEmailFromDesktopToken:()=>desktop?'owner@example.invalid':null},'@/lib/stdAiChatRealtimeToken':{chatRealtimeToken:(...args)=>{calls.push(args);return {topic:m.chatRealtimeTopic(args[0])}}}})
 const primary='header.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+100})).toString('base64url')+'.signature'
 const req=new Request('https://test/api?owner_email=intruder',{headers:{Authorization:'Bearer '+primary}})
 assert.equal((await route.GET(req)).status,200);assert.equal(calls[0][0],owner)
 owner='authorized-target@example.invalid';await route.GET(req);assert.equal(calls[1][0],owner)
 desktop=true;const expiry=Math.floor(Date.now()/1000)+20,issued=expiry-30*24*60*60
 await route.GET(new Request('https://test/api',{headers:{Authorization:'Bearer '+Buffer.from('owner@example.invalid.'+issued+'.signature').toString('base64url')}}));assert.equal(calls.at(-1)[2],expiry)
 ok=false;assert.equal((await route.GET(req)).status,401);assert.equal(calls.length,3)
})
