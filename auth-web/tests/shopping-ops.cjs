const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const ops=load('lib/shoppingOps.ts'),settings=load('lib/stdShoppingSettings.ts')
const now=Date.parse('2027-01-01T00:00:00Z'),date='2027-01-02'
const make=(id=1,name='싱크대 선반',model='A'+id)=>ops.offer({id:'P'+id,model,name,category:'주방',rights:'license',facts:'width 10 cm',url:'https://example.org/p/'+id,link:'https://example.org/order/'+id,expires:date,stock:'in_stock'},'test',now)
function fixture(){
 const b=ops.blank()
 b.products=[make(),make(2,'케이블 홀더'),make(3,'트렁크 수납함')]
 return b
}
const key=x=>[x.channel.id,x.product.id,x.at].join('|')
test('3 channel allocation, Korean time, production contracts, no implicit publication',()=>{
 const b=fixture(),p=ops.plan(b.channels,b.products,[],date,now)
 assert.equal(p.length,3)
 assert.equal(p[0].at,'2027-01-02T03:10:00.000Z')
 for(const x of p){
  const r=settings.validatedShoppingSettings(ops.production(x,'abc').settings)
  assert.equal(r.publication_scope,'save_only')
  assert.equal(r.target_seconds,x.channel.seconds)
  assert.equal(r.video_scene_count,0)
 }
 ops.reserve(b,date,p.map(key),()=>crypto.randomUUID(),now)
 assert.equal(b.jobs.length,3)
 assert.throws(()=>ops.reserve(b,date,p.map(key),()=>crypto.randomUUID(),now))
 assert.equal(ops.plan(b.channels,b.products,b.jobs,'2027-01-03',now).length,0)
})
test('13 channel slots, identical models, account collisions and spending limits',()=>{
 const b=fixture()
 b.channels=ops.channels(Array.from({length:13},(_,i)=>({...b.channels[0],name:'N'+i,id:'C'+i})))
 const ps=Array.from({length:13},(_,i)=>make(i+1))
 assert.equal(ops.plan(b.channels,ps,[],date,now).length,13)
 assert.equal(ops.plan(b.channels,[make(),make(4,'싱크대 선반','A-1')],[],date,now).length,1)
 assert.throws(()=>ops.channels(b.channels.map(c=>({...c,account:'same'}))))
 b.budget=100
 assert.throws(()=>ops.reserve(b,date,ops.plan(b.channels,b.products,[],date,now).map(key),()=>'',now),/한도/)
 assert.equal(b.jobs.length,0)
})
test('rights, stale inventory, unknown stock and link changes fail closed',()=>{
 for(const patch of [{stock:'unknown'},{rights:''},{expires:'2027-01-01'},{link:''},{facts:''},{model:''},{checked:now-86400001}]){
  assert.equal(ops.plan(ops.defaults(),[{...make(),...patch}],[],date,now).length,0)
 }
 const b=fixture(),pick=ops.plan(b.channels,b.products,[],date,now)[0]
 ops.merge(b,[{...make(),link:'https://example.org/different'}])
 assert.match(ops.current(b,pick),/변경/)
 assert.throws(()=>ops.https('https://127.0.0.1/'))
 assert.throws(()=>ops.merge(b,[make(),make()]))
})

test('owner-scoped board runs approved picks serially and never publishes on render completion',async()=>{
 const ts=require('typescript'),fs=require('node:fs')
 const out={},rows=new Map(),runs=[],sent=[]
 let rev=0
 class MemoryStore{
  unpack(row){return structuredClone(row.value)}
  async get(key){return rows.get(key)||null}
  async insert(key,value){if(rows.has(key))return null;const row={key,value:structuredClone(value),updated_at:++rev};rows.set(key,row);return row}
  async cas(row,value){if(rows.get(row.key)!==row)return null;rows.delete(row.key);return this.insert(row.key,value)}
 }
 const db={from(table){return {select(){return this},eq(){return this},in(){return {data:runs}},maybeSingle(){assert.equal(table,'std_project_assets');return {data:{notes:['QA']}}}}}}
 const mocks={
  './shoppingPlanner':load('lib/shoppingPlanner.ts'),'./shoppingHistory':load('lib/shoppingHistory.ts'),'./shoppingProfiles':load('lib/shoppingProfiles.ts'),'./shoppingCoupang':{scheduled:()=>false,autoCoupang:async()=>{},preserveCoupang:()=>{}},'./shoppingOps':ops,'./supabaseAdmin':{supabaseAdmin:db},'./socialPublishingStore':{SocialStore:MemoryStore,socialKey:(o,k)=>o+':'+k,socialHash:JSON.stringify},
  './shoppingProductSource':{publicProductUrl:ops.https},
  './stdShoppingProduction':{startShoppingProduction:async(owner,b)=>{
   const row={plan_id:b.id,id:'run-'+b.id,state:'working',revision:1};runs.push(row);return row}},
  './socialPublishingService':{SocialPublishingService:class{
   async state(){return {channels:[],additional:[]}}
   async shoppingPreview(p,project,asset,sha,account,content){return {source:{sha256:sha},preview_id:'preview',account:{id:account},content,expires_at:Date.now()+60000}}
   async shoppingStart(p,v){sent.push(v);return {id:'published',revision:1}}
  }}
 }
 new Function('exports','require',ts.transpileModule(fs.readFileSync('lib/shoppingOpsService.ts','utf8'),{compilerOptions:{module:1,target:9}}).outputText)(out,id=>mocks[id]||require(id))
 const owner='fake@air.invalid',read=()=>out.readOps(owner)
 const send=async(action,input={})=>out.writeOps(owner,{action,version:(await read()).version,...input})
 const c=ops.defaults();c[0].account='fixture'
 await send('config',{channels:c,unit:1200,budget:5000})
 const items=fixture().products.map(p=>({...p,expires:'2099-01-01'}))
 const {board}=await send('products',{items})
 assert.equal((await out.readOps('other@air.invalid')).board.products.length,0)
 await assert.rejects(out.writeOps(owner,{version:0,action:'pause',paused:true}))
 const date=ops.day(Date.now()+86400000),ids=ops.plan(c,board.products,[],date).map(key)
 await assert.rejects(send('reserve',{date,ids}))
 await send('reserve',{date,ids,confirmed:true})
 assert.equal(runs.length,1)
 await send('tick');assert.equal(runs.length,1)
 Object.assign(runs[0],{state:'completed',final_asset_id:'asset',final_sha256:'sha',project_id:'project'})
 const j=(await send('tick')).board.jobs[0]
 assert.equal(runs.length,2);assert.equal(j.state,'review');assert.equal(sent.length,0)
 await send('preview',{id:j.id,title:j.product.name,privacy:'private',body:ops.disclosure+' '+j.product.id})
 await send('publish',{items:[{id:j.id,preview:'stale'}],confirmed:true})
 assert.equal(sent.length,0)
 await send('publish',{items:[{id:j.id,preview:'preview'}],confirmed:true})
 assert.equal(sent.length,1)
 await send('publish',{items:[{id:j.id,preview:'preview'}],confirmed:true})
 assert.equal(sent.length,1)
})
