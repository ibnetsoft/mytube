const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),{createHash}=require('node:crypto')
function load(file,deps={},fetch=()=>{throw Error('unexpected provider request')},env={},logger=console) {
 const out={},code=ts.transpileModule(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),{compilerOptions:{module:1,target:9}}).outputText
 new Function('exports','require','fetch','process','console',code)(out,id=>id in deps?deps[id]:require(id),fetch,{env},logger);return out
}
const guard=load('lib/providerCredentialBlocks.ts'),setting=guard.PROVIDER_CREDENTIAL_BLOCKS_SETTING
const digest=key=>createHash('sha256').update(key).digest('hex')
const registry=(provider,key,extra={})=>JSON.stringify({version:1,entries:[{provider,sha256:digest(key),status:401,blocked:true,...extra}]})
function db(settings){const reads=[];return {reads,from(table){assert.equal(table,'global_settings');let filter=()=>true;const q={select(){return q},eq(_key,value){filter=x=>x.key===value;return q},in(_key,values){reads.push(values);filter=x=>values.includes(x.key);return q},async maybeSingle(){return {data:Object.entries(settings).map(([key,value])=>({key,value})).find(filter)||null,error:null}},then(resolve,reject){return Promise.resolve({data:Object.entries(settings).map(([key,value])=>({key,value})).filter(filter),error:null}).then(resolve,reject)}};return q}}}
function router(settings,env={},fetch=async()=>({ok:true,json:async()=>({content:[{text:'claude-result'}]})})) {
 const calls={claude:0,gemini:[],warnings:0},database=db(settings)
 const GoogleGenAI=class{constructor({apiKey}){this.models={generateContent:async args=>{calls.gemini.push({apiKey,...args});return {text:'gemini-result'}}}}}
 const mod=load('lib/aiRouter.ts',{'@google/genai':{GoogleGenAI},'./providerCredentialBlocks':guard},async(...args)=>{calls.claude++;return fetch(...args)},env,{log(){},warn(){calls.warnings++}})
 return {calls,database,run:(options)=>mod.generateJsonWithModelSetting(database,'fixture prompt','model','working-gemini',.2,options)}
}

test('cold function instances skip a verified invalid Claude credential before HTTP and preserve Gemini fallback',async()=>{
 for(let i=0;i<3;i++){
  const f=router({model:'claude-sonnet-4-6',sys_api_claude:'invalid-claude',[setting]:registry('claude','invalid-claude')})
  assert.equal(await f.run(),'gemini-result');assert.equal(f.calls.claude,0);assert.equal(f.calls.warnings,0);assert.equal(f.calls.gemini.length,1);assert.equal(f.calls.gemini[0].apiKey,'working-gemini');assert.equal(f.calls.gemini[0].model,'gemini-2.5-flash')
 }
})
test('explicit no-fallback contract still surfaces disabled credentials without any provider request',async()=>{
 const f=router({model:'claude-sonnet-4-6',sys_api_claude:'invalid',[setting]:registry('claude','invalid')})
 await assert.rejects(f.run({disableFallback:true}),guard.KnownInvalidProviderCredentialError);assert.equal(f.calls.claude,0);assert.equal(f.calls.gemini.length,0)
})
test('credential replacement automatically restores the selected Claude route',async()=>{
 const f=router({model:'claude-sonnet-4-6',sys_api_claude:'replacement',[setting]:registry('claude','invalid')})
 assert.equal(await f.run(),'claude-result');assert.equal(f.calls.claude,1);assert.equal(f.calls.gemini.length,0)
})
test('unblocked environment credential precedence and valid administrator backup are preserved',async()=>{
 for(const [envKey,blocked,expected] of [['valid-env','invalid-db','valid-env'],['invalid-env','invalid-env','valid-db']]){
  const f=router({model:'claude-sonnet-4-6',sys_api_claude:'valid-db',[setting]:registry('claude',blocked)},{CLAUDE_API_KEY:envKey},async(_url,opts)=>{assert.equal(opts.headers['x-api-key'],expected);return {ok:true,json:async()=>({content:[{text:'claude-result'}]})}})
  assert.equal(await f.run(),'claude-result');assert.equal(f.calls.claude,1)
 }
})
test('new provider failures remain real failures when fallback is forbidden',async()=>{
 const f=router({model:'claude-sonnet-4-6',sys_api_claude:'unknown-invalid'}, {},async()=>({ok:false,status:401,text:async()=>'{"error":"authentication_error"}'}))
 await assert.rejects(f.run({disableFallback:true}),/Claude API error 401/);assert.equal(f.calls.claude,1)
})
test('unverified provider failures are still reported and retain fallback',async()=>{
 const f=router({model:'claude-sonnet-4-6',sys_api_claude:'unknown'}, {},async()=>({ok:false,status:401,text:async()=>'{"error":"authentication_error"}'}))
 assert.equal(await f.run(),'gemini-result');assert.equal(f.calls.claude,1);assert.equal(f.calls.warnings,1)
})
test('ElevenLabs excludes only the proven bad credential while preserving valid order and admin pool precedence',async()=>{
 const database=db({sys_api_elevenlabs:'valid-one',sys_api_elevenlabs_keys:'valid-one valid-two invalid-three',[setting]:registry('elevenlabs','invalid-three')})
 const mod=load('lib/elevenLabsKeys.ts',{'@/lib/supabaseAdmin':{supabaseAdmin:database},'./providerCredentialBlocks':guard},undefined,{ELEVENLABS_API_KEY:'stale-env'})
 assert.deepEqual(await mod.getConfiguredElevenLabsKeys(),['valid-one','valid-two']);assert.equal(database.reads.length,1)
})
test('no stale environment key is reintroduced when all administrator keys are blocked',async()=>{
 const database=db({sys_api_elevenlabs:'invalid',[setting]:registry('elevenlabs','invalid')})
 const mod=load('lib/elevenLabsKeys.ts',{'@/lib/supabaseAdmin':{supabaseAdmin:database},'./providerCredentialBlocks':guard},undefined,{ELEVENLABS_API_KEY:'stale-env'})
 assert.deepEqual(await mod.getConfiguredElevenLabsKeys(),[])
})
test('replacement ElevenLabs third key rejoins without changing the two working keys',()=>{
 assert.deepEqual(guard.usableProviderCredentials('elevenlabs',['one','two','new-three'],registry('elevenlabs','old-three')),['one','two','new-three'])
})
test('a provider block does not affect other providers or quarantine quota/transient statuses',()=>{
 for(const record of [registry('claude','same'),registry('elevenlabs','same',{status:429}),registry('elevenlabs','same',{blocked:false}),'invalid-json',null])assert.deepEqual(guard.usableProviderCredentials('elevenlabs',['same'],record),['same'])
 const err=new guard.KnownInvalidProviderCredentialError('claude');assert.ok(!err.message.includes('invalid-claude'));assert.ok(!err.message.includes(digest('invalid-claude')))
})
