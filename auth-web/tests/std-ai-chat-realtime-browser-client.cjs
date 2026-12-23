const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript')
test('private token is installed before subscribe, separate client auth never persists, and cleanup cannot create a late socket',async()=>{
 let finish,subscribed=0,options,config,removed=0,disconnected=0
 const client={realtime:{setAuth:()=>new Promise(r=>finish=r),disconnect:()=>disconnected++},channel:(topic,value)=>{config=value;return {on(){return this},subscribe(){subscribed++;return this}}},removeChannel:async()=>removed++}
 const m={};new Function('exports','require',ts.transpileModule(fs.readFileSync('lib/stdAiChatRealtimeBrowser.ts','utf8'),{compilerOptions:{module:1,target:9}}).outputText)(m,()=>({createClient:(url,key,o)=>{options=o;return client}}))
 const c=m.connectChatRealtime({token:'scoped',topic:'own'},()=>{},()=>{})
 assert.equal(subscribed,0);assert.equal(options.auth.persistSession,false);assert.equal(options.auth.autoRefreshToken,false)
 finish();await Promise.resolve();assert.equal(subscribed,1);assert.equal(config.config.private,true)
 c.close();assert.equal(removed,1);assert.equal(disconnected,1)
 const late=m.connectChatRealtime({token:'scoped',topic:'own'},()=>{},()=>{});late.close();finish();await Promise.resolve();assert.equal(subscribed,1)
})
