// Thai UI/locale bridge and request payloads. All API/media responses are isolated fixtures.
const assert=require('node:assert/strict'),crypto=require('node:crypto'),{chromium,expect}=require('@playwright/test')
const base=process.env.STD_CHAT_TEST_URL||'http://127.0.0.1:3038';assert(['localhost','127.0.0.1'].includes(new URL(base).hostname))
const id='e9233112-f0d7-4b35-91bf-2f892844eb30',api='/api/std/projects/'+id,title='โปรเจกต์ทดสอบภาษา',scenes=[{scene_number:1,scene_text:'ข้อความต้นฉบับ',image_url:'/fixture/still.svg',duration_seconds:3,metadata:{}}],project={id,title,status:'in_progress',scene_ae_editing:true,project_payload:{subtitles:[{id:'s1',scene_number:1,text:'ข้อความต้นฉบับ',start_num:0,end_num:3,start_time:'0',end_time:'3'}],subtitles_saved:true,structure:{scenes}}}
const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')
;(async()=>{
 const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1500,height:1000}}),page=await context.newPage(),errors=[],sends=[]
 let seq=2,fail=true,state={messages:[{seq:1,role:'user',text:'คำขอเดิม',request_id:'script'},{seq:2,role:'assistant',text:'บันทึกบทแล้ว',request_id:'script'}],tasks:{
  script:{id:'script',mode:'script_generate',state:'completed',attempt:1,created_at:1,detail:'대본 초안 저장 완료',reply:'대본 초안을 생성하고 저장했습니다. 아래 작업 카드에서 전체 대본을 확인할 수 있습니다.',result:{script:'บทต้นฉบับภาษาไทย'},receipt:{settings:{title}}},
  image:{id:'image',mode:'image_generate',state:'completed',attempt:1,created_at:2,detail:'새 이미지 후보 등록 완료',result:{artifact_id:'image',sha256:crypto.createHash('sha256').update(bytes).digest('hex')},delivery:{project_id:id,registered:false,scene_number:85}},
  scene:{id:'scene',mode:'scene_edit',state:'completed',attempt:1,created_at:3,context:{project_id:id,project_title:title,scene_number:85},detail:'Codex 답변 완료',timeline:[{at:1,detail:'통합워커에서 Codex가 답변하고 있습니다.'}],result:{kind:'video'}},
 },actions:[],state:'idle',worker_online:true,script_worker_online:true,older_cursor:null}
 context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));page.on('pageerror',e=>errors.push(e.message));await context.addInitScript(()=>localStorage.setItem('std_session_token','fixture'))
 await context.route('**/*',async route=>{
  const r=route.request(),url=new URL(r.url());if(url.origin!==base)return route.abort()
  if(url.pathname.startsWith('/api/std/ai-chat')){
   if(url.pathname.endsWith('/image'))return route.fulfill({contentType:'image/png',body:bytes})
   if(url.pathname.endsWith('/delivery'))return route.fulfill({json:{project_id:id,scene_number:85,registered:false,has_image:true,revision:'fixture'}})
   if(r.method()==='POST'){
    const body=r.postDataJSON();if(fail){fail=false;return route.fulfill({status:409,json:{error:'현재 요청이 끝난 뒤 보내 주세요.'}})}
    sends.push(body);state.messages.push({seq:++seq,role:'user',text:body.message,request_id:body.request_id},{seq:++seq,role:'assistant',text:'ได้รับคำขอแล้ว',request_id:body.request_id})
    state.tasks[body.request_id]={id:body.request_id,mode:body.mode,state:'completed',attempt:1,created_at:seq,reply_locale:body.locale,detail:'Codex 답변 완료',...(body.mode==='script_generate'?{result:{script:'บทใหม่ภาษาไทย'},receipt:body.receipt}:{})}
   }
   return route.fulfill({json:state})
  }
  if(url.pathname==='/fixture/still.svg')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"/>'})
  if(!url.pathname.startsWith('/api/'))return route.continue()
  let body={success:true};if(url.pathname.endsWith('/me'))body={user:{id:'fixture',email:'fixture@example.invalid'}}
  else if(url.pathname.endsWith('/projects'))body={projects:[project]}
  else if(url.pathname===api)body={project,scenes,assets:[]}
  else if(url.pathname.endsWith('/scene-ae'))body={scenes:{},drafts:{}}
  else if(url.pathname.endsWith('/air-motion'))body={enabled:true,renderers:{},jobs:{}}
  else if(url.pathname.endsWith('/speaker-coordinates'))body={count:0,completed:0,scenes:[]}
  else if(url.pathname.endsWith('/topics'))body={topics:[]}
  else if(url.pathname.endsWith('/voices'))body={voices:[]}
  return route.fulfill({json:body})
 })
 try{
  await page.goto(base+'/std?tab=subtitle_vrew&projectId='+id,{waitUntil:'domcontentloaded'});await page.getByText(/^연결됨 /).waitFor({timeout:60000});await page.getByRole('button',{name:'AI채팅',exact:true}).first().waitFor({timeout:60000});await page.getByRole('button',{name:'ภาษาไทย',exact:true}).click()
  const opening=context.waitForEvent('page');await page.getByRole('button',{name:'แชต AI',exact:true}).first().click();const chat=await opening;await chat.setViewportSize({width:450,height:1000})
  await expect(chat.getByRole('heading',{name:'แชต AI',exact:true})).toBeVisible();await expect(chat.getByText('เชื่อมต่อเวิร์กเกอร์รวมแล้ว',{exact:true})).toBeVisible();await expect.poll(()=>chat.locator('html').getAttribute('lang')).toBe('th')
  await chat.getByText(title+' · ฉากที่ 1',{exact:true}).waitFor({timeout:15000})
  await chat.getByAltText('ภาพที่สร้างในแชต AI').waitFor();await chat.locator('details').evaluateAll(nodes=>nodes.forEach(n=>n.open=true))
  assert(!/[가-힣]/.test(await chat.locator('body').innerText()),await chat.locator('body').innerText())
  await chat.locator('[data-task-id="image"]').getByRole('button',{name:'เพิ่มภาพลงฉากในโปรเจกต์',exact:true}).click();await chat.getByRole('dialog',{name:'ยืนยันการเลือกภาพฉาก',exact:true}).waitFor();await chat.getByRole('button',{name:'ยกเลิก',exact:true}).click()
  if(process.env.STD_CHAT_THAI_SCREENSHOT)await chat.screenshot({path:process.env.STD_CHAT_THAI_SCREENSHOT})
  const input=chat.getByRole('textbox',{name:'ข้อความ',exact:true});await input.fill('원문을 유지하세요');await chat.getByRole('button',{name:'ส่ง',exact:true}).click();await expect(chat.getByRole('alert').filter({hasText:'กรุณารอคำขอปัจจุบันเสร็จก่อนส่ง'})).toBeVisible();assert.equal(await input.inputValue(),'원문을 유지하세요')
  await chat.getByRole('button',{name:'ส่ง',exact:true}).click();await chat.getByText('ได้รับคำขอแล้ว',{exact:true}).waitFor();assert.equal(sends[0].locale,'th');assert.equal(sends[0].message,'원문을 유지하세요')
  await input.fill('หัวข้อทดสอบ');await chat.getByRole('button',{name:'สร้างบท',exact:true}).click();await chat.getByRole('dialog').waitFor();assert.equal(sends.length,1)
  await chat.getByLabel('หมวดหมู่',{exact:true}).fill('ทดสอบ');assert(!/[가-힣]/.test(await chat.getByRole('dialog').innerText()));await chat.getByRole('button',{name:'เริ่มสร้างบทด้วยการตั้งค่านี้',exact:true}).click();await expect.poll(()=>sends.length).toBe(2)
  assert.equal(sends[1].locale,'th');assert.equal(sends[1].receipt.settings.language,'ko');assert.equal(sends[1].receipt.confirmed,true)
  await page.getByRole('button',{name:'한국어',exact:true}).click();await chat.getByRole('button',{name:'보내기',exact:true}).waitFor();await page.getByRole('button',{name:'ภาษาไทย',exact:true}).click();await chat.getByRole('button',{name:'ส่ง',exact:true}).waitFor()
  await chat.reload({waitUntil:'domcontentloaded'});await chat.getByRole('button',{name:'ส่ง',exact:true}).waitFor();assert.equal(await chat.locator('html').getAttribute('lang'),'th');assert.equal(await chat.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  await page.goto(base+'/privacy');await page.getByRole('button',{name:'แชต AI',exact:true}).first().click();assert.equal(context.pages().length,2);assert.deepEqual(errors,[])
  console.log('PASS: Thai parent mode -> popup, controls/status/history/errors/settings/media/registration, original request and script language preserved, locale payload, live switching/reload/all-page reuse')
 }finally{await browser.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1})
