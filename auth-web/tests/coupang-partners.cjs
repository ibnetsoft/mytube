const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),ts=require('typescript'),load=require('./load-ts-module.cjs')
const {createHmac}=require('node:crypto')
const ops=load('lib/shoppingOps.ts'),partners=load('lib/coupangPartners.ts')
const keys={accessKey:'example-access',secretKey:'fixture-secret'}
const now=Date.parse('2026-12-31T15:06:07Z')
const url='https://www.coupang.com/vp/products/123?itemId=654&vendorItemId=456'
const result={productName:'선반',productPrice:12000,rank:1,isRocket:true,productId:123,productUrl:'https://link.coupang.com/re/AFFSDP?pageKey=123&itemId=654&vendorItemId=456'}
const item={date:'20261231',trackingCode:'AF1234',subId:'Z1',commission:147.75,click:12,order:3,cancel:1,gmv:4925}
const ok=data=>Response.json({rCode:'0',data})
test('public v1 signature uses exact encoded query in UTC and affiliate product URL is preserved',async()=>{
 const cp=partners.client(keys,async(uri,init)=>{
  const u=new URL(uri)
  assert.equal(u.origin,'https://api-gateway.coupang.com')
  assert.equal(u.pathname,'/v2/providers/affiliate_open_api/apis/openapi/v1/products/search')
  assert.equal(u.search,'?keyword='+encodeURIComponent('싱크대 선반')+'&limit=10&subId=AB12')
  const sig=createHmac('sha256',keys.secretKey).update('261231T150607ZGET'+u.pathname+u.search.slice(1)).digest('hex')
  assert.equal(init.headers.Authorization,'CEA algorithm=HmacSHA256, access-key=example-access, signed-date=261231T150607Z, signature='+sig)
  assert.equal(init.redirect,'error')
  assert.equal(init.cache,'no-store')
  return ok({productData:[result]})
 },()=>now)
 const rows=await cp.search('싱크대 선반','AB12')
 assert.equal(rows[0].link,result.productUrl)
 assert.equal(rows[0].url,url)
})
test('links follow original URL even out of order, omit empty subId, preserve option IDs',async()=>{
 const cp=partners.client(keys,async(u,init)=>{
  assert.equal(init.method,'POST');assert.ok(u.endsWith('/deeplink'))
  const body=JSON.parse(init.body)
  assert.deepEqual(body,{coupangUrls:[url,url.replace('123','555')]})
  return ok(body.coupangUrls.map((originalUrl,i)=>({originalUrl,shortenUrl:'https://coupa.ng/qa'+i})).reverse())
 })
 assert.equal((await cp.links([url+'&ref=foo',url.replace('123','555')],''))[0].link,'https://coupa.ng/qa0')
 await assert.rejects(cp.links(Array(21).fill(url),''))
 await assert.rejects(cp.links([url,url],''))
 for(const raw of ['http://www.coupang.com/vp/products/123','https://coupang.com.example.org/vp/products/123','https://link.coupang.com/a/test','https://127.0.0.1'])assert.throws(()=>partners.productURL(raw))
})
test('permission, throttling, vendor errors, link mismatch and malformed payloads fail closed without leaking remote text',async()=>{
 for(const response of [new Response('fixture-secret',{status:403}),new Response('',{status:429}),Response.json({rCode:'1',rMessage:keys.secretKey}),ok({productData:[{...result,productUrl:'https://example.com/path'}]}),ok({productData:[{...result,productId:987}]})]){
  const cp=partners.client(keys,async()=>response)
  await assert.rejects(cp.search('test',''),e=>e instanceof ops.OpsError&&!e.message.includes(keys.secretKey))
 }
})
test('daily report is zero-based, paginates full pages and retains signed/decimal amounts and no subId',async()=>{
 const pages=[]
 const cp=partners.client(keys,async(uri)=>{
  const u=new URL(uri)
  assert.equal(u.pathname.endsWith('/reports/commission'),true)
  const page=u.searchParams.get('page')
  pages.push(page)
  return ok(page==='0'?Array.from({length:1000},(_,i)=>({...item,subId:'Z'+i})):[{...item,subId:null,commission:-10.5}])
 },()=>now)
 const data=await cp.report('2026-12-01','2026-12-31')
 assert.deepEqual(pages,['0','1'])
 assert.equal(data[0].commission,147.75)
 assert.equal(data[1000].commission,-10.5);assert.equal(data[1000].subId,'')
 await assert.rejects(cp.report('2026-11-30','2026-12-31'))
 await assert.rejects(cp.report('2026-12-31','2026-12-30'))
 await assert.rejects(cp.report('2026-12-31','2027-01-02'))
 await assert.rejects(partners.client(keys,async()=>ok([item,item]),()=>now).report('2026-12-31','2026-12-31'))
})
function setup(){
 const out={},calls=[],map=new Map(),board=ops.blank()
 const store={get:async k=>map.get(k),unpack:r=>r.v,insert:async(k,v)=>map.set(k,{k,v}),cas:async(r,v)=>map.set(r.k,{k:r.k,v}),remove:async r=>map.delete(r.k)}
 let bad=false
 const mocks={'./socialPublishingStore':{socialKey:(o,k)=>o+':'+k},'./shoppingOps':ops,'./coupangPartners':{client:()=>({
  async report(start,end){calls.push(['report',start,end]);if(bad)throw new ops.OpsError('not available');return [item]},
  async search(term,sub){calls.push(['search',term,sub]);return [{url,id:'123',name:'싱크대 선반',link:result.productUrl,price:11000,rank:1,rocket:true}]},
  async links(urls,sub){calls.push(['links',urls,sub]);return [{url,id:'123',link:'https://coupa.ng/qa'}]}
 })}}
 new Function('exports','require',ts.transpileModule(fs.readFileSync('lib/shoppingCoupang.ts','utf8'),{compilerOptions:{module:1,target:9}}).outputText)(out,id=>mocks[id]||require(id))
 const execute=(action,fields={})=>out.runCoupang(board,store,'test',{action,...fields})
 return {out,store,calls,board,execute,fail:()=>bad=true}
}
test('credentials remain server-side, binding, stock and approval gates, edited offer link protection, disconnect',async()=>{
 const {board:b,calls,execute,out,store}=setup()
 await assert.rejects(execute('cpConnect',keys))
 await execute('cpConnect',{...keys,confirmed:true})
 assert.ok(!JSON.stringify(b).includes(keys.secretKey));assert.ok(!JSON.stringify(b).includes(keys.accessKey))
 await assert.rejects(out.runCoupang(b,store,'other',{action:'cpSearch',channel:'C01',keyword:'test'}))
 await assert.rejects(execute('cpConfig',{confirmed:true,bindings:[{channel:'C01',subId:'same'},{channel:'C02',subId:'same'}]}))
 await execute('cpConfig',{confirmed:true,bindings:[{channel:'C01',subId:'Z1'}]})
 await execute('cpSearch',{channel:'C01',keyword:'선반'})
 assert.deepEqual(calls.at(-1),['search','선반','Z1'])
 const p=b.products[0]
 assert.equal(ops.blocked(p),'사용권·기한 확인')
 assert.equal(ops.rank(b.channels[1],p,b.products,[]),0)
 assert.ok(ops.noticeFor(p).includes('쿠팡 파트너스'))
 const manual={...p,source:'manual',cp:undefined,rights:'R',expires:'2099-01-01',facts:'20cm'}
 out.preserveCoupang(b,[manual]);assert.deepEqual(manual.cp,p.cp)
 assert.throws(()=>out.preserveCoupang(b,[{...p,link:'https://example.com'}]))
 ops.merge(b,[manual])
 await execute('cpLinks',{urls:[url],channel:'C01'})
 assert.equal(b.products.length,1);assert.equal(b.products[0].rights,'R')
 await execute('cpRemove',{confirmed:true});assert.equal(b.cp,undefined);assert.equal(b.products[0].stock,'unknown')
})
test('automatic jobs run once per Korean day, preserve last good snapshot after an API failure',async()=>{
 const {board:b,calls,execute,out,store,fail}=setup()
 await execute('cpConnect',{...keys,confirmed:true})
 b.cp.attempt=0
 await execute('cpConfig',{confirmed:true,bindings:[],autoReport:true,autoSearch:true})
 const when=Date.now()+2*86400000,at=Date.parse(ops.day(when)+'T16:00:00+09:00')
 await out.autoCoupang(b,store,'test',at)
 assert.equal(calls.filter(x=>x[0]==='search').length,3);assert.equal(calls.filter(x=>x[0]==='report').length,2)
 const count=calls.length
 await out.autoCoupang(b,store,'test',at+300000);assert.equal(calls.length,count)
 fail()
 const before=structuredClone(b.cp.report)
 await out.autoCoupang(b,store,'test',at+86400000)
 assert.deepEqual(b.cp.report,before);assert.ok(b.cp.reportError)
 b.paused=true
 const n=calls.length;await out.autoCoupang(b,store,'test',at+2*86400000);assert.equal(calls.length,n)
})

