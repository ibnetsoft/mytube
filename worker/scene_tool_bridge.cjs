// Exact leased request only. Never accepts arbitrary module names, API paths,
// SQL, shell programs, owners or target project/scene overrides from the model.
const fs=require('node:fs'),path=require('node:path')
async function main(){
 const rt=require(path.join(process.cwd(),'scripts/std_web_runtime.cjs'))
 let input='';for await(const chunk of process.stdin){input+=chunk;if(input.length>1000000)throw Error('도구 입력이 너무 큽니다.')}
 const {execution,action,args}=JSON.parse(input)
 const value=await rt.load('stdSceneToolServer').sceneToolRequest(execution,action,args)
 process.stdout.write(JSON.stringify({ok:true,value}))
}
main().catch(e=>{process.stdout.write(JSON.stringify({ok:false,error:e.message}));process.exitCode=1})
