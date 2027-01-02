const assert=require('node:assert/strict'),test=require('node:test')
const load=require('./load-ts-module.cjs'),ops=load('lib/shoppingOps.ts')
const {prepareProfiles,publicProfile,changeVisibility,recordPublic}=load('lib/shoppingProfiles.ts')
const {shopResponse}=load('lib/shopPage.ts')
const key='air_social_v1:'+'a'.repeat(64)+':shoppingops:main'
async function fixture(){
 const rows=new Map(),b=ops.blank()
 const store={
  async get(key){return rows.get(key)},unpack:r=>structuredClone(r.value),
  async insert(key,value){if(rows.has(key))return null;const r={key,value};rows.set(key,r);return r},
  async cas(r,value){if(rows.get(r.key)!==r)return null;rows.delete(r.key);return this.insert(r.key,structuredClone(value))},
  async jobsById(){return [rows.get('post')]}
 }
 const c=b.channels[0];c.account='youtube-A'
 b.cp={connection:'private-key-ref',bindings:[{channel:c.id,subId:'home'}]}
 const p={id:'CP0000001',name:'선반 <script>test</script>',model:'k',url:'https://www.coupang.com/vp/products/1',
  link:'https://link.coupang.com/a/example?x=1&y=2',stock:'in_stock',expires:'2099-01-01',rights:'private-license',
  facts:'private-facts',cp:{connection:b.cp.connection,channel:c.id,subId:'home',productId:'1'}}
 b.products.push(p)
 const j={id:'job',post:'post',preview:{privacy:'public'},approved:Date.now(),at:new Date(Date.now()-9000).toISOString(),
  project:'project',asset:'asset',sha:'final',channel:structuredClone(c),product:structuredClone(p),state:'sent'}
 const post={id:'post',opsId:'job',channel:'youtube',settings:{privacy:'public'},account:{id:c.account},state:'completed',
  source:{sha256:'final',project_id:'project',asset_id:'asset'},remote:{verified_channel_id:c.account,post_id:'abC123-x_01',
  verified_at:new Date().toISOString(),verified_processing:'processed',verified_privacy:'public'}}
 b.jobs.push(j)
 await prepareProfiles(store,key,b)
 await store.insert(key,{board:b,lease:0,version:0})
 await store.insert('post',post)
 const slug=(i=0)=>b.directory+b.profiles[i].token
 const view=()=>publicProfile(store,slug())
 return {b,j,p,post,store,slug,view}
}
test('automatic URLs stay stable for names and 13 channels, rotate on account changes and revoke on deletion',async()=>{
 const {b,store,slug}=await fixture()
 const old=slug()
 b.channels[0].name='renamed'
 for(let i=0;i<10;i++)b.channels.push({...b.channels[1],id:'extra'+i})
 await prepareProfiles(store,key,b)
 assert.equal(slug(),old)
 assert.equal(new Set(b.profiles.map(p=>p.token)).size,13)
 assert.equal((await publicProfile(store,old)).name,'renamed')
 b.channels[0].account='another'
 await prepareProfiles(store,key,b)
 assert.notEqual(slug(),old)
 assert.equal(await publicProfile(store,old),null)
 const removed=slug()
 b.channels.shift()
 await prepareProfiles(store,key,b)
 assert.equal(await publicProfile(store,removed),null)
 assert.equal(await publicProfile(store,'../bad'),null)
 assert.equal(await publicProfile(store,'0'.repeat(48)),null)
})
test('only confirmed public matching jobs can register an affiliate product',async()=>{
 for(const mutate of [
  ({j})=>j.approved=0,({j})=>j.preview.privacy='private',({j})=>j.preview.privacy='unlisted',
  ({post})=>post.remote.verified_privacy='private',({post})=>post.remote.verified_channel_id='wrong',
  ({post})=>post.remote.verified_processing='pending',({post})=>post.source.asset_id='wrong',
  ({post})=>post.opsId='wrong',({post})=>post.state='failed',({post})=>post.source.sha256='wrong',
  ({post})=>post.remote.post_id='bad',({post})=>post.account.id='wrong'
 ]){
  const f=await fixture()
  mutate(f);recordPublic(f.j,f.post)
  assert.equal(f.j.listing,undefined,String(mutate))
  assert.deepEqual((await f.view()).items,[])
 }
})
test('one latest card per number, server-only projection, disclosure and escaped HTML',async()=>{
 const {b,j,post,view,store,slug}=await fixture()
 recordPublic(j,post)
 b.jobs.push({...j,listing:{published:1,video:'00000000000'}})
 const v=await view()
 assert.equal(v.items.length,1)
 assert.equal(v.items[0].video,post.remote.post_id)
 assert.deepEqual((await publicProfile(store,slug(1))).items,[])
 assert.doesNotMatch(JSON.stringify(v),/private-|youtube-A|final|project/)
 const res=shopResponse(v),html=await res.text()
 assert.match(res.headers.get('Cache-Control'),/no-store/)
 assert.match(res.headers.get('Content-Security-Policy'),/nonce-/)
 assert.ok(html.includes(ops.coupangDisclosure))
 assert.ok(html.includes('https://link.coupang.com/a/example?x=1&amp;y=2'))
 assert.doesNotMatch(html,/<script>test/)
 assert.equal(shopResponse(null).status,404)
 assert.equal(shopResponse(null,true).status,503)
})
test('visibility changes, source, stock and expiration affect a live page immediately',async()=>{
 const {b,j,p,post,view}=await fixture()
 recordPublic(j,post)
 const channel=j.channel.id
 assert.throws(()=>changeVisibility(b,'C02',p.id,true))
 changeVisibility(b,channel,p.id,true)
 assert.equal((await view()).items.length,0)
 changeVisibility(b,channel,p.id,false)
 assert.equal((await view()).items.length,1)
 changeVisibility(b,channel,undefined,true)
 assert.equal(await view(),null)
 changeVisibility(b,channel,undefined,false)
 for(const mutate of [
  b=>b.products[0].stock='out_of_stock',b=>b.products[0].expires='2000-01-01',
  b=>b.cp.bindings[0].subId='other',b=>delete b.cp,b=>b.products=[],
  b=>b.products[0].link=b.jobs[0].product.link='https://link.coupang.com.evil.invalid/a',
  b=>delete b.products[0].cp,b=>b.products[0].url='https://example.org'
 ]){
  const clone=structuredClone(b);mutate(clone)
  assert.deepEqual(ops.profileItems(clone,clone.profiles[0]),[],String(mutate))
 }
})