for(const automatic of [true,false])test('dedicated profile links preserve channel and approved products, auto='+automatic,async()=>{
 const {board:b,calls,execute,out,store}=setup()
 await execute('cpConnect',{...keys,confirmed:true})
 await execute('cpConfig',{confirmed:true,bindings:[{channel:'C01',subId:'home'}]})
 await execute('cpSearch',{channel:'C01',keyword:'선반'})
 const p=b.products[0],ch=b.channels[0]
 Object.assign(p,{rights:'proof',facts:'facts',expires:'2099-01-01'})
 ch.account='youtube'
 b.profiles=[{id:ch.id,token:'page',account:ch.account,hidden:[]}]
 const video='abc12345678'
 b.jobs=[{approved:1,channel:ch,product:structuredClone(p),state:'sent',publication:'verified_public',listing:{video,published:Date.now()}}]
 const input={channel:ch.id,ids:'dedicated',confirmed:true,...(automatic?{}:{video})}
 await assert.rejects(execute('cpVideoIds',{...input,ids:'home'}))
 await assert.rejects(execute('cpVideoIds',{...input,ids:'Z1'}))
 await assert.rejects(execute('cpVideoIds',{...input,confirmed:false}))
 await execute('cpVideoIds',input)
 if(automatic){
  assert.equal(out.scheduled(b),true)
  await out.autoCoupang(b,store,'test')
 }
 assert.equal(ops.profileItems(b,b.profiles[0])[0].link,'https://coupa.ng/qa')
 assert.equal(b.cp.videoTags[0].video,video)
 assert.equal(p.link,result.productUrl)
 assert.equal(calls.at(-1)[2],'dedicated')
 await assert.rejects(execute('cpVideoIds',input))
 await assert.rejects(execute('cpConfig',{confirmed:true,bindings:[{channel:'C01',subId:'dedicated'}]}))
 await out.autoCoupang(b,store,'test',Date.now()+60000)
 assert.equal(calls.filter(x=>x[0]==='links').length,1)
})

