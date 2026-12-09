const fs=require('fs'),assert=require('assert/strict'),ts=require('../auth-web/node_modules/typescript');
(async()=>{
 const source=fs.readFileSync('auth-web/lib/stdExecutionServer.ts','utf8');
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020}}).outputText;
 const {pairExecutionServer,executionConnection}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
 let args;
 const id='server-'+('a'.repeat(32));
 assert.equal(await pairExecutionServer({rpc:async(name,body)=>{args={name,body};return {data:id}}},'authenticated-owner'),id);
 assert.deepEqual(args,{name:'std_execution_server_pair',body:{p_owner:'authenticated-owner'}});
 assert.equal(await pairExecutionServer({rpc:async()=>({error:{code:'42883'}})},'owner'),null);
 await assert.rejects(()=>pairExecutionServer({rpc:async()=>({error:{code:'42501'}})},'owner'));
 assert.deepEqual(executionConnection([id],[{id}]),{server_paired:true,server_online:true,worker_online:true,script_worker_online:true});
 assert.equal(executionConnection([id],[]).worker_online,false);
 const {chromium}=require('../auth-web/node_modules/@playwright/test');
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1365,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:3005/');
  const mode=process.env.AIR_SERVER_TEST_MODE||'offline';
  await page.getByText(mode==='offline'?'오프라인 · 제작 큐 미접속':'서버 연결 정상',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  fs.mkdirSync('artifacts/unified-server',{recursive:true});
  await page.screenshot({path:'artifacts/unified-server/dashboard.png',fullPage:true});
  console.log('PASS: owner-derived web pairing, legacy fallback, actual localhost dashboard render without JS errors');
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
