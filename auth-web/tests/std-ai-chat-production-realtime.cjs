const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript')
const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve()}
function fixture(api){
 let cleanup,serial=0,now=0;const timers=new Map(),listeners=new Map(),doc={hidden:false,visibilityState:'visible',addEventListener:(k,v)=>listeners.set(k,v),removeEventListener:k=>listeners.delete(k)}
 const mocks={react:{useEffect:fn=>cleanup=fn(),useRef:v=>({current:v}),useState:v=>[v,()=>{}]},'react/jsx-runtime':{jsx:()=>null,jsxs:()=>null},'./StdAiChatLocale':{useChatUi:()=>({ui:s=>s})},'@/lib/stdAiChatFullProduction':{productionStageLabels:{}},'./StdAiChatVoiceFinish':{StdAiChatVoiceFinish:()=>null}}
 const out={};new Function('exports','require','window','document','setTimeout','clearTimeout','Date',ts.transpileModule(fs.readFileSync('components/StdAiChatProductionRuns.tsx','utf8'),{compilerOptions:{module:1,target:9,jsx:4}}).outputText)(out,id=>mocks[id],doc,doc,(fn,delay)=>{timers.set(++serial,{fn,delay});return serial},id=>timers.delete(id),{now:()=>now})
 out.StdAiChatProductionRuns({api,refresh:0,plans:[]})
 return {timers,stop:()=>cleanup(),event:()=>listeners.get('air:chat:realtime-sync')?.(),async tick(){const n=timers.entries().next().value;if(n){timers.delete(n[0]);now+=n[1].delay;n[1].fn();await flush()}}}
}
test('production status stays idle without polling; a reconciled broadcast refreshes it and expired login stops retries',async()=>{
 let reads=0,denied=false;const h=fixture(async()=>{reads++;if(denied)throw Object.assign(Error('expired'),{status:401});return {runs:[]}})
 await flush();assert.equal(reads,1);assert.equal(h.timers.size,0)
 h.event();h.event();await h.tick();assert.equal(reads,2);assert.equal(h.timers.size,0)
 denied=true;h.event();await h.tick();assert.equal(reads,3);assert.equal(h.timers.size,0);h.stop()
})
test('active production continues advancing, while unmount prevents a late read from advancing the old owner task',async()=>{
 let advances=0;const run={id:'active',state:'running'}
 const h=fixture(async path=>{if(path.endsWith('/advance'))advances++;return {runs:[run]}})
 await flush();assert.equal(advances,1);assert.equal([...h.timers.values()][0].delay,10000)
 await h.tick();assert.equal(advances,2);h.stop();assert.equal(h.timers.size,0)
 let finish;const old=fixture(path=>path.endsWith('/advance')?(advances++,Promise.resolve({runs:[]})):new Promise(resolve=>finish=resolve))
 old.stop();finish({runs:[run]});await flush();assert.equal(advances,2)
})

test('realtime checkpoint feedback refreshes status without creating another advance before 10 seconds',async()=>{
 let reads=0,advances=0;const h=fixture(async path=>{reads++;if(path.endsWith('/advance'))advances++;return{runs:[{id:'active',state:'running'}]}})
 await flush();assert.equal(advances,1)
 for(let i=0;i<20;i++){h.event();await h.tick()}
 assert(reads>20);assert.equal(advances,1,'Repeated checkpoint hints must not recursively advance')
 await h.tick();assert.equal(advances,2);h.stop()
})
