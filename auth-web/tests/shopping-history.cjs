const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const h=load('lib/shoppingHistory.ts'),ops=load('lib/shoppingOps.ts')
const now=Date.now(),id='oldVideo_01',other='oldVideo_02'
function fixture(){
 const b=ops.blank(),c=b.channels[0]
 c.account='channel'
 const page={id:c.id,account:c.account,token:'tok',hidden:[]}
 b.profiles=[page]
 b.cp={connection:'cp-account',bindings:[{channel:c.id,subId:'track'}]}
 const p={id:'CP123ABCD',name:'슬라이딩 주방 수납 선반',model:'123',stock:'in_stock',rights:'licensed',facts:'size',
  expires:'2099-01-01',link:'https://link.coupang.com/a/abc',url:'https://www.coupang.com/vp/products/123?itemId=11',
  cp:{channel:c.id,productId:'123',connection:b.cp.connection,subId:'track'}}
 b.products.push(p)
 const video=(key=id)=>({id:key,contentDetails:{duration:'PT1M55S'},fileDetails:{videoStreams:[{widthPixels:1080,heightPixels:1920}]},
  snippet:{title:'주방 영상',channelId:c.account,description:'제품 번호 '+p.id,publishedAt:new Date(now-(key===id?60000:120000)).toISOString()},
  status:{uploadStatus:'processed',privacyStatus:'public'}})
 const access=async channel=>{assert.equal(channel,c.account);return 'fixture'}
 const records=new Map([[id,video()]]),paths=[]
 let fail=false,next=false
 const mock=async (raw,init)=>{
  const u=new URL(raw),name=u.pathname.split('/').pop(),params=u.searchParams
  paths.push(name)
  assert.equal(u.hostname,'www.googleapis.com')
  assert.equal(init.headers.Authorization,'Bearer fixture')
  assert.equal(init.cache,'no-store')
  assert.equal(params.get('fields').split('(').length,params.get('fields').split(')').length)
  if(fail)return Response.json({error:{message:'fixture'}},{status:403})
  if(name==='channels')return Response.json({items:[{id:c.account,contentDetails:{relatedPlaylists:{uploads:'playlist'}}}]})
  if(name==='playlistItems'){
   assert.equal(params.get('playlistId'),'playlist')
   const keys=next?[params.get('pageToken')?other:id]:[...records.keys()]
   return Response.json({items:keys.map(videoId=>({contentDetails:{videoId}})),nextPageToken:next&&!params.get('pageToken')?'cursor':undefined})
  }
  assert.equal(name,'videos')
  const ids=params.get('id').split(',')
  assert.ok(ids.length<=50)
  return Response.json({items:ids.map(k=>records.get(k)).filter(Boolean)})
 }
 const tick=async(ms=0,force=false)=>h.refreshProfiles(b,access,force?c.id:undefined,now+ms)
 const visible=(ms=0)=>ops.profileItems(b,page,now+ms)
 return {b,p,c,page,records,video,tick,visible,paths,mock,access,fail:()=>fail=true,paginate:()=>next=true}
}
function scenario(name,run){
 test(name,async t=>{
  const f=fixture()
  t.mock.method(globalThis,'fetch',f.mock)
  await run(f)
 })
}
test('exact variant, tracking URL, code, unique product name, conflicting hints',()=>{
 const {p}=fixture(),pair=[p,{...p,id:'CP2222222',name:'슬라이딩 주방 수납 선반 대형',url:p.url+'2',link:p.link+'2'}]
 for(const text of [p.id.toLowerCase(),p.link,p.url+'&tracking=1',p.name,'#'+p.id+' '+p.link])
  assert.equal(h.matchProduct(pair,text).product.id,p.id)
 for(const text of [p.id+' '+pair[1].link,p.id+' CP6666666',p.id+'1',p.url+'3','주방 수납 선반',p.link+'3'])
  assert.equal(h.matchProduct(pair,text).product,undefined,text)
 assert.equal(h.matchProduct([p,{...p,id:'CP2222222'}],p.name).product,undefined)
})
test('historical duration, portrait, square, rotation and uncertain dimensions',()=>{
 const v=fixture().video(),stream=v.fileDetails.videoStreams[0]
 assert.equal(h.shortFormat(v),'short')
 stream.widthPixels=2000
 assert.equal(h.shortFormat(v),'skip')
 stream.rotation='clockwise'
 assert.equal(h.shortFormat(v),'short')
 stream.widthPixels=1920
 assert.equal(h.shortFormat(v),'short')
 v.snippet.publishedAt='2023-01-01T00:00:00Z'
 assert.equal(h.shortFormat(v),'skip')
 v.contentDetails.duration='PT59S'
 delete v.fileDetails
 assert.equal(h.shortFormat(v),'review')
 v.contentDetails.duration='PT3M1S'
 assert.equal(h.shortFormat(v),'skip')
})
scenario('paged import runs without pending uploads, deduplicates, falls back and restores',async f=>{
 const {records,video,tick,b,page,visible}=f
 f.paginate()
 records.set(other,video(other))
 assert.ok(h.trackProfiles(b))
 await tick()
 assert.equal(page.history.cursor,'cursor')
 assert.equal(visible()[0].video,id)
 await tick(300000)
 assert.equal(page.history.scanned,2)
 assert.equal(page.history.videos.length,2)
 assert.equal(visible().length,1)
 records.get(id).status.privacyStatus='private'
 await tick(930000)
 assert.equal(visible()[0].video,other)
 records.delete(other)
 await tick(1560000)
 assert.deepEqual(visible(),[])
 records.get(id).status.privacyStatus='public'
 await tick(2200000)
 assert.equal(visible()[0].video,id)
 records.get(id).status.privacyStatus='unlisted'
 await tick(2820000)
 assert.deepEqual(visible(),[])
})
scenario('older AIR uploads use approved account and canonical post ID, never a description guess',async f=>{
 const {b,c,p,records,tick,visible}=f
 records.get(id).snippet.description='unknown'
 const j={state:'sent',product:structuredClone(p),approved:1,channel:structuredClone(c),remote:'https://www.youtube.com/watch?v='+id}
 b.jobs.push(j)
 await tick()
 assert.equal(visible()[0].id,p.id)
 assert.equal(j.publication,'verified_public')
 records.delete(id)
 await tick(620000)
 assert.equal(j.publication,'verified_unavailable')
 assert.deepEqual(visible(),[])
 records.set(id,f.video())
 await tick(1240000)
 assert.equal(visible()[0].id,p.id)
})
scenario('failed API calls preserve records temporarily and expired checks fail closed',async f=>{
 await f.tick()
 f.fail()
 await f.tick(620000)
 assert.ok(f.page.history.error)
 assert.equal(f.visible(620000).length,1)
 assert.deepEqual(f.visible(86400001),[])
})
scenario('foreign videos never bind and cannot alter verified state',async f=>{
 await f.tick()
 f.records.get(id).snippet.channelId='foreign'
 await f.tick(650000)
 assert.ok(f.page.history.error)
 assert.equal(f.page.history.videos[0].checked,now)
 await assert.rejects(h.bindHistory(f.b,f.access,{channel:f.c.id,video:id,product:f.p.id,confirmed:true}))
})
scenario('unmatched public Shorts require confirmation and a fresh ownership and visibility check',async f=>{
 const {b,p,c,records,visible,access}=f
 records.get(id).snippet.description='아무 상품번호도 없는 영상'
 await f.tick()
 assert.deepEqual(visible(),[])
 const input={channel:c.id,video:id,product:p.id,confirmed:true}
 await assert.rejects(h.bindHistory(b,access,{...input,confirmed:false}))
 records.get(id).status.privacyStatus='private'
 await assert.rejects(h.bindHistory(b,access,input))
 records.get(id).status.privacyStatus='public'
 await h.bindHistory(b,access,input)
 assert.equal(visible()[0].video,id)
 p.link='https://coupa.ng/another'
 assert.deepEqual(visible(),[])
})
scenario('incomplete metadata, landscape and unpublished videos do not register',async f=>{
 delete f.records.get(id).fileDetails
 const horizontal=f.video(other)
 horizontal.fileDetails.videoStreams[0].widthPixels=2500
 f.records.set(other,horizontal)
 const hidden=f.video('oldVideo_03')
 hidden.status.privacyStatus='private'
 f.records.set(hidden.id,hidden)
 await f.tick()
 assert.equal(f.page.history.videos.length,1)
 assert.equal(f.page.history.videos[0].method,'세로 영상 확인')
 assert.deepEqual(f.visible(),[])
})
scenario('all linked entries monitored in fair batches even when there are over 50',async f=>{
 f.page.history={scanned:70,finished:now,videos:Array.from({length:70},(_,i)=>({video:'video_'+String(i).padStart(5,'0'),checked:0,product:f.p.id}))}
 await f.tick()
 assert.equal(f.page.history.videos.filter(v=>v.checked).length,50)
 await f.tick(300000)
 assert.equal(f.page.history.videos.filter(v=>v.checked).length,70)
})

