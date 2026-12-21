const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto'),ts=require('typescript')
const load=require('./load-ts-module.cjs'),form=load('lib/commerceProductForm.ts')
test('browser same-origin check handles Next internal URLs without allowing another site or scheme',()=>{
 const {commerceSameOrigin}=load('lib/commerceRequestOrigin.ts')
 const req=(origin,host='127.0.0.1:3178')=>new Request('http://localhost:3178/api/commerce/v1/products',{headers:{Origin:origin,Host:host}})
 assert.equal(commerceSameOrigin(req('http://127.0.0.1:3178')),true)
 assert.equal(commerceSameOrigin(req('http://localhost:3178')),true)
 for(const origin of ['https://evil.example','http://127.0.0.1:3179','https://127.0.0.1:3178','null','http://127.0.0.1:3178/path'])assert.equal(commerceSameOrigin(req(origin)),false)
})
test('product form keeps exact SKU/photo associations and never sends private UI fields',()=>{
 const product=JSON.parse(fs.readFileSync('../tests/fixtures/commerce-product.json','utf8')),draft=form.commerceProductDraft(product)
 assert.deepEqual(form.commerceDraftProduct(draft).variants,product.variants)
 draft.reference_url='https://store.example.com/product';draft.specifications='드롭 숄더\n포켓 없음'
 const value=form.commerceDraftProduct(draft)
 assert.equal(value.facts.filter(f=>f.field==='specification').length,2);assert(value.facts.filter(f=>f.field==='specification').every(f=>f.source===draft.reference_url));assert.deepEqual(value.facts.filter(f=>f.field!=='specification'),product.facts.filter(f=>f.field!=='specification'));assert.equal(value.reference_url,undefined)
 assert.deepEqual(value.assets[0].variant_ids,['black-m'])
 draft.variants[0].stock='not-a-stock';assert.throws(()=>form.commerceDraftProduct(draft))
})
test('photo helper strips upload metadata and binds only the selected option',()=>{
 assert.deepEqual(form.sourcePhotoForVariant({id:'photo',url:'https://store.example.com/p.png',sha256:'a'.repeat(64),mime_type:'image/png',bucket:'private',width:1500},'black-m'),
  {id:'photo',url:'https://store.example.com/p.png',sha256:'a'.repeat(64),mime_type:'image/png',variant_ids:['black-m'],role:'front'})
})
test('multipart upload keeps authentication and lets the browser supply its boundary',()=>{
 const headers={'Authorization':'Bearer fixture','Content-Type':'application/json','x-test':'fixture'}
 assert.deepEqual(form.commercePhotoHeaders(headers),{Authorization:'Bearer fixture','x-test':'fixture'})
 assert.equal(headers['Content-Type'],'application/json')
 assert.deepEqual(form.commercePhotoHeaders({'content-type':'application/json'}),{})
})
function route(ports){const out={},code=ts.transpileModule(fs.readFileSync('app/api/commerce/source-photo/route.ts','utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText
 new Function('exports','require',code)(out,id=>id==='@/lib/stdCommerceIntegration'?{commercePrincipal:async()=>({owner:'qa@example.invalid',external:true,connection_id:'owned'}),commerceConnection:async(p,id)=>{if(id&&id!=='owned')throw Object.assign(Error('상품 연결'),{status:404});return{id:'owned'}},commerceBody:req=>req.json()}:id==='@/lib/commerceRequestOrigin'?load('lib/commerceRequestOrigin.ts'):id==='@/lib/shoppingProductSource'?{fetchPublicProduct:ports.fetch}:id==='@/lib/gcsStorage'?ports.storage:require(id));return out}
test('photo route decodes real bytes, records exact original hash and preserves uploaded data',async()=>{
 const sharp=require('sharp'),raw=await sharp({create:{width:256,height:320,channels:3,background:'#555'}}).png().toBuffer(),sha=crypto.createHash('sha256').update(raw).digest('hex');let saved
 const handler=route({fetch:async()=>({raw,source:{content_type:'image/png',final_url:'https://store.example.com/p.png'}}),storage:{uploadGcsBuffer:async v=>{saved=v},createGcsSignedReadUrl:async()=> 'https://storage.example.com/signed'}})
 const inspect=await handler.POST(new Request('https://studio.example.com/api/commerce/source-photo',{method:'POST',body:JSON.stringify({connection_id:'owned',url:'https://store.example.com/p.png'})}))
 assert.equal(inspect.status,200);const a=await inspect.json();assert.equal(a.sha256,sha);assert.equal(a.id,'url-'+sha);assert.equal(saved,undefined)
 const multipart=new FormData();multipart.set('connection_id','owned');multipart.set('file',new Blob([raw],{type:'image/png'}),'product.png')
 const upload=await handler.POST(new Request('https://studio.example.com/api/commerce/source-photo',{method:'POST',body:multipart}));assert.equal(upload.status,200)
 const b=await upload.json();assert.equal(b.sha256,sha);assert.equal(b.id,'upload-'+sha);assert.deepEqual(saved.buffer,raw);assert.equal(saved.objectPath,`commerce-sources/owned/${sha}.png`)
 const externalForm=new FormData();externalForm.set('file',new Blob([raw],{type:'image/png'}),'product.png')
 assert.equal((await handler.POST(new Request('https://studio.example.com/api/commerce/source-photo',{method:'POST',body:externalForm}))).status,200)
 assert.equal(saved.objectPath,`commerce-sources/owned/${sha}.png`)
 const wrong=await handler.POST(new Request('https://studio.example.com/api/commerce/source-photo',{method:'POST',body:JSON.stringify({connection_id:'other',url:'https://store.example.com/p.png'})}));assert.equal(wrong.status,404)
})
test('unreadable or disguised photo bytes cannot become accepted source assets',async()=>{
 const handler=route({fetch:async()=>({raw:Buffer.from('<html>not a photo</html>'),source:{content_type:'image/png',final_url:'https://store.example.com/p.png'}}),storage:{uploadGcsBuffer:async()=>assert.fail('must not upload')}})
 const response=await handler.POST(new Request('https://studio.example.com/api/commerce/source-photo',{method:'POST',body:JSON.stringify({connection_id:'owned',url:'https://store.example.com/p.png'})}));assert.equal(response.status,400)
})

test('explicit source count round-trips, rejects invalid scope, and leaves legacy hashes stable',()=>{
 const {validatedShoppingSettings}=load('lib/stdShoppingSettings.ts')
 const old={contract:'shopping_video_settings/v1',product_url:'https://store.example.com/product',format:'auto',visual_style:'auto',look:'clean_studio',length_mode:'fixed',target_seconds:30,paid_voice_review:false,music:'none'}
 const legacy=validatedShoppingSettings(old);assert.equal(Object.hasOwn(legacy,'image_count'),false)
 const scoped=validatedShoppingSettings({...old,image_count:5,video_scene_count:1});assert.equal(scoped.image_count,5);assert.equal(scoped.video_scene_count,1)
 for(const image_count of [0,25,5.5,'5'])assert.throws(()=>validatedShoppingSettings({...old,image_count}))
 assert.equal(validatedShoppingSettings({...old,video_scene_count:2}).video_scene_count,2)
 for(const image_count of [3,7])assert.throws(()=>validatedShoppingSettings({...old,source_strategy:'ai_tryon',image_count}))
})

test('registration rejects photos smaller than the downstream wearing-source requirement',async()=>{
 const raw=await require('sharp')({create:{width:128,height:192,channels:3,background:'#555'}}).png().toBuffer()
 const handler=route({fetch:async()=>({raw,source:{content_type:'image/png',final_url:'https://store.example.com/small.png'}}),storage:{uploadGcsBuffer:async()=>assert.fail('small source must not be saved')}})
 const response=await handler.POST(new Request('https://studio.example.com/api/commerce/source-photo',{method:'POST',body:JSON.stringify({connection_id:'owned',url:'https://store.example.com/small.png'})}))
 assert.equal(response.status,400);assert.match((await response.json()).error,/256px/)
})