test('shared channel IDs cannot be swapped across profiles before or after a reconfiguration',async()=>{
 const {board:b,execute}=setup()
 await execute('cpConnect',{...keys,confirmed:true})
 b.profiles=b.channels.map(c=>({id:c.id,token:'token-'+c.id,account:'yt-'+c.id,hidden:[]}))
 const bind=(channel,subId)=>execute('cpConfig',{confirmed:true,bindings:[{channel,subId}]})
 await bind('C01','home')
 await assert.rejects(bind('C02','home'))
 await bind('C01','new-home')
 await assert.rejects(bind('C02','home'))
 await bind('C01','home')
 assert.equal(b.cp.bindings[0].subId,'home')
})

test('manual report filters keep the last complete automatic planning window intact',async()=>{
 const {board:b,execute}=setup()
 await execute('cpConnect',{...keys,confirmed:true})
 const original=structuredClone(b.cp.report)
 b.cp.attempt=0
 await execute('cpReport',{start:original.end,end:original.end})
 assert.deepEqual(b.cp.planning,original)
 assert.equal(b.cp.report.start,original.end)
 b.cp.manualAttempt=0
 await execute('cpReport',{start:original.start,end:original.end})
 assert.equal(b.cp.planning,undefined)
 assert.equal(b.cp.report.start,original.start)
})
