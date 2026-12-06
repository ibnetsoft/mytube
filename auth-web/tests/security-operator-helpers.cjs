const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs')
function fixture(env={},dbError=null){
 const calls=[],out={},logs=[],source=fs.readFileSync('check_schema.js','utf8')
 const client={from(table){return{insert:async value=>{calls.push({table,value});return{error:dbError}}}}}
 const m={exports:out}
 new Function('require','module','exports','process','console','URL',source)(()=>({createClient:(url,key)=>{calls.push({url,key});return client}}),m,out,{env},{log:(...v)=>logs.push(v),error:(...v)=>logs.push(v)},URL)
 return{run:m.exports.createMissingProfile,calls,logs}
}
test('operator profile helper import and missing apply approval never create a client',async()=>{
 const f=fixture();assert.equal(f.calls.length,0);await assert.rejects(f.run,/approval/);assert.equal(f.calls.length,0)
})
test('operator profile helper rejects absent target, credentials and insecure origin before any write',async()=>{
 const base={AIR_STUDIO_OPERATOR_APPLY:'1',AIR_STUDIO_PROFILE_ID:'11111111-1111-4111-a111-111111111111',NEXT_PUBLIC_SUPABASE_URL:'https://fixture.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic-server-only'}
 for(const patch of [{AIR_STUDIO_PROFILE_ID:''},{AIR_STUDIO_PROFILE_ID:'other'},{SUPABASE_SERVICE_ROLE_KEY:''},{NEXT_PUBLIC_SUPABASE_URL:'http://fixture.invalid'}]){const f=fixture({...base,...patch});await assert.rejects(f.run);assert.equal(f.calls.length,0)}
})
test('operator profile helper binds the explicit target and never reflects error credentials',async()=>{
 const env={AIR_STUDIO_OPERATOR_APPLY:'1',AIR_STUDIO_PROFILE_ID:'11111111-1111-4111-a111-111111111111',NEXT_PUBLIC_SUPABASE_URL:'https://fixture.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic-server-only'},f=fixture(env,{message:env.SUPABASE_SERVICE_ROLE_KEY})
 await assert.rejects(f.run,e=>!e.message.includes(env.SUPABASE_SERVICE_ROLE_KEY));assert.equal(f.calls[0].url,env.NEXT_PUBLIC_SUPABASE_URL);assert.equal(f.calls[1].value.id,env.AIR_STUDIO_PROFILE_ID);assert.deepEqual(f.logs,[])
})
