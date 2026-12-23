const test=require('node:test'),assert=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs')
const source=fs.readFileSync('lib/stdAiChatProductionRuns.ts','utf8'),tree=ts.createSourceFile('runs.ts',source,ts.ScriptTarget.Latest,true)
function fn(name,deps){const text=tree.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name.text===name).getText(tree),e={};new Function('exports',...Object.keys(deps),ts.transpileModule(text,{compilerOptions:{module:1,target:9}}).outputText)(e,...Object.values(deps));return e[name]}
test('fresh active child can be observed without checkpoints; cancellation, terminal and mismatched bindings still run',()=>{
 const waiting=fn('waitingProductionChild',{}),run={cancel_requested:false,state:'running',stage:'script',current_request_id:'owned-child',child:{id:'owned-child',state:'working'}}
 assert.equal(waiting(run),true)
 for(const patch of [{cancel_requested:true},{cancel_requested:undefined},{state:'cancelling'},{stage:'voice'},{child:{id:'other-child',state:'working'}},...['completed','failed','interrupted','cancel_pending','cancelled','result_failed'].map(state=>({child:{id:'owned-child',state}}))])assert.equal(waiting({...run,...patch}),false)
})
test('targeted batch stops at a waiting boundary, but continues actual stage changes and preserves global fairness',async()=>{
 let calls=0;const batch=fn('processProductionRunBatch',{processProductionRuns:async()=>{calls++;return{processed:'run',progressed:false}}})
 assert.deepEqual(await batch('run',true),{processed:['run']});assert.equal(calls,1)
 calls=0;await batch();assert.equal(calls,8,'A global coordinator must retain its multi-owner batch budget')
 calls=0;const moving=fn('processProductionRunBatch',{processProductionRuns:async()=>({processed:'run',progressed:++calls<2})});await moving('run',true);assert.equal(calls,2)
})
test('cron supplies its preclaimed lease only to the first iteration; following owners are claimed normally',async()=>{
 const held={id:'first',lease_token:'lease'},calls=[]
 const batch=fn('processProductionRunBatch',{processProductionRuns:async(...args)=>{calls.push(args);return calls.length===1?{processed:'first',progressed:true}:{idle:true}}})
 assert.deepEqual(await batch(undefined,false,held),{processed:['first']});assert.equal(calls.length,2);assert.equal(calls[0][2],held);assert.equal(calls[1][2],undefined)
})
test('waiting checkpoints still release the current lease; only a real field change allows another targeted step',async()=>{
 for(const [patch,want] of [[{detail:'still waiting'},false],[{stage:'script',scene_cursor:1},false],[{stage:'registration'},true],[{scene_cursor:2},true],[{state:'cancelled'},true]]){
  const run={id:'run',lease_token:'owned-lease',stage:'script',scene_cursor:1},writes=[]
  const db={from(){return{select(){return this},eq(){return this},maybeSingle:async()=>({data:{stage:'script'}})}},rpc:async()=>({data:run})}
  const process=fn('processProductionRuns',{db,read:async query=>(await query).data,rpc:async(name,args)=>{writes.push({name,args});return true},advanceProductionRun:async(_run,ports)=>ports.checkpoint(patch)})
  const result=await process('run',true);assert.equal(result.progressed,want);assert.equal(writes.length,1);assert.equal(writes[0].args.p_lease,'owned-lease');assert.deepEqual(writes[0].args.p_patch,patch)
 }
})
