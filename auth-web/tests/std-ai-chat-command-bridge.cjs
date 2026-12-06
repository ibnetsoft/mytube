const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),load=require('./load-ts-module.cjs')
const commands=load('lib/stdAiChatSceneCommands.ts')
function harness(run){
 const effects=[],listeners=new Map(),sent=[],origin='https://studio.airing.work',headers={Authorization:'Bearer synthetic-owner-only'},popup={closed:false,focus(){},postMessage:data=>sent.push(data),location:{replace(){}}},context={project_id:'owned',scene_number:13,can_edit:true}
 const react={createContext:()=>({}),useRef:value=>({current:value}),useState:()=>[true,()=>{}],useEffect:fn=>effects.push(fn)}
 const win={location:{origin},innerWidth:1500,outerWidth:1500,outerHeight:900,screenX:0,screenY:0,screen:{availWidth:1500,availHeight:900},open:()=>popup,addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener(){}}
 const filename=path.resolve(__dirname,'../components/StdAiChat.tsx'),code=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,out={}
 new Function('exports','require','window','setInterval','clearInterval',code+'\nexports.testBridge=useChatBridge;')(out,id=>id==='react'?react:id==='next/navigation'?{}:id==='lucide-react'?{}:id==='@/lib/stdAiChatSceneCommands'?commands:id==='react/jsx-runtime'?{}:(()=>{throw Error(id)})(),win,()=>0,()=>{})
 out.testBridge(()=>({context,saveInstruction:async()=>{},headers,runSceneCommand:run})).openChat();effects.forEach(fn=>fn())
 const nonce=sent.find(v=>v.type==='air:chat:context').bridge;sent.length=0
 const send=(changes={})=>listeners.get('message')({origin,source:popup,data:{type:'air:chat:scene-command',bridge:nonce,id:'request',action:'motion_render',target:['owned',13]},...changes})
 return {send,sent,popup,nonce,headers,context}
}
test('actual chat hook ignores foreign origin, window and nonce before reaching editor',async()=>{
 let writes=0;const h=harness(async()=>{writes++;return {message:'queued'}})
 await h.send({origin:'https://foreign.invalid'});await h.send({source:{}});await h.send({data:{type:'air:chat:scene-command',bridge:'foreign',id:'r',action:'motion_render',target:['owned',13]}})
 assert.equal(writes,0);assert.equal(h.sent.length,0)
 await h.send();assert.equal(writes,1);assert.equal(h.sent[0].result.message,'queued')
})
test('actual chat hook deduplicates production and does not send execution credentials',async()=>{
 let writes=0;const h=harness(async(n,a)=>{assert.equal(n,13);assert.equal(a,'motion_render');writes++;return {message:'queued'}})
 await Promise.all([h.send(),h.send()]);assert.equal(writes,1);assert.equal(h.sent.length,2)
 assert.equal(JSON.stringify(h.sent).includes('synthetic-owner-only'),false)
})
test('an authentication or selected scene change cannot receive the old command result',async()=>{
 for(const change of [h=>{h.headers.Authorization='Bearer another-synthetic-owner'},h=>{h.context.scene_number=14}]){
  let release;const h=harness(()=>new Promise(resolve=>release=resolve)),pending=h.send();await Promise.resolve();await Promise.resolve();change(h);release({message:'private old result'});await pending;assert.equal(h.sent.length,0)
 }
})
