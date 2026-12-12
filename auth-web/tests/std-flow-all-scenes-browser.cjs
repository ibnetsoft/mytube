const {chromium}=require('@playwright/test'),assert=require('node:assert/strict'),fs=require('node:fs')
const base=process.env.FLOW_MODE_TEST_URL||'http://127.0.0.1:3047'
assert(['127.0.0.1','localhost'].includes(new URL(base).hostname))
;(async()=>{
 const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:430,height:900}}),page=await context.newPage(),writes=[],errors=[]
 try{
  page.on('pageerror',e=>errors.push(e.message))
  await context.addInitScript(()=>{localStorage.setItem('std_session_token','fixture');localStorage.setItem('air-ai-chat-locale','ko')})
  await context.route('**/api/**',async route=>{
   const url=new URL(route.request().url())
   if(url.pathname.endsWith('/production-plans')){
    if(route.request().method()==='POST'){const body=route.request().postDataJSON();writes.push(body);return route.fulfill({json:{plan:{...body,status:'setup_confirmed',settings_sha256:'a'.repeat(64)},started:false}})}
    return route.fulfill({json:{plans:[],channels:[],execution_enabled:true}})
   }
   if(url.pathname.endsWith('/production-runs'))return route.fulfill({json:{runs:[]}})
   return route.fulfill({json:{messages:[],tasks:{},actions:[],state:'idle',worker_online:true,script_worker_online:true,older_cursor:null}})
  })
  await page.goto(base+'/std/ai-chat#flow-mode-browser')
  await page.getByRole('textbox',{name:'메시지',exact:true}).fill('모든 씬 Flow 모드 검증')
  await page.getByRole('button',{name:'전체 제작',exact:true}).click()
  const dialog=page.getByRole('dialog');await dialog.getByLabel('카테고리',{exact:true}).fill('검증')
  await dialog.getByLabel(/^제작 유형/).selectOption('flow_all_scenes')
  assert.equal(await dialog.getByLabel('영상 씬 수',{exact:true}).isDisabled(),true)
  assert.equal(await dialog.getByLabel(/^패럴럭스 범위/).inputValue(),'selective')
  await dialog.getByRole('button',{name:'전체 설정 검토',exact:true}).click()
  await dialog.getByText('전체 씬 자동 적용',{exact:true}).waitFor()
  assert.equal(writes.length,0)
  await dialog.getByRole('checkbox').check()
  fs.mkdirSync('../output/flow-mode-browser',{recursive:true})
  await page.screenshot({path:'../output/flow-mode-browser/settings.png'})
  await dialog.getByRole('button',{name:'설정 확정·저장',exact:true}).click()
  await page.getByText('설정이 저장되었습니다. 제작 시작을 눌러 실행할 수 있습니다.',{exact:true}).waitFor({state:'attached'})
  assert.equal(writes.length,1);assert.equal(writes[0].settings.script.production_mode,'flow_all_scenes')
  assert.equal(writes[0].confirmed,true);assert.deepEqual(errors,[])
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  console.log('PASS: mobile Flow mode selection, derived fields, explicit review, settings save, no production dispatch')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
