// Real API + Supabase settings check. Never enqueues production or publishing work.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{chromium}=require('@playwright/test')
const rt=require('../../scripts/std_web_runtime.cjs'),db=rt.load('supabaseAdmin').supabaseAdmin
process.loadEnvFile(path.join(rt.web,'.env.local'))
const base=process.env.STD_CHAT_SETUP_BASE||'http://127.0.0.1:3044',remote=new URL(base).hostname==='studio.airing.work'
assert(['127.0.0.1','localhost','studio.airing.work'].includes(new URL(base).hostname))
const output=path.join(rt.root,'.codex-temp');fs.mkdirSync(output,{recursive:true})
const suffix=crypto.randomUUID(),ids=[],title='SETUP-TEST-'+suffix
let browser,client,owner='chat-setup-'+suffix+'@example.invalid'
;(async()=>{
 let token
 if(remote){
  const project=await db.from('std_projects').select('employee_email').eq('id','521c8d35-a660-42b2-b329-296009dffb92').single();if(project.error)throw project.error
  owner=project.data.employee_email
  const link=await db.auth.admin.generateLink({type:'magiclink',email:owner});if(link.error)throw link.error
  client=require('@supabase/supabase-js').createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
  const login=await client.auth.verifyOtp({token_hash:link.data.properties.hashed_token,type:'email'});if(login.error)throw login.error;token=login.data.session.access_token
 }else token=rt.load('desktopSession').signDesktopSessionToken(owner)
 const call=async(body,auth=token)=>{const response=await fetch(base+'/api/std/ai-chat/production-plans',{headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},...(body?{method:'POST',body:JSON.stringify(body)}:{})});return {status:response.status,data:await response.json()}}
 assert.equal((await call(null,'invalid')).status,401)
 const initial=await call();assert.equal(initial.status,200);assert.equal(initial.data.execution_enabled,true)
 assert(initial.data.channels.every(c=>Object.keys(c).sort().join(',')==='handle,id,name'))
 const settings={script:{...rt.load('stdAiChatProduction').scriptDefaults(),title,category:'Test category'},voice:{strategy:'audition_select',notes:'Preserve selected voices'},delivery:{target:'render',channel_id:null,visibility:'private'},allowed_stages:['script','images','voice','postproduction','render']}
 const body={id:crypto.randomUUID(),contract:'ai_chat_full_production_settings/v1',message:title,locale:'ko',settings,confirmed:true}
 assert.equal((await call({...body,confirmed:false})).status,400)
 assert.equal((await call({...body,settings:{...settings,allowed_stages:['script']}})).status,400)
 assert.equal((await call({...body,settings:{...settings,delivery:{target:'youtube',channel_id:2147483647,visibility:'private'},allowed_stages:[...settings.allowed_stages,'youtube']}})).status,400)
 const saved=await call(body);assert.equal(saved.status,200);ids.push(body.id);assert.equal(saved.data.plan.status,'setup_confirmed');assert.equal(saved.data.execution_enabled,true);assert.equal(saved.data.started,false)
 const duplicates=await Promise.all([call(body),call(body)]);assert(duplicates.every(r=>r.status===200&&r.data.plan.id===body.id))
 assert.equal((await call({...body,message:title+' changed'})).status,409)
 if(!remote){
  const other=rt.load('desktopSession').signDesktopSessionToken('other-'+suffix+'@example.invalid')
  assert(!(await call(null,other)).data.plans.some(p=>p.id===body.id))
  assert.equal((await call(body,other)).status,409)
 }
 if(initial.data.channels.length){
  const youtube={...body,id:crypto.randomUUID(),settings:{...settings,delivery:{target:'youtube',channel_id:initial.data.channels[0].id,visibility:'public'},allowed_stages:[...settings.allowed_stages,'youtube']}}
  assert.equal((await call(youtube)).status,400)
  const permitted=await call({...youtube,public_confirmed:true});assert.equal(permitted.status,200);ids.push(youtube.id)
 }
 const row=await db.from('std_ai_chat_production_plans').select('id,owner_email,settings,status,settings_sha256').eq('id',body.id).single();if(row.error)throw row.error
 assert.equal(row.data.owner_email,owner);assert.deepEqual(row.data.settings,settings);assert.match(row.data.settings_sha256,/^[a-f0-9]{64}$/)
 const anon=require('@supabase/supabase-js').createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false}})
 assert((await anon.from('std_ai_chat_production_plans').select('id').eq('id',body.id)).error)
 const errors=[],posts=[]
 browser=await chromium.launch({headless:true})
 const context=await browser.newContext({viewport:{width:438,height:953}}),page=await context.newPage()
 await context.addInitScript(token=>localStorage.setItem('std_session_token',token),token)
 page.on('pageerror',e=>errors.push(e.message))
 page.on('request',request=>{if(request.method()==='POST'&&new URL(request.url()).pathname==='/api/std/ai-chat/production-plans')posts.push(request.postDataJSON())})
 const hydrated=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/std/ai-chat'&&response.status()===200)
 await page.goto(base+'/std/ai-chat',{waitUntil:'domcontentloaded'});await hydrated
 await page.getByRole('textbox',{name:'메시지',exact:true}).fill(title+' browser')
 await page.getByRole('button',{name:'전체 제작',exact:true}).click()
 let dialog=page.getByRole('dialog')
 await dialog.getByLabel('카테고리',{exact:true}).fill('Test category')
 assert.equal(posts.length,0)
 await dialog.getByRole('button',{name:'전체 설정 검토',exact:true}).click()
 assert(await dialog.locator('dt').first().evaluate(el=>{const rect=el.getBoundingClientRect();return rect.top>0&&rect.bottom<innerHeight}))
 const commit=dialog.getByRole('button',{name:'설정 확정·저장',exact:true})
 assert(await commit.isDisabled());assert.equal(posts.length,0)
 await dialog.getByLabel('위 설정과 허용할 제작 단계를 확인했습니다.',{exact:true}).check()
 await commit.click();await dialog.waitFor({state:'hidden'})
 assert.equal(posts.length,1);ids.push(posts[0].id)
 assert.equal(posts[0].settings.delivery.target,'render')
 await page.reload({waitUntil:'domcontentloaded'})
 await page.locator('[data-production-plans]').waitFor()
 await page.locator('[data-production-plans] > summary').click()
 await page.locator('[data-production-plan="'+posts[0].id+'"] > summary').click()
 await page.locator('[data-production-plan="'+posts[0].id+'"]').getByText('설정이 저장되었습니다. 제작 시작을 눌러 실행할 수 있습니다.',{exact:true}).waitFor()
 await page.screenshot({path:path.join(output,remote?'production-setup-live.png':'production-setup-local.png')})
 await page.evaluate(()=>localStorage.setItem('air-ai-chat-locale','th'))
 const thaiHydrated=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/std/ai-chat'&&response.status()===200)
 await page.reload({waitUntil:'domcontentloaded'});await thaiHydrated
 await page.getByRole('textbox',{name:'ข้อความ',exact:true}).fill('English test request')
 await page.getByRole('button',{name:'ผลิตครบทุกขั้นตอน',exact:true}).click();dialog=page.getByRole('dialog')
 assert(!/[가-힣]/.test(await dialog.innerText()))
 await dialog.getByLabel('หมวดหมู่',{exact:true}).fill('Test category')
 await dialog.getByRole('button',{name:'ตรวจสอบการตั้งค่าทั้งหมด',exact:true}).click()
 assert(!/[가-힣]/.test(await dialog.innerText()))
 await page.screenshot({path:path.join(output,remote?'production-setup-thai-live.png':'production-setup-thai-local.png')})
 await dialog.getByRole('button',{name:'ปิดการตั้งค่า',exact:true}).click()
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 assert.deepEqual(errors,[])
 // Settings must not be represented as worker requests, much less finished media.
 const jobs=await db.from('std_ai_chat_requests').select('id').in('id',ids);if(jobs.error)throw jobs.error;assert.deepEqual(jobs.data,[])
 const runs=await db.from('std_ai_chat_production_runs').select('id').in('plan_id',ids);if(runs.error)throw runs.error;assert.deepEqual(runs.data,[])
 const proof={base,ids,authenticated_save_and_db_readback:true,idempotent:true,ownership_isolation:!remote,public_consent_enforced:true,anonymous_denied:true,browser_confirmation_and_reload:true,thai_dialog:true,no_production_enqueued:true,at:new Date().toISOString()}
 fs.writeFileSync(path.join(output,remote?'production-setup-live.json':'production-setup-local.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify(proof))
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
 if(browser)await browser.close();if(client)await client.auth.signOut({scope:'local'})
 if(ids.length)fs.writeFileSync(path.join(output,remote?'cleanup-production-setup-live.sql':'cleanup-production-setup-local.sql'),"begin; set local statement_timeout='10s'; delete from public.std_ai_chat_production_plans where id in ("+ids.map(id=>"'"+id+"'::uuid").join(',')+") and message like 'SETUP-TEST-%'; commit;")
})
