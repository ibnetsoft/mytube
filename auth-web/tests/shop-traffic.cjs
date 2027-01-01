const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const {tickets,recordEvent,traffic}=load('lib/shopTraffic.ts')
const {shoppingMetrics,conversion}=load('lib/shoppingMetrics.ts'),ops=load('lib/shoppingOps.ts')
process.env.SOCIAL_PUBLISH_ENCRYPTION_KEY='local-traffic-fixture'
const dir='a'.repeat(24),page='b'.repeat(24),alt='c'.repeat(24),slug=dir+page
const now=Date.parse('2027-01-01T12:40:00Z'),start='2026-12-30',end='2027-01-01'
const product='CP0000001',video='oldVideo_01',visitor='1'.repeat(32)
function fixture(){
 const b=ops.blank()
 b.directory=dir
 b.profiles=[{id:'C01',token:page,account:'A',hidden:[]},{id:'C02',token:alt,account:'B',hidden:[]}]
 const rows=new Map()
 const store={
  unpack:r=>structuredClone(r.value),get:async k=>rows.get(k),
  async insert(key,value){if(rows.has(key))return null;const r={key,value};rows.set(key,r);return r},
  async cas(r,value){if(rows.get(r.key)!==r)return null;const v={key:r.key,value};rows.set(r.key,v);return v}
 }
 const db={from:()=>({
  select(){return this},gt(k,val){this.from=val;return this},lt(k,val){this.to=val;return this},
  order(){return this},limit(n){this.count=n;return this},
  abortSignal(){return {data:[...rows.values()].filter(r=>r.key>this.from&&r.key<this.to).sort((x,y)=>x.key<y.key?-1:1).slice(0,this.count)}}
 })}
 function session(address=slug,at=now){
  const t=tickets(address,[{id:product,video}],at)
  return (seq,overrides={},headers={},clock=at)=>{
   const body=JSON.stringify({session:t.session,visitor,seq,proof:seq?t.clicks[0]:t.view,...(seq?{product,video}:{}),...overrides})
   return recordEvent(new Request('https://studio.airing.work/shop/'+address,{method:'POST',body,headers:{origin:'https://studio.airing.work','content-type':'application/json','content-length':String(body.length),...headers}}),address,store,clock)
  }
 }
 return {b,rows,session,stats:(s=start,e=end)=>traffic(store,db,b,s,e,now)}
}
test('signed traffic events deduplicate browser, view, replay and preserve concurrent clicks',async()=>{
 const {session,stats,rows}=fixture(),a=session()
 await Promise.all([a(1),a(0),a(1),a(0),a(2)])
 await session()(0)
 await session(dir+alt)(0)
 await session()(0,{visitor:'2'.repeat(32)})
 const r=await stats()
 assert.deepEqual([r.views,r.visitors,r.clicks],[4,2,2])
 assert.equal(r.channels.find(c=>c.channel==='C01').visitors,2)
 assert.deepEqual(r.items,[{channel:'C01',product,video,clicks:2}])
 assert.ok(!JSON.stringify([...rows]).includes(visitor))
 assert.ok(!JSON.stringify(r).includes(page))
})
test('foreign origin, stale signatures, edits, unsupported counters and opt-outs cannot inflate counts',async()=>{
 const {session,stats}=fixture(),a=session()
 for(const changes of [{video:'12345678901'},{product:'CP0000002'},{proof:'f'.repeat(32)},{seq:101},{visitor:'not-a-visitor'}])
  await assert.rejects(a(1,changes))
 await assert.rejects(a(0,{}, {origin:'https://unauthorized.invalid'}))
 await assert.rejects(a(0,{}, {},now+7*3600000))
 for(const h of [{dnt:'1'},{'sec-gpc':'1'},{'user-agent':'Crawler'}])await a(0,{},h)
 assert.equal((await stats()).views,0)
})
test('KST dates, visitor dedup across days, owner isolation and bounded reporting',async()=>{
 const {session,stats}=fixture()
 await session(slug,Date.parse('2026-12-31T14:59:59Z'))(0)
 await session(slug,Date.parse('2026-12-31T15:00:00Z'))(0)
 await session('e'.repeat(24)+page)(0)
 const r=await stats()
 assert.deepEqual([r.views,r.visitors],[2,1])
 assert.equal((await stats(end,end)).views,1)
 await assert.rejects(stats('2026-11-01',end))
 await assert.rejects(stats('2026-12-32',end))
})
test('channel plus video ID attribution, no double counting, unknown rows and negative commissions',async()=>{
 const {b,session,stats}=fixture()
 await session()(1)
 const row=(subId,click,order,commission,date='20270101')=>({subId,click,order,commission,cancel:1,gmv:500,date,trackingCode:'AF1'})
 b.cp={bindings:[{channel:'C01',subId:'shared'}],videoTags:[{page,channel:'C01',subId:'dedicated',product,video,since:now,link:'https://coupa.ng/example'}],
  report:{start,end,rows:[row('shared',60,3,1300),row('dedicated',40,2,700),row('dedicated',0,0,-100),row('',3,1,20),row('other',12,3,100),row('dedicated',1,1,5,'20261231')]}}
 const traffic=await stats(),a=shoppingMetrics(b,traffic,start,end)
 assert.equal(a.channels[0].metrics.commission,1900)
 assert.equal(a.items[0].metrics.commission,600)
 assert.equal(a.items[0].clicks,1)
 assert.equal(conversion(a.items[0].metrics),5)
 assert.equal(conversion(a.channels[0].metrics),5)
 assert.equal(a.unattributed.commission,125)
 assert.equal(a.assigned.commission+a.unattributed.commission,a.all.commission)
 assert.equal(conversion(a.channels[1].metrics),null)
 assert.equal(shoppingMetrics(b,traffic,'2026-12-01','2026-12-02').covered,false)
 b.profiles[0].token='new'
 assert.equal(shoppingMetrics(b,traffic,start,end).items[0].metrics.commission,0)
})

