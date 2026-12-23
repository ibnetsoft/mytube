const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),{createHash}=require('node:crypto')
function load(file,deps={}){const e={};new Function('exports','require',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:1,target:9}}).outputText)(e,n=>n in deps?deps[n]:require(n));return e}
const {createChatRowCache,serializeChatSnapshot}=load('lib/stdAiChatRowCache.ts')
test('encoded full and delta responses keep exact data and do not reserialize unchanged large records',()=>{
 const cache=createChatRowCache(),row={poll_revision:'one'},value={id:'quoted"id',result:'대본\\\n'.repeat(30000),delivery:{registered:true}}
 const record=cache.project('owner',row,{},()=>value),state={tasks:{['quoted"id']:record.value},actions:[{id:'other',detail:'fresh'}],messages:[{seq:1,text:'보존'}],delta:false,task_versions:{id:record.version}}
 const expected=JSON.stringify(state)
 assert.deepEqual(JSON.parse(serializeChatSnapshot(state)),JSON.parse(expected))
 assert.deepEqual(JSON.parse(serializeChatSnapshot({...state,tasks:{},actions:[],delta:true})),JSON.parse(JSON.stringify({...state,tasks:{},actions:[],delta:true})))
 let encoded=0;const custom=cache.project('owner',{poll_revision:'two'},{},()=>({toJSON(){encoded++;return{text:'unchanged'}}}));assert.equal(encoded,1)
 for(let i=0;i<3;i++)assert.equal(JSON.parse(serializeChatSnapshot({tasks:{id:custom.value},actions:[],messages:[]})).tasks.id.text,'unchanged')
 assert.equal(encoded,1)
})
test('projection reuses exact current row only; owner, revision, delivery and parent changes invalidate',()=>{
 const cache=createChatRowCache(),row={poll_revision:'one',updated_at:'same-time',result:'large'.repeat(20000)},link={registered:false},make=()=>({result:row.result,delivery:{...link}})
 const first=cache.project('owner',row,link,make),again=cache.project('owner',row,link,()=>{throw Error('unchanged payload must not be projected again')})
 assert.strictEqual(first,again);assert.equal(first.version,createHash('sha256').update(JSON.stringify(first.value)).digest('base64url').slice(0,22))
 link.registered=true;const delivered=cache.project('owner',row,link,make);assert.notEqual(delivered.version,first.version)
 row.poll_revision='two';row.result='cancelled';assert.notEqual(cache.project('owner',row,link,make).version,delivered.version)
 assert.notStrictEqual(cache.project('other-owner',row,link,make),cache.project('owner',row,link,make))
 const noRevision={result:'same'};let builds=0;for(let i=0;i<2;i++)cache.project('owner',noRevision,{},()=>{builds++;return{result:'same'}});assert.equal(builds,2)
})
function queueFixture(rows,error=null,state='completed'){
 const operations=[];let imports=0,processed=[]
 const db={from(table){let op={table,filters:[]};const q={select(){op.kind='read';return q},like(k,v){op.like=[k,v];return q},order(){return q},limit(n){op.limit=n;return q},abortSignal(){return q},eq(k,v){op.filters.push([k,v]);return q},delete(){op.kind='delete';return q},update(value){op.kind='update';op.patch=value;return q},then(resolve,reject){operations.push(op);return Promise.resolve(op.kind==='read'?{data:rows,error}:{error:null}).then(resolve,reject)}};return q}}
 class Service{async process(p,id){processed.push({p,id});if(state==='throw')throw Error('retry');return{state}}}
 const mod=load('lib/commerceImportQueue.ts',{'./supabaseAdmin':{supabaseAdmin:db},'./commerceImportService':{get CommerceImportService(){imports++;return Service}}})
 return{run:mod.processCommerceImports,operations,get imports(){return imports},processed}
}
test('empty or failed import queue never loads Excel/image/market engine',async()=>{
 const empty=queueFixture([]);assert.deepEqual(await empty.run(),{processed:[]});assert.equal(empty.imports,0);assert.equal(empty.operations.length,1);assert.equal(empty.operations[0].limit,1)
 const broken=queueFixture([],Error('db'));await assert.rejects(broken.run());assert.equal(broken.imports,0)
})
test('queued imports preserve source owner and CAS cleanup or rotation, including retry',async()=>{
 const entry={key:'commerce_import_queue_v1:scoped',value:JSON.stringify({owner:'owner@test',id:'import-one',token:'queue-version'})}
 for(const state of ['completed','queued','running','market_queueing','throw']){
  const f=queueFixture([entry],null,state),r=await f.run();assert.equal(f.imports,1);assert.deepEqual(f.processed,[{p:{owner:'owner@test',external:false},id:'import-one'}])
  const mutation=f.operations[1];assert.equal(mutation.kind,state==='completed'?'delete':'update');assert.deepEqual(mutation.filters,[['key',entry.key],['value',entry.value]])
  assert.equal(r.processed[0].state,state==='throw'?'retry_later':state)
 }
})
