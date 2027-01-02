process.env.NEXT_PUBLIC_SUPABASE_URL='https://fixture.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='fixture-service-key-no-network'
const test=require('node:test'),assert=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),path=require('node:path'),load=require('./load-ts-module.cjs')
const {decodeDome,fetchDome}=load('lib/domemeClient.ts')
const {domeNumber,domeCatalog,domeCosts,domeIssues,refreshDome,domeValue}=load('lib/domemeProduct.ts')
const {nextPurchase}=load('lib/commerceOrders.ts')
const {domesticDetailHtml}=load('lib/domesticMarketCatalog.ts')
const {commerceDraftProduct,commerceProductDraft}=load('lib/commerceProductForm.ts')
const item={no:12345678,status:'판매중',seller:{id:'supplier'},dateModify:'2026-12-31 10:00:00',title:'수납함',channel:{supply:true},price:{supply:'1+12000|50+9000',resale:{minimum:19000}},qty:{inventory:20},selectOpt:null,desc:{license:{usable:true}}}
function mod(file,mocks={}){
 const out={},js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText
 new Function('exports','require',js)(out,id=>Object.hasOwn(mocks,id)?mocks[id]:id.startsWith('.')?load(path.join(path.dirname(file),id+'.ts')):require(id))
 return out
}
const storeLib=mod('lib/domesticMarketStore.ts',{'./supabaseAdmin':{}})
const {canonicalCommerceUrl,catalogFromUrl,importCommerceUrl}=mod('lib/commerceUrlProduct.ts',{'./domesticMarketStore':storeLib,'./gcsStorage':{}})
const {DomemeService}=mod('lib/domemeService.ts',{'./domesticMarketStore':storeLib,'./supabaseAdmin':{},'./stdCommerceIntegration':{},'./commerceUrlProduct':{}})
const url='https://domeme.domeggook.com/s/12345678'
const create=(p,safety=2)=>catalogFromUrl(domeCatalog(p,safety),[],url).product
const owner={owner:'seller@example.test',external:false}
const toggle=async fn=>{const key=process.env.DOMEME_API_KEY,original=global.fetch;try{process.env.DOMEME_API_KEY='fixture';await fn()}finally{global.fetch=original;if(key===undefined)delete process.env.DOMEME_API_KEY;else process.env.DOMEME_API_KEY=key}}
test('recognized Domeme URL and scheduled imports share identity, keep costs separate',()=>toggle(async()=>{
 assert.equal(canonicalCommerceUrl(url+'?utm_source=test'),url)
 assert.equal(domeNumber('https://domeme.domeggook.com.example.org/s/12345678'),'')
 assert.throws(()=>domeNumber('https://domeme.domeggook.com/s/nope'))
 global.fetch=async(u,init)=>{assert.equal(u,'https://product.domeggook.com/api/v1/product/_search');assert.deepEqual(JSON.parse(init.body).query.terms.no,[12345678]);return Response.json({result:true,data:{list:[item]}})}
 const {product}=await importCommerceUrl(url,'c',{owner:owner.owner})
 assert.equal(product.external_id,create(decodeDome(item)).external_id)
 assert.equal(product.variants[0].price,null);assert.equal(product.variants[0].stock,18)
 assert.deepEqual(domeCosts(product),[12000])
 assert.equal(commerceDraftProduct(commerceProductDraft(product)).variants[0].source_inventory.stock,20)
}))
test('price, manual allocation, zero, inactive and stale responses',()=>{
 const p=create(decodeDome(item));p.variants[0].price='22000';p.variants[0].currency='KRW'
 assert.deepEqual(domeIssues(p),[]);assert.ok(domeIssues(p,[{price:18999,stock:18}]).length)
 p.variants[0].stock=5
 const fresh=refreshDome(p,decodeDome({...item,price:{supply:13000},qty:{inventory:30}}),2)
 assert.equal(fresh.variants[0].price,'22000');assert.equal(fresh.variants[0].stock,5);assert.deepEqual(domeCosts(fresh),[13000])
 assert.equal(refreshDome(p,decodeDome({...item,qty:{inventory:1}}),2).variants[0].stock,0)
 const ended=refreshDome(p,decodeDome({...item,channel:{supply:false}}),2)
 assert.equal(ended.variants[0].stock,0);assert.ok(domeIssues(ended).length)
 assert.ok(domeIssues(refreshDome(p,decodeDome({...item,dateModify:'2025-01-01 00:00:00'}),2)).length)
})
test('AI copy sends only checked product fields and validates its response',()=>toggle(async()=>{
 const {generateCopy}=load('lib/commerceCopy.ts')
 const before=process.env
 process.env={...before,SOURCING_AI_URL:'https://fixture.invalid',SOURCING_AI_MODEL:'test'}
 try{
    global.fetch=async(url,init)=>{
        assert.deepEqual(JSON.parse(JSON.parse(init.body).messages[1].content),{title:'선반',option_name:'',facts:'철제'})
        return Response.json({choices:[{message:{content:JSON.stringify({headline:'철제 선반',intro:'선반입니다.'})}}]})
    }
    assert.equal((await generateCopy({title:'선반',option_name:'',facts:'철제',purchase_cost:10000})).headline,'철제 선반')
 }finally{process.env=before}
}))
test('combination surcharges, hidden options, remapping and license',()=>{
 const opt={name:'흰색',sup:1,hid:0,qty:4,supPrice:500}
 const source=opts=>decodeDome({...item,selectOpt:JSON.stringify({type:'combination',data:opts}),desc:{license:{usable:false}},thumb:{large:'https://example.test/a.jpg'}})
 const a=source({'00':opt,'01':{...opt,name:'청색',hid:1}}),p=create(a)
 assert.equal(a.image,'');assert.deepEqual(domeCosts(p),[12500,12500]);assert.deepEqual(p.variants.map(v=>v.stock),[2,0])
 assert.match(domeValue(refreshDome(p,source({'00':opt}),2),'source_dome_hold'),/옵션/)
})
test('seller mismatch, missing rows and search pagination are isolated',()=>toggle(async()=>{
 const requests=[],responses=[{list:[{...item,seller:{id:'other'}}]},{list:[{...item,no:42}],searchAfter:[42]},{list:[{...item,no:40}]}]
 global.fetch=async(u,b)=>{requests.push(JSON.parse(b.body));return Response.json({result:true,data:responses.shift()})}
 const result=await fetchDome({seller:'supplier',keyword:'수납함',product_ids:'12345678,123',limit:100},[])
 assert.equal(result.errors.size,2);assert.deepEqual(requests[2].search_after,[42]);assert.deepEqual(result.products.map(p=>p.no),['42','40'])
}))
test('supplier settings, scheduled job, retries, stale writes and ownership',()=>toggle(async()=>{
 const map=new Map(),catalog=new Map()
 const store={get:async k=>map.get(k),insert:async(k,o)=>{if(map.has(k))return null;const r={key:k,value:JSON.stringify(o)};map.set(k,r);return r},cas:async(r,o)=>{if(map.get(r.key)!==r)return null;const next={key:r.key,value:JSON.stringify(o)};map.set(r.key,next);return next},list:async k=>[...map.values()].filter(v=>v.key.startsWith(k))}
 let fail=false
 const io={connect:async()=>{},create:async(p,c,item,safety)=>create(item,safety),read:async(p,c,no)=>catalog.get(no),
  save:async(p,b)=>{const n=b.product.external_id.slice(7);assert.equal(b.expected_revision,catalog.get(n)?.revision||0);catalog.set(n,{connection_id:'C',revision:b.expected_revision+1,product:b.product})},
  collect:async()=>{if(fail)throw Error('private');return {products:[decodeDome(item)],errors:new Map(),more:false}}}
 const svc=new DomemeService(store,io)
 const b={connection_id:'C',version:0,config:{name:'테스트',seller:'supplier',contact:'',shipping:0,limit:100,minutes:30,safety:2,keyword:'',product_ids:'12345678',enabled:true}}
 await svc.save(owner,b);await assert.rejects(svc.save(owner,b));await assert.rejects(svc.state({...owner,external:true},'C'))
 const watch=()=>[...map.values()].find(r=>r.key.startsWith('domeme_watch'))
 assert.equal(await svc.scheduled(watch()),'processed');assert.equal(await svc.scheduled(watch()),'idle')
 assert.equal(catalog.size,1);assert.equal((await svc.state({owner:'other',external:false},'C')).rules.length,0)
 fail=true;await svc.run(owner,'C','supplier',2)
 assert.equal(catalog.get('12345678').product.variants[0].stock,18)
 assert.match(domeValue(catalog.get('12345678').product,'source_dome_hold'),/보류/)
 fail=false;await svc.run(owner,'C','supplier',3)
 assert.equal(domeValue(catalog.get('12345678').product,'source_dome_hold'),undefined)
 const last=await svc.run(owner,'C','supplier',4);assert.equal(last.history[0].same,1)
}))
test('detail styles are escaped and never contain private source costs',()=>{
 const p=create(decodeDome(item));p.name='<script>';p.facts.push({field:'source_detail_theme',value:'forest'})
 const html=domesticDetailHtml(p);assert.match(html,/#16483e/);assert.doesNotMatch(html,/12000|<script>/)
})
test('supplier transitions, shipment holds and verified settlement',()=>{
 const order={status:'PAYED',items:[{quantity:1}],unsupported:[]},b={state:'approved',supplier:'공급처',gross:24000,confirmed:true}
 assert.throws(()=>nextPurchase({...order,claim:true},null,b))
 const approved=nextPurchase(order,null,b)
 assert.throws(()=>nextPurchase(order,approved,b))
 const sent=nextPurchase(order,approved,{...b,state:'sent'})
 const accepted=nextPurchase(order,sent,{...b,state:'accepted',reference:'OR1'})
 const settled={...b,state:'settled',expenses:15000,settlement:21000}
 assert.throws(()=>nextPurchase(order,accepted,settled))
 const final=nextPurchase({...order,status:'DELIVERED'},accepted,settled)
 assert.equal(final.settlement-final.expenses,6000)
})
