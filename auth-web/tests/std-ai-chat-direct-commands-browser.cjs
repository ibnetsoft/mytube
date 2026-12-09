// Browser transport fixture; actual dispatch/production is verified separately.
const assert=require('node:assert/strict'),{chromium}=require('@playwright/test')
const base=process.env.STD_CHAT_CLOUD_TEST_URL||'http://127.0.0.1:3053'
assert(['localhost','127.0.0.1'].includes(new URL(base).hostname))
;(async()=>{
 const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:450,height:960}}),page=await context.newPage()
 const writes=[],errors=[],project='11111111-1111-4111-a111-111111111111'
 let state={messages:[],tasks:{},actions:[],state:'idle',worker_online:true,older_cursor:null},seq=0
 page.on('pageerror',e=>errors.push(e.message))
 await context.addInitScript(()=>{localStorage.setItem('std_session_token','fixture');window.addEventListener('message',e=>{if(e.data?.type==='air:chat:prepare'||e.data?.type==='air:chat:scene-command')window.__unexpectedBridge=(window.__unexpectedBridge||0)+1})})
 await context.route('**/api/std/ai-chat**',async route=>{
  const request=route.request()
  const pathname=new URL(request.url()).pathname
  if(pathname.includes('/production-plans'))return route.fulfill({json:{plans:[],channels:[]}})
  if(pathname.includes('/production-runs'))return route.fulfill({json:{runs:[]}})
  if(pathname.includes('/channels'))return route.fulfill({json:{channels:[]}})
  if(request.method()==='POST'){
   const body=request.postDataJSON();writes.push(body)
   state={...state,messages:[...state.messages,{seq:++seq,role:'user',text:body.message,request_id:body.request_id}],tasks:{...state.tasks,[body.request_id]:{id:body.request_id,mode:'chat',state:'completed',attempt:1,created_at:seq,detail:'Fixture handoff accepted'}}}
  }
  return route.fulfill({json:state})
 })
 try{
  await page.goto(base+'/std/ai-chat#bridge=direct-fixture')
  const box=page.getByRole('textbox',{name:'메시지',exact:true});await box.waitFor()
  await page.evaluate(project=>window.postMessage({type:'air:chat:context',bridge:'direct-fixture',locale:'ko',context:{project_id:project,project_title:'다른 씬이 선택된 프로젝트',view:'subtitle_vrew',scene_number:27,can_edit:true,cut_id:'CUT_027',scene_text:'selected other scene',direction:''}},location.origin),project)
  await page.getByText(/씬 27/).first().waitFor()
  await box.fill('24씬을 영상클립으로 만들어서 적용해줘');await box.press('Enter')
  await page.waitForFunction(()=>document.querySelector('textarea').value==='')
  assert.equal(writes.length,1);assert.equal(writes[0].mode,'chat');assert.equal(writes[0].context.scene_number,27)
  assert.equal(writes[0].message,'24씬을 영상클립으로 만들어서 적용해줘');assert.equal(writes[0].receipt,null)
  await box.fill('24씬 AE로 만들어줘');await page.getByRole('button',{name:'보내기',exact:true}).click()
  await page.waitForFunction(()=>document.querySelector('textarea').value==='')
  assert.equal(writes.length,2);assert.equal(writes[1].mode,'chat')
  assert.equal(await page.evaluate(()=>window.__unexpectedBridge||0),0)
  assert.deepEqual((await page.getByRole('alert').allTextContents()).filter(Boolean),[])
  await box.fill('24씬 입모양을 옆얼굴에 맞게 다시 수정해줘');await page.getByRole('button',{name:'씬 수정 요청',exact:true}).click()
  await page.waitForFunction(()=>document.querySelector('textarea').value==='')
  assert.equal(writes.length,3);assert.equal(writes[2].mode,'chat');assert.equal(writes[2].receipt,null)
  assert.deepEqual(errors,[])
  console.log('PASS: Enter/send/optional shortcut queue original instructions once despite another selected scene; no selection-gated renderer or draft bridge')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
