// Opt-in real production UI generation. Uses only this run's independent test requests.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process'),{chromium}=require('@playwright/test')
assert.equal(process.env.STD_CHAT_GENERATION_CONFIRMED,'1','Explicitly confirm the displayed test settings before running')
const rt=require('../../scripts/std_web_runtime.cjs'),db=rt.load('supabaseAdmin').supabaseAdmin
process.loadEnvFile(path.join(rt.web,'.env.local'))
const base='https://studio.airing.work',projectRoot=path.resolve(rt.root,'../..'),output=fs.realpathSync(path.join(projectRoot,'output'))
const dir=path.join(output,'codex-local-console/chat/production-e2e-20261207');fs.mkdirSync(dir,{recursive:true})
const reportPath=path.join(dir,'report.json'),proof=fs.existsSync(reportPath)?JSON.parse(fs.readFileSync(reportPath)): {contract:'std_chat_real_production_e2e/v1',base,started_at:new Date().toISOString(),cases:{},http_actions:[],ui_errors:[]}
const settings={...rt.load('stdAiChatProduction').scriptDefaults(),title:'종이배가 남긴 작은 인사',category:'기능 검증용 창작 이야기',duration_minutes:1,chapter_minutes:5,language:'ko',setting_country:'한국',era_region:'현대',image_style:'따뜻한 2D 수채화',direction_profile:'standard',notes:'독립 기능 검증용. 인물·대사 없이 종이배 중심 3~4개 씬과 한국어 나레이션만 작성. 고정 카메라, 패럴럭스 적용 없음, 캐릭터 상태 변화 없음, 영상·음성·음악·게시 실행 없음. 기존 프로젝트와 승인된 자산을 변경하지 않는다.'}
const scriptMessage='확인한 설정으로 창작 대본 「종이배가 남긴 작은 인사」를 약 1분 분량, 3~4개의 읽기 쉬운 씬으로 작성해 주세요. 인물과 대사는 등장시키지 말고 흰 종이배를 중심으로 작은 만남과 여운이 있는 이야기를 만들어 주세요. 시각 행동과 낭독 나레이션을 분리하고, 고정 카메라와 따뜻한 2D 수채화를 기준으로 작성하세요. 기능 검증용 독립 초안이며 음성·영상 제작이나 게시를 시작하지 마세요.'
proof.settings=settings
function persist(){fs.writeFileSync(reportPath,JSON.stringify(proof,null,2))}
function log(message){console.log(new Date().toISOString()+' '+message);persist()}
async function ck(q){const r=await q.abortSignal(AbortSignal.timeout(15000));if(r.error)throw Error(r.error.message);return r.data}
const state=id=>ck(db.from('std_ai_chat_requests').select('id,mode,state,attempt,progress,cancel_requested,worker_id,updated_at').eq('id',id).single())
const runtime=async id=>(await ck(db.from('std_ai_chat_requests').select('runtime').eq('id',id).single())).runtime?.tasks?.[id]||{}
function childId(id,attempt){const hash=crypto.createHash('sha1').update(Buffer.concat([Buffer.from(id.replaceAll('-',''),'hex'),Buffer.from(String(attempt))])).digest().subarray(0,16);hash[6]=(hash[6]&15)|80;hash[8]=(hash[8]&63)|128;return hash.toString('hex')}
function marker(id){assert.match(id,/^[a-f0-9-]{36}$/);const scope=path.join(output,'codex-cloud-chat'),folder=path.join(scope,id);assert(path.resolve(folder).startsWith(path.resolve(scope)+path.sep));fs.mkdirSync(folder,{recursive:true});return path.join(folder,'1')}
function inject(id){const target=marker(id);fs.writeFileSync(target,'AI_CHAT_E2E_OWNED_FAILPOINT:'+id,{flag:'wx'});return target}
function recover(id){const target=marker(id);if(fs.existsSync(target)&&fs.statSync(target).isFile()){assert.equal(fs.readFileSync(target,'utf8'),'AI_CHAT_E2E_OWNED_FAILPOINT:'+id);fs.unlinkSync(target)}}
function ownedCount(name){assert.match(name,/^AIR-Codex-Chat-[a-f0-9-]{36}$/);const code="import sys,json;from worker.codex_chat_process import OwnedExecution;o=OwnedExecution(json.loads(sys.stdin.read())['name']);print(o.active_count());o.close()";const r=spawnSync('C:/Program Files/Python313/python.exe',['-c',code],{cwd:projectRoot,input:JSON.stringify({name}),encoding:'utf8'});assert.equal(r.status,0);const value=Number(r.stdout.trim());return Number.isFinite(value)?value:null}
let page,chat,browser,client,nextCase=null
const card=id=>chat.locator('[data-task-id="'+id+'"]')
async function shot(key,suffix){const c=proof.cases[key];if(c){await card(c.id).scrollIntoViewIfNeeded().catch(()=>{});await chat.screenshot({path:path.join(dir,key+'-'+suffix+'.png')})}}
async function waitState(key,states,{max=15*60*1000,check}={}){
 const c=proof.cases[key],started=Date.now();let last=''
 while(Date.now()-started<max){const row=await state(c.id),label=[row.attempt,row.state,row.progress?.detail].join(':')
  if(label!==last){last=label;c.transitions.push({at:new Date().toISOString(),attempt:row.attempt,state:row.state,detail:row.progress?.detail});log(key+' '+label);await shot(key,row.state).catch(()=>{})}
  c.latest={state:row.state,attempt:row.attempt,detail:row.progress?.detail}
  if(states.includes(row.state)&&(!check||await check(row))){persist();return row}
  if(['failed','interrupted','result_failed','cancel_pending'].includes(row.state)&&!states.includes(row.state))throw Error(key+' reached '+row.state+': '+row.progress?.detail)
  await chat.waitForTimeout(1500)
 }
 throw Error(key+' exceeded the bounded wait; inspect the saved job and continue the same request')
}
async function beginScript(key,fault){
 if(proof.cases[key])return
 await chat.getByRole('textbox',{name:'메시지',exact:true}).fill(scriptMessage)
 await chat.getByRole('button',{name:'대본 생성',exact:true}).click()
 const fields=rt.load('stdAiChatProduction').scriptFields
 for(const f of fields){const input=chat.getByRole('dialog').getByLabel(f.label,{exact:false});if(f.options)await input.selectOption(String(settings[f.key]));else await input.fill(String(settings[f.key]))}
 const before=proof.http_actions.length;nextCase={key,mode:'script_generate',fault}
 await chat.getByRole('button',{name:'이 설정으로 대본 생성 시작',exact:true}).click()
 const end=Date.now()+45000;while(!proof.cases[key]&&Date.now()<end)await chat.waitForTimeout(200)
 assert(proof.cases[key],'UI did not send the script request');assert(proof.http_actions.length>before)
 await chat.getByRole('dialog').waitFor({state:'hidden',timeout:45000})
}
async function beginImage(key,fault,source){
 if(proof.cases[key])return
 await chat.getByLabel('이미지 원본 대본',{exact:true}).selectOption(source)
 await chat.getByLabel('대본 씬',{exact:true}).fill('2')
 await chat.getByRole('textbox',{name:'메시지',exact:true}).fill('선택한 생성 대본의 씬 2를 실제 이미지 한 장으로 만들어 주세요. 현재 씬의 사건·사물 상태와 앞뒤 씬 맥락을 따르고, 확정한 따뜻한 2D 수채화와 가로 구도를 유지하세요. 인물·글자·자막·로고 없이 현재 상태가 읽히는 새 원본을 생성·검토하세요. 기존 프로젝트나 선택 원화는 변경하지 마세요.')
 nextCase={key,mode:'image_generate',fault}
 await chat.getByRole('button',{name:'이미지 생성',exact:true}).click()
 const end=Date.now()+45000;while(!proof.cases[key]&&Date.now()<end)await chat.waitForTimeout(200)
 assert(proof.cases[key],'UI did not send the image request')
 await chat.waitForFunction(()=>document.querySelector('#cloud-chat-message')?.value==='',{},{timeout:45000})
}
async function retry(key){const c=proof.cases[key];recover(c.id);const before=await state(c.id);await card(c.id).getByRole('button',{name:'같은 요청 다시 시도',exact:true}).click();const after=await waitState(key,['queued','checking','working','completed','failed'],{check:r=>r.attempt===before.attempt+1});assert.equal(after.id,c.id);assert.notEqual(after.state,'failed','Retry failed in its new attempt');c.retry={same_request_id:true,from_attempt:before.attempt,to_attempt:after.attempt};persist()}
async function cancel(key,mode){const c=proof.cases[key];await waitState(key,['working'],{max:180000,check:async row=>{const t=await runtime(c.id);if(!t._job_name)return false;const count=ownedCount(t._job_name);if(mode==='image_generate'){if(!t._production_thread_id)return false}else{const job=await ck(db.from('script_worker_jobs').select('status,job_record').eq('id',childId(c.id,row.attempt)).maybeSingle());if(job?.status!=='running'||!String(job.job_record?.stage).includes('대본 생성'))return false}if(!(count>=2))return false;c.running_evidence={owned_process_count:count,cli_thread_started:Boolean(t._production_thread_id),script_job_started:mode==='script_generate'};return true}})
 await card(c.id).getByRole('button',{name:'작업 취소',exact:true}).click();const done=await waitState(key,['cancelled'],{max:90000});const t=await runtime(c.id);assert.equal(t._execution_stopped,true);assert.equal(done.cancel_requested,true)
 await chat.waitForTimeout(4000);assert.equal((await state(c.id)).state,'cancelled');const a=await ck(db.from('std_ai_chat_artifacts').select('id').eq('request_id',c.id));assert.equal(a.length,0);c.cancel={confirmed:true,owned_execution_stopped:true,no_registered_artifact:true,no_late_completion:true};await shot(key,'confirmed-cancel');persist()
}
;(async()=>{
 const p=await ck(db.from('std_projects').select('employee_email,title').eq('id','f04642b9-d68b-5aa1-bac3-684d4e83e436').single());assert(p.title.startsWith('[AE 테스트]'))
 const profile=await ck(db.from('profiles').select('id').eq('email',p.employee_email).single()),user=await db.auth.admin.getUserById(profile.id);if(user.error)throw user.error;assert.equal(user.data.user.email,p.employee_email)
 const link=await db.auth.admin.generateLink({type:'magiclink',email:p.employee_email});if(link.error)throw link.error;assert.equal(link.data.user.id,profile.id)
 client=require('@supabase/supabase-js').createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
 const login=await client.auth.verifyOtp({token_hash:link.data.properties.hashed_token,type:'email'});if(login.error)throw login.error
 browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:1500,height:960}})
 await context.addInitScript(token=>{if(location.origin==='https://studio.airing.work')localStorage.setItem('std_session_token',token)},login.data.session.access_token)
 context.on('page',p=>p.on('pageerror',e=>{proof.ui_errors.push({url:p.url(),message:e.message});persist()}))
 await context.route('**/api/std/ai-chat',async route=>{
  const request=route.request();if(request.method()==='POST'){
   const body=request.postDataJSON();proof.http_actions.push({path:new URL(request.url()).pathname,request_id:body.request_id,mode:body.mode,at:new Date().toISOString()})
   if(nextCase&&body.mode===nextCase.mode){const own=nextCase;nextCase=null;assert(!proof.cases[own.key]);proof.cases[own.key]={id:body.request_id,mode:body.mode,message:body.message,receipt:body.receipt,context:body.context,transitions:[],controlled_fault:own.fault?'actual per-request work-path FileExistsError':null};assert.equal(body.context,null);if(own.fault)inject(body.request_id);persist()}
  }
  await route.continue()
 })
 context.on('request',request=>{if(request.method()==='POST'&&/\/api\/std\/ai-chat\/requests\//.test(request.url())){const b=request.postDataJSON();proof.http_actions.push({path:new URL(request.url()).pathname,body:b,at:new Date().toISOString()});persist()}})
 page=await context.newPage();await page.goto(base+'/privacy',{waitUntil:'domcontentloaded'});const opening=context.waitForEvent('page');await page.getByRole('button',{name:'AI채팅',exact:true}).click();chat=await opening
 await chat.waitForURL(base+'/std/ai-chat#**');await chat.setViewportSize({width:450,height:1000});await chat.getByText('대본·이미지 워커 연결됨',{exact:true}).waitFor({timeout:30000})
 log('Authenticated production popup opened; real local script worker online')
 if(!proof.cases.script_cancel?.cancel){await beginScript('script_cancel',false);await cancel('script_cancel','script_generate')}
 if(!proof.cases.script_cancel_fixed?.cancel){await beginScript('script_cancel_fixed',false);await cancel('script_cancel_fixed','script_generate');const id=childId(proof.cases.script_cancel_fixed.id,1);const job=await ck(db.from('script_worker_jobs').select('status').eq('id',id).single());assert.equal(job.status,'interrupted');assert.equal(JSON.parse(fs.readFileSync(path.join(output,'codex-local-console',id,'job.json'))).status,'interrupted');proof.cases.script_cancel_fixed.cancel.automatic_script_reservation_cleanup=true;persist()}
 await beginScript('script_retry',true)
 let sr=await state(proof.cases.script_retry.id)
 if(sr.attempt>=2&&['failed','interrupted','result_failed'].includes(sr.state)&&process.env.STD_CHAT_RETRY_EXISTING==='1'){await retry('script_retry');sr=await state(proof.cases.script_retry.id)}
 if(sr.attempt===1){await waitState('script_retry',['failed'],{max:90000});await shot('script_retry','preflight-failed');await retry('script_retry')}
 if(sr.attempt>=2&&!proof.cases.script_retry.retry)proof.cases.script_retry.retry={same_request_id:true,from_attempt:1,to_attempt:sr.attempt,observed_after_control_response:true}
 sr=await waitState('script_retry',['completed'])
 const source=sr.progress.result;assert(source?.job_id&&source.script);const saved=await ck(db.from('script_worker_jobs').select('id,status,candidate,job_record,request_data').eq('id',source.job_id).single())
 const script=saved.candidate.action_script||saved.candidate.script;assert.equal(script,source.script);assert.equal(crypto.createHash('sha256').update(script).digest('hex'),source.sha256);assert.equal(saved.job_record.ai_chat_request_id,sr.id);assert.equal(saved.job_record.ai_chat_owner,p.employee_email)
 const scenes=saved.candidate.manual_workflow.stages[0].output.scenes;assert(scenes.length>=2)
 proof.cases.script_retry.result={job_id:source.job_id,sha256:source.sha256,scene_count:scenes.length,actual_script_worker_result:true};proof.selected_source_scene={script_request_id:sr.id,scene_number:2,preceding:scenes[0],current:scenes[1],following:scenes[2]||null};fs.writeFileSync(path.join(dir,'generated-script.md'),script);fs.writeFileSync(path.join(dir,'generated-scenes.json'),JSON.stringify(scenes,null,2))
 await card(sr.id).getByText('생성된 대본 전체 보기',{exact:true}).click();await card(sr.id).locator('pre').waitFor();assert.equal(await card(sr.id).locator('pre').textContent(),script);await shot('script_retry','completed-script')
 if(!proof.cases.image_cancel?.cancel){await beginImage('image_cancel',false,sr.id);await cancel('image_cancel','image_generate')}
 await beginImage('image_retry',true,sr.id)
 let ir=await state(proof.cases.image_retry.id)
 if(ir.attempt>=2&&['failed','interrupted','result_failed'].includes(ir.state)&&process.env.STD_CHAT_RETRY_EXISTING==='1'){await retry('image_retry');ir=await state(proof.cases.image_retry.id)}
 if(ir.attempt===1){await waitState('image_retry',['failed'],{max:90000});await shot('image_retry','preflight-failed');await retry('image_retry')}
 if(ir.attempt>=2&&!proof.cases.image_retry.retry)proof.cases.image_retry.retry={same_request_id:true,from_attempt:1,to_attempt:ir.attempt,observed_after_control_response:true}
 ir=await waitState('image_retry',['completed'])
 const record=await ck(db.from('std_ai_chat_requests').select('receipt,runtime').eq('id',ir.id).single());assert.equal(record.receipt.source_script_request_id,sr.id);assert.equal(record.receipt.source_scene_number,2);assert.equal(record.receipt.source_script_sha256,source.sha256)
 const artifact=await ck(db.from('std_ai_chat_artifacts').select('id,sha256,width,height').eq('request_id',ir.id).eq('attempt',ir.attempt).single());assert.equal(artifact.id,ir.progress.result.artifact_id);assert.equal(artifact.sha256,ir.progress.result.sha256);assert(record.runtime.tasks[ir.id]._native_image_receipt.native_event_id)
 const image=card(ir.id).getByAltText('AI채팅 생성 이미지',{exact:true});await image.waitFor({timeout:60000});await image.evaluate(img=>img.decode());const pixels=await image.evaluate(img=>({width:img.naturalWidth,height:img.naturalHeight,complete:img.complete}));assert.equal(pixels.width,artifact.width);assert.equal(pixels.height,artifact.height)
 const response=await chat.request.get(base+'/api/std/ai-chat/requests/'+ir.id+'/image',{headers:{Authorization:'Bearer '+login.data.session.access_token}});assert.equal(response.status(),200);const bytes=await response.body();assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),artifact.sha256);fs.writeFileSync(path.join(dir,'selected-scene-image.png'),bytes)
 proof.cases.image_retry.result={...artifact,...pixels,native_generation_verified:true,authenticated_web_image_verified:true,source_scene_number:2};await image.scrollIntoViewIfNeeded();await chat.screenshot({path:path.join(dir,'completed-scene-image.png')})
 await chat.reload({waitUntil:'domcontentloaded'});await card(sr.id).getByText('생성된 대본 전체 보기',{exact:true}).waitFor({timeout:30000});await card(ir.id).getByAltText('AI채팅 생성 이미지',{exact:true}).waitFor({timeout:60000});assert.equal(proof.ui_errors.length,0)
 proof.completed_at=new Date().toISOString();proof.status='passed';proof.reload_persistence=true;log('PASS real UI: script generation, selected scene image generation, both actual running cancellations, both real failure same-request retries, results and reload persistence')
})().catch(async e=>{proof.status='needs_investigation';proof.error=e.message;log('INVESTIGATE '+e.message);if(chat)await chat.screenshot({path:path.join(dir,'last-error.png')}).catch(()=>{});process.exitCode=1}).finally(async()=>{if(browser)await browser.close();if(client)await client.auth.signOut({scope:'local'});for(const c of Object.values(proof.cases))if(c.controlled_fault)recover(c.id);persist()})
