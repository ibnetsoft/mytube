const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),crypto=require('node:crypto')
const load=require('./load-ts-module.cjs'),catalog=load('lib/commerceCatalog.ts'),shopping=load('lib/stdShoppingSettings.ts')
const fixture=()=>JSON.parse(fs.readFileSync('../tests/fixtures/commerce-product.json','utf8'))
const ids={connection:'11111111-1111-4111-a111-111111111111',product:'22222222-2222-4222-a222-222222222222',request:'33333333-3333-4333-a333-333333333333'}
function service(bindingRace=false){
 const tables={profiles:[{id:'qa-profile',email:'owner@example.invalid'}],std_commerce_connections:[{id:ids.connection,owner_email:'owner@example.invalid',expires_at:'2099-01-01T00:00:00Z',revoked_at:null}],std_commerce_products:[{id:ids.product,connection_id:ids.connection,owner_email:'owner@example.invalid',revision:1}],std_commerce_product_versions:[{product_id:ids.product,revision:1,snapshot:fixture()}],std_commerce_video_requests:[],std_commerce_request_receipts:[],std_ai_chat_production_runs:[]}
 const calls=[],saved=[],bindings=new Map(); let bindingInserts=0
 const db={from(table){const filters=[];let one=false,cols;const q={select(v){cols=v;return q},eq(k,v){filters.push(row=>row[k]===v);return q},in(k,v){filters.push(row=>v.includes(row[k]));return q},is(k,v){filters.push(row=>row[k]===v);return q},order(){return q},limit(){return q},maybeSingle(){one=true;return q},single(){one=true;return q},abortSignal(){return q},then(ok,no){const rows=(tables[table]||[]).filter(row=>filters.every(fn=>fn(row)));return Promise.resolve({data:one?rows[0]||null:rows,error:null}).then(ok,no)}};return q},
 rpc(name,args){calls.push({name,args});if(name==='std_commerce_video_enqueue'){tables.std_commerce_request_receipts.push({id:args.p_id,request_id:args.p_id,owner_email:args.p_owner,connection_id:args.p_connection,preview_sha256:args.p_preview_hash});tables.std_commerce_video_requests.push({id:args.p_id,owner_email:args.p_owner,connection_id:args.p_connection,product_id:args.p_product,product_revision:args.p_revision,variant_id:args.p_variant,state:'queued',revision:1,run_id:null,preview_sha256:args.p_preview_hash});return{abortSignal:async()=>({data:{id:args.p_id}})}}throw Error('Unexpected RPC '+name)}}
 class PlanError extends Error{constructor(message,status=400){super(message);this.status=status}}
 const mocks={'./socialPublishingStore':{socialKey:(owner,kind,id)=>owner+':'+kind+':'+id,SocialStore:class{async get(key){return bindings.get(key)||null} unpack(r){return r.data} async insert(key,data){bindingInserts++;const row={key,data:bindingRace?{...data,workflow_id:ids.product}:data};bindings.set(key,row);return bindingRace?null:row}}},'./supabaseAdmin':{supabaseAdmin:db},'./stdWeb':{requireStdUser:async()=>({ok:false})},'./stdAiChatProductionPlans':{ProductionPlanError:PlanError,saveProductionPlan:async(owner,body)=>{saved.push({owner,body});return{plan:{id:body.id,settings_sha256:'f'.repeat(64)}}}},'./stdShoppingProduction':{shoppingProductionPlan:body=>body},'./stdShoppingSettings':shopping,'./commerceCatalog':catalog,'./shoppingAssetLibrary':load('lib/shoppingAssetLibrary.ts')}
 const out={},code=ts.transpileModule(fs.readFileSync('lib/stdCommerceIntegration.ts','utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText
 new Function('exports','require',code)(out,id=>mocks[id]||require(id))
 return{...out,tables,calls,saved,bindings,p:{owner:'owner@example.invalid',connection_id:ids.connection,external:true}}
}
test('catalog contract rejects duplicate SKU, cross-option photos, hidden data, unsafe URLs and bad hashes',()=>{
 assert.equal(catalog.validatedCommerceProduct(fixture()).variants.length,2)
 for(const change of [p=>p.variants[1].sku=p.variants[0].sku,p=>p.assets[0].variant_ids=['missing'],p=>p.assets[0].sha256='bad',p=>p.customer_email='private',p=>p.assets[0].url='http://127.1/a.png',p=>p.assets[0].url='https://[::ffff:127.0.0.1]/a.png',p=>p.variants[0].stock=-1]){const p=fixture();change(p);assert.throws(()=>catalog.validatedCommerceProduct(p))}
})
test('source snapshot can replace a URL only with a selected option and original photograph',()=>{
 const source={contract:catalog.COMMERCE_BRIEF_CONTRACT,connection_id:ids.connection,product_id:ids.product,product_revision:1,variant_id:'black-m',product:fixture()}
 const settings={contract:shopping.SHOPPING_AUTOMATION_CONTRACT,product_url:'',product_source:source,look:'clean_studio',length_mode:'fixed',target_seconds:30,paid_voice_review:false,music:'none'}
 assert.equal(shopping.validatedShoppingSettings(settings).product_source.variant_id,'black-m')
 assert.throws(()=>shopping.validatedShoppingSettings({...settings,product_source:undefined}))
 assert.throws(()=>shopping.validatedShoppingSettings({...settings,paid_voice_review:true}))
 assert.throws(()=>shopping.validatedShoppingSettings({...settings,product_source:{...source,variant_id:'red-m'}}))
 const creative=catalog.commerceCreativeSource(source)
 assert.deepEqual(creative.assets.map(a=>a.id),['black-front-v1']);assert.equal(creative.variant.stock,undefined);assert.equal(creative.variant.price,undefined)
})
test('preview exposes final scope; stock, price and expiring photo locator changes reuse the creative key',async()=>{
 const api=service(),body={variant_id:'black-m',settings:{target_seconds:30}}
 const first=await api.commerceVideoPreview(api.p,ids.product,body)
 assert.equal(first.summary.language,'한국어');assert.equal(first.summary.spoken_gap_seconds,.17);assert.equal(first.settings.paid_voice_review,false)
 const product=api.tables.std_commerce_product_versions[0].snapshot;product.variants[0].stock=0;product.variants[0].price='23000';product.assets[0].url+='?signature=refreshed'
 const next=await api.commerceVideoPreview(api.p,ids.product,body)
 assert.equal(first.creative_hash,next.creative_hash);assert.notEqual(first.settings_hash,next.settings_hash)
 product.assets[0].sha256='c'.repeat(64)
 assert.notEqual((await api.commerceVideoPreview(api.p,ids.product,body)).creative_hash,first.creative_hash)
})
test('request requires the displayed settings hash; retries return the same durable request without duplicate starts',async()=>{
 const api=service(),preview=await api.commerceVideoPreview(api.p,ids.product,{variant_id:'black-m'})
 const body={id:ids.request,product_id:ids.product,expected_revision:1,variant_id:'black-m',settings:{},expected_settings_hash:preview.settings_hash,confirmed:true}
 await assert.rejects(()=>api.requestCommerceVideo(api.p,{...body,confirmed:false}));assert.equal(api.saved.length,0)
 await assert.rejects(()=>api.requestCommerceVideo(api.p,{...body,expected_settings_hash:'a'.repeat(64)}),e=>e.status===409)
 const first=await api.requestCommerceVideo(api.p,body),retry=await api.requestCommerceVideo(api.p,body)
 assert.equal(first.id,retry.id);assert.equal(first.state,'queued');assert.equal(first.result,null);assert.equal(api.saved.length,1);assert.equal(api.calls.length,1)
 assert.equal(api.calls[0].name,'std_commerce_video_enqueue')
 const alias=crypto.randomUUID();api.tables.std_commerce_request_receipts.push({id:alias,request_id:first.id,owner_email:api.p.owner,connection_id:ids.connection,preview_sha256:preview.settings_hash})
 api.tables.std_commerce_products[0].revision=2
 assert.equal((await api.requestCommerceVideo(api.p,{...body,id:alias})).id,first.id)
 assert.equal(api.saved.length,1)
 await assert.rejects(()=>api.requestCommerceVideo(api.p,{...body,expected_settings_hash:'a'.repeat(64)}),e=>e.status===409)
})
test('missing producer profile is rejected before saving a plan or queueing generation',async()=>{
 const api=service();api.tables.profiles=[]
 await assert.rejects(()=>api.requestCommerceVideo(api.p,{id:ids.request,product_id:ids.product,expected_settings_hash:'a'.repeat(64),confirmed:true}),e=>e.status===403)
 assert.equal(api.saved.length,0);assert.equal(api.calls.length,0)
})
test('connection credentials are owner scoped, revocable and cannot manage connections',async()=>{
 const api=service(),token='air_commerce_'+ids.connection+'.'+crypto.randomBytes(32).toString('base64url')
 api.tables.std_commerce_connections[0].token_sha256=crypto.createHash('sha256').update(token).digest('hex')
 const req=new Request('https://studio.example.com/api/commerce/v1/products',{headers:{authorization:'Bearer '+token}})
 assert.deepEqual(await api.commercePrincipal(req),api.p)
 await assert.rejects(()=>api.commerceProduct({...api.p,owner:'other@example.invalid'},ids.product),e=>e.status===404)
 await assert.rejects(()=>api.commerceProduct({...api.p,connection_id:ids.request},ids.product),e=>e.status===404)
 await assert.rejects(()=>api.commerceConnections(api.p),e=>e.status===403)
 api.tables.std_commerce_connections[0].revoked_at=new Date().toISOString()
 await assert.rejects(()=>api.commercePrincipal(req),e=>e.status===401)
})
test('catalog body has a hard byte bound and result status never invents final media',async()=>{
 const api=service()
 await assert.rejects(()=>api.commerceBody(new Request('https://studio.example.com',{method:'POST',body:'x'.repeat(256001)})),e=>e.status===413)
 api.tables.std_commerce_video_requests.push({id:ids.request,owner_email:api.p.owner,connection_id:ids.connection,state:'dispatched',run_id:ids.product})
 api.tables.std_ai_chat_production_runs.push({id:ids.product,owner_email:api.p.owner,state:'running',stage:'render',project_id:ids.product,final_asset_id:ids.request,final_sha256:'a'.repeat(64)})
 assert.equal((await api.commerceVideoStatus(api.p,ids.request)).result,null)
 api.tables.std_ai_chat_production_runs[0].state='completed'
 assert.equal((await api.commerceVideoStatus(api.p,ids.request)).result.asset_id,ids.request)
 api.tables.std_ai_chat_production_runs[0].state='cancelled'
 assert.equal((await api.commerceVideoStatus(api.p,ids.request)).result,null)
})


test('managed video binds the owner/workflow before enqueue and rejects a conflicting insert winner',async()=>{
 for(const race of [false,true]){const api=service(race),p={...api.p,external:false},preview=await api.commerceVideoPreview(p,ids.product,{variant_id:'black-m'}),body={id:ids.request,product_id:ids.product,expected_revision:1,variant_id:'black-m',settings:{},expected_settings_hash:preview.settings_hash,confirmed:true};
 if(race){await assert.rejects(()=>api.requestCommerceVideo(p,body,{workflow_id:ids.request}),e=>e.status===409);assert.equal(api.calls.length,0)}
 else{await api.requestCommerceVideo(p,body,{workflow_id:ids.request});assert.equal(api.bindings.size,1);assert.equal(api.calls.length,1);assert.equal([...api.bindings.values()][0].data.workflow_id,ids.request)}
 }
})
