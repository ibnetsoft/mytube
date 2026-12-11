// Real authenticated settings API/DB, with explicit start withheld. No generation.
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('@playwright/test')
const rt=require('../../scripts/std_web_runtime.cjs'),db=rt.load('supabaseAdmin').supabaseAdmin
const base=process.env.STD_STORY_SETUP_BASE||'http://127.0.0.1:3054'
assert(['127.0.0.1','localhost'].includes(new URL(base).hostname))
const owner='story-setup-'+crypto.randomUUID()+'@example.invalid',token=rt.load('desktopSession').signDesktopSessionToken(owner),title='STORY-SETUP-TEST-'+crypto.randomUUID()
let browser,plan
;(async()=>{
 browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:438,height:953}}),page=await context.newPage(),errors=[]
 await context.addInitScript(t=>localStorage.setItem('std_session_token',t),token);page.on('pageerror',e=>errors.push(e.message))
 await page.goto(base+'/std/ai-chat',{waitUntil:'domcontentloaded'})
 await page.getByRole('textbox',{name:'메시지',exact:true}).fill(title)
 await page.getByRole('button',{name:'2D 이야기 자동 제작',exact:true}).click()
 const dialog=page.getByRole('dialog')
 assert.equal(await dialog.getByLabel('대본 유형',{exact:true}).inputValue(),'story_animation_2d')
 assert.equal(await dialog.getByLabel('전체 길이(분)',{exact:true}).inputValue(),'3')
 assert.equal(await dialog.getByLabel('음성 선택 방식',{exact:true}).inputValue(),'codex_supervised')
 await dialog.getByRole('button',{name:'전체 설정 검토',exact:true}).click()
 const save=dialog.getByRole('button',{name:'설정 확정·저장',exact:true});assert(await save.isDisabled())
 await dialog.getByRole('checkbox').check()
 const response=page.waitForResponse(r=>r.url().endsWith('/production-plans')&&r.request().method()==='POST')
 await save.click();const received=await response;assert.equal(received.status(),200);plan=(await received.json()).plan
 assert.equal(plan.settings.script.script_style,'story_animation_2d');assert.equal(plan.settings.voice.strategy,'codex_supervised')
 await page.reload({waitUntil:'domcontentloaded'});await page.locator('[data-production-plan="'+plan.id+'"]').waitFor({state:'attached'})
 await page.locator('[data-production-plans]>summary').click();const card=page.locator('[data-production-plan="'+plan.id+'"]');await card.locator('summary').click()
 await card.getByRole('button',{name:'제작 시작',exact:true}).click()
 await page.getByRole('dialog').getByRole('button',{name:'이 설정으로 제작 시작',exact:true}).waitFor()
 await page.keyboard.press('Escape')
 const runs=await db.from('std_ai_chat_production_runs').select('id').eq('plan_id',plan.id);assert.ifError(runs.error);assert.deepEqual(runs.data,[])
 const saved=await db.from('std_ai_chat_production_plans').select('settings').eq('id',plan.id).single();assert.ifError(saved.error);assert.deepEqual(saved.data.settings,plan.settings)
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[])
 fs.mkdirSync(path.join(rt.root,'.codex-temp'),{recursive:true});await page.screenshot({path:path.join(rt.root,'.codex-temp/story-setup-mobile.png')})
 console.log('PASS: story button, 3-minute layered 2D defaults, automatic voice, explicit settings/start confirmation, DB readback, reload, mobile; no production started')
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
 if(browser)await browser.close()
 if(plan)await db.from('std_ai_chat_production_plans').delete().eq('id',plan.id).eq('owner_email',owner)
 await db.from('std_ai_chat_worker_owners').delete().eq('owner_email',owner)
 await db.from('std_ai_chat_threads').delete().eq('owner_email',owner)
})
