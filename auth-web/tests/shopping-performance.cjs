const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const ops=load('lib/shoppingOps.ts')
const {nextPlan,strategyFor,planningReport,winners,queueTomorrow,authorizePlan,pickId,validatePlan}=load('lib/shoppingPlanner.ts')
const now=Date.parse('2027-01-02T15:31:00+09:00'),date=ops.day(now+86400000),uuid=()=>crypto.randomUUID()
const approval={enabled:true,confirmed:true,channels:['C01'],limit:1}
function fixture(){
 const b=ops.blank()
 b.channels=b.channels.slice(0,2).map((c,i)=>({...c,account:'youtube'+i,slots:'12:10,20:15'}))
 b.directory='owner'
 b.profiles=b.channels.map(c=>({id:c.id,hidden:[],account:c.account,token:c.id+'page'}))
 b.cp={connection:'partner',autoReport:true,autoSearch:false,videoTags:[],bindings:b.channels.map(c=>({channel:c.id,subId:c.id})),
  report:{start:'2026-12-03',end:'2027-01-01',updated:now-60000,rows:[]}}
 for(let i=1;i<=5;i++){
  const c=b.channels[i<=3?0:1]
  b.products.push({...ops.offer({id:'CP000000'+i,name:'상품'+i,model:'M'+i,category:c.category,demand:i===1?90:40,
   facts:'치수',rights:'사용허가',stock:'in_stock',expires:'2099-01-01',link:'https://link.coupang.com/a/'+i,url:'https://www.coupang.com/vp/products/'+i},'coupang',now),
   cp:{channel:c.id,connection:b.cp.connection,subId:c.id,productId:String(i)}})
 }
 function add(index,click,order,commission,cancel=0,hour=20){
  const p=b.products[index],channel=p.cp.channel,n=b.cp.videoTags.length+1
  const tag={channel,page:channel+'page',video:'video00000'+n,subId:'vid'+n,link:'https://coupa.ng/test'+n,product:p.id,
   since:now-15*86400000,published:Date.parse('2026-10-01T'+hour+':30:00+09:00')}
  b.cp.videoTags.push(tag)
  b.cp.report.rows.push({date:'20261230',trackingCode:'AF',subId:tag.subId,order,click,commission,cancel,gmv:10000})
 }
 return {b,add}
}
test('video-backed offer wins before higher demand and uses supported KST slot, preserving other slots',()=>{
 const {b,add}=fixture()
 add(1,40,6,8000);add(1,40,5,7000);add(0,60,0,0)
 const picks=nextPlan(b,date,now),winner=picks.find(x=>x.performance?.winner)
 assert.equal(winner.product.id,'CP0000002')
 assert.equal(winner.performance.click,80)
 assert.equal(winner.performance.videos,2)
 assert.equal(winner.performance.channelClick,140)
 assert.equal(winner.performance.channelCommission,15000)
 assert.equal(winner.at,'2027-01-03T11:15:00.000Z')
 assert.ok(winner.preferred)
 assert.equal(b.channels[0].slots,'12:10,20:15')
 ops.reserve(b,date,[pickId(winner)],uuid,now,strategyFor(b,now))
 assert.equal(b.jobs[0].plannedAt,winner.at)
 assert.equal(b.jobs[0].performance.commission,15000)
 b.cp.report.rows.length=0
 assert.equal(b.jobs[0].performance.commission,15000)
 assert.equal(ops.production(b.jobs[0],'demo').settings.publication_scope,'save_only')
})
test('shared revenue changes the channel benchmark without making a product a winner',()=>{
 const {b,add}=fixture()
 b.cp.report.rows.push({date:'20261230',trackingCode:'AF',subId:'C01',click:400,order:150,commission:1000000,cancel:0,gmv:20000000})
 assert.equal(strategyFor(b,now).products.size,0)
 add(1,100,4,500)
 const e=strategyFor(b,now).products.get(b.products[1].id)
 assert.equal(e.channelClick,500);assert.equal(e.click,100);assert.equal(e.winner,false)
})
test('small samples, high cancellations, nonpositive commission and missing attribution do not trigger production',()=>{
 for(const [click,order,amount,cancel] of [[2,2,5000,0],[19,10,90000,0],[50,1,4000,0],[50,6,12000,6],[100,5,-150,0],[30,3,0,0]]){
  const {b,add}=fixture();add(1,click,order,amount,cancel)
  assert.equal(winners(b,nextPlan(b,date,now),10,now).length,0)
 }
 for(const mutate of [b=>b.cp.videoTags[0].page='replaced',b=>b.cp.videoTags[0].since=now,b=>b.cp.videoTags[0].channel='C02',b=>b.cp.report.rows[0].subId='foreign']){
  const {b,add}=fixture();add(1,50,7,9000);mutate(b)
  assert.equal(winners(b,nextPlan(b,date,now),10,now).length,0)
 }
})
test('inactive channels, hidden products, stale inventory, rights, duplicates and slot conflicts stay protected',()=>{
 for(const mutate of [
  b=>b.channels[0].active=false,b=>b.products[1].stock='unknown',b=>b.products[1].checked=now-86400001,
  b=>b.products[1].expires='2027-01-02',b=>b.products[1].rights='',b=>b.profiles[0].disabled=true,
  b=>b.profiles[0].hidden.push(b.products[1].id),b=>b.cp.bindings[0].subId='another',
  b=>b.jobs.push({product:b.products[1],channel:b.channels[0],state:'sent',at:new Date(now-7*86400000).toISOString()}),
  b=>b.channels[0].slots.split(',').forEach(t=>b.jobs.push({product:b.products[0],channel:b.channels[0],state:'publishing',at:new Date(date+'T'+t+':00+09:00').toISOString()}))
 ]){
  const {b,add}=fixture();add(1,100,10,16000);mutate(b)
  assert.ok(!nextPlan(b,date,now).some(x=>x.product.id===b.products[1].id),String(mutate))
 }
})
test('approval, channel scope, time window and once per day ledger survive retries, no publication',()=>{
 const {b,add}=fixture();add(1,100,10,16000);add(3,100,15,34000)
 assert.equal(queueTomorrow(b,uuid,now),0)
 assert.throws(()=>authorizePlan(b,{...approval,confirmed:false},now))
 assert.throws(()=>authorizePlan(b,{...approval,channels:['unknown']},now))
 authorizePlan(b,approval,now-3600000)
 assert.equal(queueTomorrow(b,uuid,now-120000),0)
 assert.equal(queueTomorrow(b,uuid,now),1)
 assert.equal(queueTomorrow(b,uuid,now+60000),0)
 assert.equal(b.jobs.length,1)
 assert.equal(b.jobs[0].channel.id,'C01')
 assert.equal(b.jobs[0].state,'queued')
 assert.equal(b.jobs[0].automatic,true)
 assert.equal(b.jobs[0].approved,undefined)
 assert.equal(b.jobs[0].post,undefined)
 authorizePlan(b,{enabled:false},now)
 authorizePlan(b,approval,now)
 assert.equal(queueTomorrow(b,uuid,now),0)
})
test('fresh 30-day planning snapshot survives custom analysis and stale data blocks recurring starts',()=>{
 const {b,add}=fixture();add(1,60,6,12000)
 const r=b.cp.report
 b.cp.report={...r,start:'2026-12-27',rows:[]}
 assert.equal(planningReport(b,now),undefined)
 b.cp.planning=r
 assert.equal(planningReport(b,now),r)
 authorizePlan(b,approval,now)
 b.cp.reportError='offline'
 assert.equal(queueTomorrow(b,uuid,now),0)
 assert.equal(b.recurring.last,undefined)
 delete b.cp.reportError
 assert.equal(queueTomorrow(b,uuid,now),1)
 assert.equal(planningReport(b,now+3*86400000),undefined)
})
test('manual spend, pause and changes to the approved contract cannot be bypassed',()=>{
 const {b,add}=fixture();add(1,60,6,12000)
 b.budget=b.unit
 assert.throws(()=>authorizePlan(b,{...approval,limit:2},now))
 authorizePlan(b,approval,now)
 b.paused=true
 assert.equal(queueTomorrow(b,uuid,now),0)
 b.paused=false
 b.jobs.push({product:b.products[2],channel:b.channels[0],state:'running',cost:b.unit,created:now,at:new Date(now).toISOString()})
 assert.equal(queueTomorrow(b,uuid,now),0)
 assert.equal(b.jobs.length,1)
 for(const mutate of [b=>b.channels[0].slots='20:00',b=>b.channels[0].account='new',b=>b.unit++,b=>b.budget++,b=>delete b.cp]){
  const other=structuredClone(b);mutate(other);validatePlan(other)
  assert.ok(!other.recurring.enabled)
 }
})

