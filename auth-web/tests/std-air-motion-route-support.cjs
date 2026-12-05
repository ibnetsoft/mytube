const fs=require('node:fs'),ts=require('typescript'),path=require('node:path'),load=require('./load-ts-module.cjs')
function routeHarness(db,owner){
 const mocks={'@/lib/supabaseAdmin':{supabaseAdmin:db},'@/lib/stdWeb':{requireStdUser:async req=>req.headers.get('Authorization')==='Bearer component-test-token'?{ok:true,requester:{email:owner}}:{ok:false,response:new Response('',{status:401})}},'@/lib/stdMotionAutomation':{freezeMotionCuts:load('lib/stdMotionAutomation.ts').freezeMotionCuts},'@/lib/gcsStorage':new Proxy({},{get:()=>()=>{throw Error('External storage must not be called')}})}
 function evaluate(file,extra={}){const out={},code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText
 new Function('exports','require',code)(out,id=>id in extra?extra[id]:id in mocks?mocks[id]:id.startsWith('@/')?load(id.slice(2)+'.ts'):require(id));return out}
 const native=evaluate('app/api/std/projects/[projectId]/air-motion/route.ts')
 const assets=evaluate('app/api/std/projects/[projectId]/assets/file/route.ts',{'../../air-motion/route':native})
 return {native,assets,evaluate}
}
module.exports={routeHarness}
