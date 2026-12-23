const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript')
const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve()}
function fixture(){
 let now=1000000,serial=0,reads=0,credentials=0,closed=0,refreshes=0,read=async()=>({has_more:false}),authError
 const timers=new Map(),listeners=new Map(),connections=[],workers=[],errors=[],document={hidden:false,addEventListener:(k,v)=>listeners.set(k,v),removeEventListener:k=>listeners.delete(k)}
 const m={};new Function('exports','document','setTimeout','clearTimeout','Date',ts.transpileModule(fs.readFileSync('lib/stdAiChatRealtime.ts','utf8'),{compilerOptions:{module:1,target:9}}).outputText)(m,document,(fn,delay)=>{timers.set(++serial,{fn,at:now+delay});return serial},id=>timers.delete(id),{now:()=>now})
 const stop=m.startChatRealtime({credentials:async()=>{credentials++;if(authError)throw authError;return {token:'private',topic:'air-chat:v1:'+'a'.repeat(64),expires_at:Math.floor(now/1000)+300,protocol:'air_chat_realtime/v1'}},connect:(credential,event,status)=>{connections.push({credential,event,status});return {close:()=>closed++,refresh:async()=>refreshes++}},read:async signal=>{reads++;return read(signal)},worker:hint=>workers.push(hint),error:e=>errors.push(e)})
 return {stop,connections,workers,errors,timers,listeners,reads:()=>reads,credentials:()=>credentials,closed:()=>closed,refreshes:()=>refreshes,
  setRead:fn=>read=fn,setAuthError:e=>authError=e,
  status:s=>connections.at(-1).status(s),event:e=>connections.at(-1).event(e),
  visible:visible=>{document.hidden=!visible;listeners.get('visibilitychange')?.()},
  async advance(ms){const end=now+ms;await flush();for(let guard=0;guard<1000;guard++){const next=[...timers].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;now=next[1].at;timers.delete(next[0]);next[1].fn();await flush();if(guard===999)throw Error('Timer loop')}now=end;await flush()}
 }
}
test('healthy sockets make no periodic state reads; worker heartbeats update locally and bursts coalesce',async()=>{
 const h=fixture();await flush();h.status('SUBSCRIBED');await h.advance(0);assert.equal(h.reads(),1)
 await h.advance(120000);assert.equal(h.reads(),1);assert.equal(h.credentials(),1)
 h.event({kind:'worker',id:'server-one',heartbeat_at:'now'});assert.equal(h.workers.length,1);assert.equal(h.reads(),1)
 for(let i=0;i<20;i++)h.event({kind:'changed',request_id:'one'})
 await h.advance(349);assert.equal(h.reads(),1);await h.advance(1);assert.equal(h.reads(),2)
 h.stop();assert.equal(h.timers.size,0);assert.equal(h.listeners.size,0)
})
test('events during an in-flight read cause one follow-up; pages catch up and reconnects resync',async()=>{
 const h=fixture();let finish
 h.setRead(()=>new Promise(resolve=>finish=resolve));await flush();h.status('SUBSCRIBED');await h.advance(0)
 h.event({kind:'changed'});h.event({kind:'changed'});assert.equal(h.reads(),1)
 h.setRead(async()=>({has_more:false}));finish({has_more:true});await flush();await h.advance(350);assert.equal(h.reads(),2)
 h.status('CHANNEL_ERROR');await h.advance(5000);assert.equal(h.connections.length,2)
 h.status('SUBSCRIBED');await h.advance(0);assert.equal(h.reads(),3)
 h.stop()
})
test('hidden tabs close subscriptions and resume with gap recovery; temporary errors retry without overlap',async()=>{
 const h=fixture();await flush();h.status('SUBSCRIBED');await h.advance(0)
 h.event({kind:'changed'});h.visible(false);await h.advance(120000);assert.equal(h.reads(),1)
 h.visible(true);await h.advance(0);h.status('SUBSCRIBED');await h.advance(0);assert(h.reads()>=2)
 let failed=true;h.setRead(async()=>{if(failed)throw Error('temporary');return {has_more:false}})
 h.event({kind:'changed'});await h.advance(350);const count=h.reads();failed=false;await h.advance(2000);assert.equal(h.reads(),count+1)
 h.stop()
})
test('token refresh preserves the socket and resyncs; expired login stops reconnect and fallback until a new session',async()=>{
 const h=fixture();await flush();h.status('SUBSCRIBED');await h.advance(0)
 await h.advance(240000);assert.equal(h.refreshes(),1);assert.equal(h.credentials(),2);assert.equal(h.connections.length,1)
 h.setAuthError(Object.assign(Error('expired'),{status:401}));await h.advance(240000)
 const calls=h.credentials();await h.advance(600000);h.visible(false);h.visible(true);await h.advance(0)
 assert.equal(h.credentials(),calls);assert.equal(h.timers.size,0);h.stop()
 const fresh=fixture();await flush();fresh.status('SUBSCRIBED');await fresh.advance(0);assert.equal(fresh.reads(),1);fresh.stop()
})