test('cron persists each approved occurrence before launching production, then waits for review',async t=>{
 const ts=require('typescript'),fs=require('node:fs')
 const {b,add}=fixture();add(1,60,7,8000)
 t.mock.method(Date,'now',()=>now)
 const rows=new Map(),out={},owner='fixture',ptr='air_shopping_ops_v1:'+JSON.stringify(owner)
 class Store{
  async get(key){return rows.get(key)}
  unpack(r){return structuredClone(r.value)}
  async insert(key,value){if(rows.has(key))return null;const row={key,value:structuredClone(value)};rows.set(key,row);return row}
  async cas(row,value){if(rows.get(row.key)!==row)return null;rows.delete(row.key);return this.insert(row.key,value)}
 }
 await new Store().insert('shoppingops',{board:b,version:0,lease:0})
 const runs=[]
 const db={from(){return {select(){return this},like(){return this},order(){return this},limit(){return {data:[rows.get(ptr)]}},
  eq(){return this},in(){return {data:runs}},maybeSingle(){return {data:{notes:[]}}}}}}
 const mocks={
  './shoppingPlanner':load('lib/shoppingPlanner.ts'),'./shoppingHistory':{trackProfiles:()=>false},'./shoppingProfiles':load('lib/shoppingProfiles.ts'),'./shoppingOps':ops,
  './shoppingCoupang':{scheduled:b=>b.cp.autoReport,autoCoupang:async()=>{}},
  './supabaseAdmin':{supabaseAdmin:db},'./shoppingProductSource':{publicProductUrl:ops.https},
  './socialPublishingStore':{SocialStore:Store,socialKey:(o,k)=>k,socialHash:JSON.stringify},
  './socialPublishingService':{SocialPublishingService:class{
   async state(){return {channels:[{id:'youtube',settings:{enabled:true},account:{id:b.channels[0].account}}],additional:[]}}
   oauth={access:async(o,provider,series,slot)=>({id:slot,provider,access_token:'test'})}
  }},
  './stdShoppingProduction':{async startShoppingProduction(o,input){
   const saved=rows.get('shoppingops').value.board
   assert.equal(saved.recurring.last,ops.day(now))
   assert.equal(saved.jobs[0].id,input.id)
   assert.equal(saved.jobs[0].state,'queued')
   assert.equal(input.settings.publication_scope,'save_only')
   runs.push({id:'run',plan_id:input.id,state:'completed',final_asset_id:'asset',final_sha256:'sha',project_id:'project'})
   return runs[0]
  }}
 }
 new Function('exports','require',ts.transpileModule(fs.readFileSync('lib/shoppingOpsService.ts','utf8'),{compilerOptions:{module:1,target:9}}).outputText)(out,id=>mocks[id]||require(id))
 await out.writeOps(owner,{action:'performancePlan',version:0,...approval})
 assert.equal(runs.length,0)
 assert.equal((await out.runOps()).processed,1)
 assert.equal((await out.runOps()).processed,1)
 assert.equal((await out.runOps()).processed,1)
 const jobs=rows.get('shoppingops').value.board.jobs
 assert.equal(jobs.length,1);assert.equal(runs.length,1)
 assert.equal(jobs[0].state,'review');assert.equal(jobs[0].post,undefined)
 assert.equal(jobs[0].product.id,b.products[1].id)
})
