const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript')
function harness({authenticated=true,foreignProject=false,foreignAsset=false,video=false,audio=false,gcs=false,signingFails=false}={}){
 const calls=[],secret='fixture-service-only-key',email='owner@example.invalid',projectId='11111111-1111-4111-8111-111111111111'
 const asset={id:'asset-own',project_id:projectId,asset_type:video?'video':audio?'audio':'image',status:'uploaded',mime_type:video?'video/mp4':audio?'audio/mpeg':'image/png',metadata:video||gcs?{storage_provider:'gcs',gcs_bucket:'fixture',gcs_path:'owned.mp4',...(signingFails?{supabase_path:'backup'}:{})}:{storage_bucket:'fixture',storage_path:'owned.png'},updated_at:'2026-12-05'}
 const db={from(table){const filters=[],sets=[];const q={select(){return q},eq(k,v){filters.push([k,v]);return q},in(k,v){sets.push([k,v]);return q},limit(){return q},async maybeSingle(){calls.push({type:'db',table,filters});if(table==='std_projects'){
  assert(filters.some(([k,v])=>k==='employee_email'&&v===email));assert(filters.some(([k,v])=>k==='id'&&v===projectId));return {data:foreignProject?null:{id:projectId}}
 }assert.equal(table,'std_project_assets');assert(filters.some(([k,v])=>k==='project_id'&&v===projectId));assert.deepEqual(sets,[['status',['uploaded','assigned']]]);return {data:foreignAsset?null:asset}}};return q}}
 const mocks={'next/server':require('next/server'),'@/lib/supabaseAdmin':{supabaseAdmin:db},'@/lib/stdWeb':{requireStdUser:async()=>authenticated?{ok:true,requester:{email}}:{ok:false,response:Response.json({error:'Authentication required'},{status:401})}},'@/lib/stdAssetStorage':{assetStorageRef:m=>({bucket:m.storage_bucket||'fixture',path:m.supabase_path||m.storage_path||m.gcs_path})},'@/lib/gcsStorage':{isGcsConfiguredAsync:async()=>true,createGcsSignedReadUrl:async v=>{calls.push({type:'sign',value:v});if(signingFails)throw Error('signer unavailable');return 'https://storage.invalid/owned.mp4?signature=fixture'},downloadGcsObject:async()=>{assert.fail('unexpected buffered download')},downloadGcsObjectViaSignedUrl:async()=>{assert.fail('unexpected range download')}}}
 const code=ts.transpileModule(fs.readFileSync('app/api/std/projects/[projectId]/assets/file/route.ts','utf8'),{compilerOptions:{module:1,target:9}}).outputText,exports={}
 const fakeFetch=async(url,opts)=>{calls.push({type:'fetch',url:String(url)});assert(String(url).startsWith('http://127.0.0.1:9/storage/v1/object/authenticated/'));assert.equal(opts.headers.Authorization,'Bearer '+secret);return new Response('owned-fixture-media',{headers:{'Content-Type':'image/png'}})}
 new Function('exports','require','fetch','process',code)(exports,name=>{assert(name in mocks,'Unexpected dependency '+name);return mocks[name]},fakeFetch,{env:{NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:9',SUPABASE_SERVICE_ROLE_KEY:secret}})
 return {calls,secret,read:(query='',headers={})=>exports.GET(new Request('http://fixture.invalid/assets?assetId=asset-own'+query,{headers}),{params:{projectId:'11111111-1111-4111-8111-111111111111'}})}
}
test('missing authentication cannot query or sign an asset',async()=>{const h=harness({authenticated:false});assert.equal((await h.read()).status,401);assert.deepEqual(h.calls,[])})
test('another user project cannot expose assets or playback URLs',async()=>{const h=harness({foreignProject:true});assert.equal((await h.read('&delivery=url')).status,404);assert.equal(h.calls.length,1)})
test('a foreign asset cannot fall back to a supplied drive ID',async()=>{const h=harness({foreignAsset:true});assert.equal((await h.read('&driveFileId=unverified')).status,404);assert(h.calls.every(c=>c.type==='db'));assert.equal(h.calls.length,2)})
test('verified owner receives media bytes without service credentials',async()=>{const h=harness(),r=await h.read();assert.equal(r.status,200);assert.equal(await r.text(),'owned-fixture-media');assert.equal(r.headers.get('Vary'),'Authorization, Cookie, x-impersonate-email');assert(!JSON.stringify([...r.headers]).includes(h.secret));assert.equal(h.calls.filter(c=>c.type==='fetch').length,1)})
test('playback signing follows both project and asset ownership checks',async()=>{const h=harness({video:true}),r=await h.read('&delivery=url');assert.equal(r.status,200);assert.deepEqual(h.calls.map(c=>c.type),['db','db','sign']);assert.equal((await r.json()).url,'https://storage.invalid/owned.mp4?signature=fixture')})
test('matching cached ETag does not bypass another user ownership check',async()=>{const h=harness({foreignProject:true});assert.equal((await h.read('',{'if-none-match':'"asset-own-20261205"'})).status,404);assert.equal(h.calls.length,1)})

for (const audio of [false,true]) test('owned '+(audio?'audio':'image')+' resolves a limited private URL without downloading or returning 304',async()=>{
 const h=harness({gcs:true,audio}),r=await h.read('&delivery=url',{'if-none-match':'"asset-own-20261205"'})
 assert.equal(r.status,200);assert.equal(r.headers.get('Cache-Control'),'private, no-store')
 assert.equal(h.calls.find(c=>c.type==='sign').value.expiresInMinutes,60)
 assert.equal(h.calls.some(c=>c.type==='fetch'),false);assert((await r.json()).expires_at>Date.now())
})
test('signing outages retain the authenticated legacy copy reader',async()=>{
 const h=harness({gcs:true,signingFails:true}),r=await h.read('&delivery=url')
 assert.equal(r.status,200);assert.equal(await r.text(),'owned-fixture-media');assert.equal(h.calls.filter(c=>c.type==='fetch').length,1)
})