test('retiring a channel ID preserves its channel but changing the linked account removes attribution',async()=>{
 const {b,stats}=fixture()
 b.directory=dir
 b.cp={bindings:[{channel:'C01',subId:'old'}],report:{start,end,rows:[
    {date:'20270101',trackingCode:'AF1',subId:'old',click:10,order:1,cancel:0,commission:200,gmv:5000}
 ]}}
 ops.rememberBindings(b)
 b.cp.bindings[0].subId='new'
 assert.equal(shoppingMetrics(b,await stats(),start,end).channels[0].metrics.commission,200)
 b.channels[0].account='replaced'
 await load('lib/shoppingProfiles.ts').prepareProfiles({},'board',b)
 assert.deepEqual(b.cp.bindings,[])
 const r=shoppingMetrics(b,await stats(),start,end)
 assert.equal(r.channels[0].metrics.commission,0)
 assert.equal(r.unattributed.commission,200)
})
test('uncached pagination reads over 32 daily buckets and excludes unrelated directories',async()=>{
 const {session,stats}=fixture()
 for(let i=0;i<180;i++){
  await session(slug,now-(i%3)*86400000)(0)
 }
 const r=await stats()
 assert.equal(r.views,180);assert.equal(r.visitors,1)
})
test('cleanup scopes deletion to traffic records beyond the retention period',async()=>{
 const {expireTraffic}=load('lib/shopTraffic.ts'),args=[]
 await expireTraffic({from(name){args.push(name);return {delete(){return this},gte(...a){args.push(a);return this},lt(...a){args.push(a);return this},abortSignal(){return {}}}}},now)
 assert.deepEqual(args,['global_settings',['key','air_shop_stats_v1:'],['key','air_shop_stats_v1;'],['updated_at',new Date(now-35*86400000).toISOString()]])
})