for(const scheduled of [false,true])test('posted job sync registers once '+(scheduled?'after private schedule becomes public':'on public completion'),async()=>{
 const ts=require('typescript'),fs=require('node:fs')
 const {b,store,j,post,view}=await fixture()
 j.state='publishing'
 let checks=0,live=false
 if(scheduled){
  j.preview.privacy='schedule';post.publishAt=j.at
  post.settings.privacy='private';post.remote.verified_privacy='private'
 }
 const mocks={
  './shoppingPlanner':load('lib/shoppingPlanner.ts'),'./shoppingHistory':load('lib/shoppingHistory.ts'),'./shoppingProfiles':load('lib/shoppingProfiles.ts'),'./shoppingOps':ops,
  './shoppingCoupang':{scheduled:()=>false,autoCoupang:async()=>{}},
  './supabaseAdmin':{},'./stdShoppingProduction':{},'./shoppingProductSource':{},
  './socialPublishingStore':{SocialStore:class{constructor(){return store}},socialKey:(o,k)=>k==='jobs'?'post':key,socialHash:JSON.stringify},
  './socialPublishingService':{SocialPublishingService:class{
   oauth={access:async()=>({id:j.channel.account,access_token:'test'})}
   publicJob(v){return v}
  }}
 }
 const fetchVideo=async()=>{
  checks++
  return Response.json({items:[{id:post.remote.post_id,snippet:{channelId:j.channel.account,publishedAt:j.at},status:{privacyStatus:live?'public':'private',uploadStatus:'processed'}}]})
 }
 const service={}
 new Function('exports','require','fetch',ts.transpileModule(fs.readFileSync('lib/shoppingOpsService.ts','utf8'),{compilerOptions:{module:1,target:9}}).outputText)(service,id=>mocks[id]||require(id),fetchVideo)
 const tick=async()=>service.writeOps('test',{},true)
 assert.equal((await view()).items.length,0)
 await tick()
 if(scheduled){
  assert.equal((await view()).items.length,0)
  await tick()
  assert.equal((await view()).items.length,0)
  assert.equal(checks,1)
  live=true
  const row=await store.get(key)
  row.value.board.jobs[0].lastCheck=Date.now()-310000
  await tick()
 }
 assert.equal((await view()).items.length,1)
 await tick()
 assert.equal((await view()).items.length,1)
 assert.equal(checks,scheduled?2:0)
 const board=(await store.get(key)).value
 await service.writeOps('test',{action:'profileVisibility',version:board.version,channel:b.channels[0].id,product:j.product.id,hidden:true})
 assert.equal((await view()).items.length,0)
})
