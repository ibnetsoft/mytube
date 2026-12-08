// Local authenticated browser/API + real DB queue protocol. The test owner is
// paired ONLY to a stopped synthetic worker; no model/media generation can run.
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('@playwright/test')
const rt=require('../../scripts/std_web_runtime.cjs'),db=rt.load('supabaseAdmin').supabaseAdmin
process.loadEnvFile(path.join(rt.web,'.env.local'))
const base=process.env.STD_CHAT_RUN_TEST_BASE||'http://127.0.0.1:3046';assert(['localhost','127.0.0.1'].includes(new URL(base).hostname))
const suffix=crypto.randomUUID(),owner='run-test-'+suffix+'@example.invalid',worker='script-run-test-'+suffix,plan=crypto.randomUUID(),dir=path.join(rt.root,'.codex-temp')
let browser,runId
const token=rt.load('desktopSession').signDesktopSessionToken(owner)
const call=async(endpoint,body,auth=token)=>{const response=await fetch(base+'/api/std/ai-chat/'+endpoint,{headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},...(body?{method:'POST',body:JSON.stringify(body)}:{})});return {status:response.status,data:await response.json()}}
async function checked(query){const r=await query;if(r.error)throw r.error;return r.data}
;(async()=>{
 assert.equal((await call('production-runs',null,'invalid')).status,401)
 assert.equal((await fetch(base+'/api/cron/ai-chat-production')).status,401)
 const settings={script:{...rt.load('stdAiChatProduction').scriptDefaults(),title:'RUN-TEST-'+suffix,category:'Test'},voice:{strategy:'audition_select',notes:''},delivery:{target:'render',channel_id:null,visibility:'private'},allowed_stages:['script','images','voice','postproduction','render']}
 const stored=await call('production-plans',{id:plan,contract:'ai_chat_full_production_settings/v1',message:'RUN-TEST-'+suffix,locale:'ko',settings,confirmed:true});assert.equal(stored.status,200)
 const body={plan_id:plan,expected_hash:stored.data.plan.settings_sha256,confirmed:true}
 assert.equal((await call('production-runs',{...body,confirmed:false})).status,400)
 assert.equal((await call('production-runs',{...body,expected_hash:'0'.repeat(64)})).status,409)
 assert.equal((await call('production-runs',body)).status,409)
 await checked(db.from('std_ai_chat_workers').insert({id:worker,label:'Stopped synthetic test worker',status:'stopped'}))
 await checked(db.from('std_ai_chat_worker_owners').insert({worker_id:worker,owner_email:owner,enabled:true}))
 const starts=await Promise.all([call('production-runs',body),call('production-runs',body)])
 assert(starts.every(r=>r.status===200));runId=starts[0].data.runs[0].id
 assert.equal(starts[1].data.runs[0].id,runId)
 const children=await checked(db.from('std_ai_chat_requests').select('id,mode,state,receipt,attempt').eq('owner_email',owner));assert.equal(children.length,1);const child=children[0]
 assert.equal(child.mode,'script_generate');assert.equal(child.state,'queued');assert.deepEqual(child.receipt.settings,settings.script)
 assert.equal((await checked(db.from('std_ai_chat_production_steps').select('request_id').eq('run_id',runId))).length,1)
 const other=rt.load('desktopSession').signDesktopSessionToken('other-'+suffix+'@example.invalid')
 assert.equal((await call('production-runs',null,other)).data.runs.length,0)
 assert.equal((await call('production-runs/'+runId+'/advance',{},other)).status,404)
 assert.equal((await call('production-runs/'+runId+'/voice',null,other)).status,404)
 assert.equal((await call('production-runs/'+runId+'/media?asset='+crypto.randomUUID(),null,other)).status,404)
 assert.equal((await call('production-runs/'+runId+'/voice',{action:'review',expected_revision:starts[0].data.runs[0].revision,reviewed:true})).status,409)
 // A fixture failure verifies recovery through the existing queue control RPC.
 await checked(db.from('std_ai_chat_requests').update({state:'failed',progress:{attempt:1,detail:'Fixture failure'}}).eq('id',child.id))
 await checked(db.from('std_ai_chat_production_runs').update({next_tick_at:new Date(0).toISOString()}).eq('id',runId))
 let updated=await call('production-runs/'+runId+'/advance',{});assert.equal(updated.data.runs[0].state,'failed')
 browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:438,height:953}}),page=await context.newPage(),errors=[]
 await context.addInitScript(token=>localStorage.setItem('std_session_token',token),token);page.on('pageerror',e=>errors.push(e.message))
 await page.goto(base+'/std/ai-chat',{waitUntil:'domcontentloaded'})
 const card=page.locator('[data-production-run="'+runId+'"]');await card.waitFor()
 const act=async label=>{
  const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/std/ai-chat/production-runs/'+runId&&r.request().method()==='POST')
  await card.getByRole('button',{name:label,exact:true}).click();const received=await response;assert.equal(received.status(),200,JSON.stringify(await received.json()))
 }
 await act('저장된 단계부터 재개')
 await card.getByRole('button',{name:'전체 작업 취소',exact:true}).waitFor()
 let row=await checked(db.from('std_ai_chat_requests').select('attempt,state').eq('id',child.id).single());assert.equal(row.attempt,2);assert.equal(row.state,'queued')
 assert(!await card.getByText('Fixture failure',{exact:true}).count())
 await act('전체 작업 취소')
 await card.getByRole('button',{name:'저장된 단계부터 재개',exact:true}).waitFor()
 updated=await call('production-runs');assert.equal(updated.data.runs[0].state,'cancelled')
 await page.reload({waitUntil:'domcontentloaded'});await card.waitFor()
 assert.match(await card.innerText(),/취소됨/)
 await act('저장된 단계부터 재개')
 row=await checked(db.from('std_ai_chat_requests').select('attempt,state').eq('id',child.id).single());assert.equal(row.attempt,3)
 await act('전체 작업 취소');await card.getByRole('button',{name:'저장된 단계부터 재개',exact:true}).waitFor()
 await page.locator('[data-production-plans] > summary').click();await page.locator('[data-production-plan="'+plan+'"] > summary').click()
 await page.locator('[data-production-plan="'+plan+'"]').getByRole('button',{name:'제작 시작',exact:true}).click()
 await page.getByRole('dialog').getByRole('heading',{name:'전체 제작 시작 확인',exact:true}).waitFor()
 await page.getByRole('dialog').getByRole('button',{name:'설정 닫기',exact:true}).click()
 assert.equal((await checked(db.from('std_ai_chat_requests').select('id').eq('owner_email',owner))).length,1)
 assert.equal((await checked(db.from('std_projects').select('id').eq('employee_email',owner))).length,0)
 assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 await page.screenshot({path:path.join(dir,'production-runs-local.png')})
 const proof={base,run_id:runId,child_id:child.id,single_run_and_request:true,settings_hash_and_owner_checked:true,queued_cancel_and_same_request_retry:true,attempt:row.attempt,browser_and_reload:true,model_or_media_generation:false,at:new Date().toISOString()}
 fs.writeFileSync(path.join(dir,'production-runs-local.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify(proof))
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
 if(browser)await browser.close()
 await db.from('std_ai_chat_worker_owners').update({enabled:false}).eq('worker_id',worker).eq('owner_email',owner)
 if(runId)await db.from('std_ai_chat_production_runs').update({state:'cancelled',cancel_requested:true,lease_token:null,lease_until:null}).eq('id',runId).eq('owner_email',owner)
 fs.mkdirSync(dir,{recursive:true})
 fs.writeFileSync(path.join(dir,'cleanup-production-runs.sql'),`begin; set local statement_timeout='10s';
 delete from public.std_ai_chat_production_steps where run_id in (select id from public.std_ai_chat_production_runs where owner_email='${owner}');
 delete from public.std_ai_chat_production_runs where owner_email='${owner}';
 delete from public.std_ai_chat_messages where owner_email='${owner}';
 delete from public.std_ai_chat_requests where owner_email='${owner}';
 delete from public.std_ai_chat_threads where owner_email='${owner}';
 delete from public.std_ai_chat_worker_owners where worker_id='${worker}' and owner_email='${owner}';
 delete from public.std_ai_chat_workers where id='${worker}';
 delete from public.std_ai_chat_production_plans where id='${plan}' and owner_email='${owner}'; commit;`)
})