scenario('opening an existing idle board schedules checks and cron keeps watching after the last upload',async f=>{
 const ts=require('typescript'),fs=require('node:fs')
 const rows=new Map(),service={},owner='owner@fixture.invalid',boardKey='shoppingops',ptr='air_shopping_ops_v1:'+JSON.stringify(owner)
 f.b.directory='key'
 class Store{
  async get(key){return rows.get(key)||null}
  unpack(r){return structuredClone(r.value)}
  async insert(key,value){if(rows.has(key))return null;const r={key,value:structuredClone(value)};rows.set(key,r);return r}
  async cas(r,value){if(rows.get(r.key)!==r)return null;rows.delete(r.key);return this.insert(r.key,value)}
  async remove(r){rows.delete(r.key)}
 }
 const s=new Store()
 await s.insert(boardKey,{board:f.b,version:1,lease:0})
 await s.insert('accounts',{id:'other'})
 const db={from(){return {select(){return this},like(){return this},order(){return this},limit(){return {data:[rows.get(ptr)]}}}}}
 const mocks={
  './shoppingPlanner':load('lib/shoppingPlanner.ts'),'./shoppingHistory':h,'./shoppingProfiles':load('lib/shoppingProfiles.ts'),'./shoppingOps':ops,
  './shoppingCoupang':{scheduled:()=>false,autoCoupang:async()=>{}},
  './supabaseAdmin':{supabaseAdmin:db},'./stdShoppingProduction':{},'./shoppingProductSource':{},
  './socialPublishingStore':{SocialStore:Store,socialKey:(o,k)=>k,socialHash:JSON.stringify},
  './socialPublishingService':{SocialPublishingService:class{
   async state(){return {channels:[],additional:[]}}
   oauth={access:async(o,provider,series,slot)=>{
    assert.equal(o,owner);assert.equal(slot,f.c.account)
    return {provider,id:slot,access_token:'fixture'}
   }}
  }}
 }
 new Function('exports','require',ts.transpileModule(fs.readFileSync('lib/shoppingOpsService.ts','utf8'),{compilerOptions:{module:1,target:9}}).outputText)(service,id=>mocks[id]||require(id))
 await service.readOps(owner)
 assert.ok(rows.has(ptr))
 assert.deepEqual(await service.runOps(),{processed:1,failed:0})
 assert.ok(rows.has(ptr))
 const saved=rows.get(boardKey).value.board
 assert.equal(ops.profileItems(saved,saved.profiles[0]).length,1)
 f.records.delete(id)
 saved.profiles[0].history.attempt=0
 saved.profiles[0].history.videos[0].checked=0
 assert.deepEqual(await service.runOps(),{processed:1,failed:0})
 const result=rows.get(boardKey).value.board
 assert.deepEqual(ops.profileItems(result,result.profiles[0]),[])
 assert.ok(rows.has(ptr))
})
