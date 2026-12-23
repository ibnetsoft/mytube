const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),crypto=require('node:crypto')
const flush=async()=>{for(let i=0;i<30;i++)await new Promise(r=>setImmediate(r))}
function fixture(){
 let cleanup,observer,requests=[],revoked=[],images=[];const payload=Buffer.from('verified image fixture'),sha=crypto.createHash('sha256').update(payload).digest('hex')
 const source=fs.readFileSync('components/StdAiChatWindow.tsx','utf8'),start=source.indexOf('function GeneratedImage('),end=source.indexOf('function ScriptSettings(',start)
 const code=ts.transpileModule(source.slice(start,end)+'\nexports.render=GeneratedImage',{compilerOptions:{module:1,target:9,jsx:4}}).outputText,exp={}
 class Observer{constructor(callback){this.callback=callback;observer=this}observe(){}disconnect(){this.disconnected=true}}
 const useState=initial=>[initial,value=>{if(typeof value==='string'&&value.startsWith('blob:'))images.push(value)}]
 new Function('exports','require','useState','useRef','useEffect','useChatUi','api','IntersectionObserver','crypto','URL',code)(exp,id=>({jsx:()=>null,jsxs:()=>null}),useState,()=>({current:{}}),fn=>cleanup=fn(),()=>({ui:x=>x}),async(...args)=>{requests.push(args);return {blob:async()=>new Blob([payload])}},Observer,crypto.webcrypto,{createObjectURL:()=> 'blob:verified',revokeObjectURL:x=>revoked.push(x)})
 exp.render({task:{id:'task',attempt:1,result:{sha256:sha}}})
 return {requests,revoked,images,visible:v=>observer.callback([{isIntersecting:v}]),stop:()=>cleanup()}
}
test('offscreen chat images do not download; visible sources verify exactly once and cleanup releases them',async()=>{
 const h=fixture();assert.equal(h.requests.length,0);h.visible(false);assert.equal(h.requests.length,0)
 h.visible(true);h.visible(true);await flush();assert.equal(h.requests.length,1);assert.deepEqual(h.images,['blob:verified']);h.stop();assert(h.requests[0][3].aborted);assert.deepEqual(h.revoked,['blob:verified'])
})
test('closing an unseen historical image never starts a request',()=>{const h=fixture();h.stop();h.visible(true);assert.equal(h.requests.length,0)})
