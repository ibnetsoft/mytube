const assert=require('node:assert/strict'),{chromium}=require('@playwright/test')
const base=process.env.STD_CHAT_CLOUD_TEST_URL||'http://127.0.0.1:3038'
assert(['localhost','127.0.0.1'].includes(new URL(base).hostname))
;(async()=>{
 const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1500,height:960}}),page=await context.newPage(),writes=[],errors=[]
 let local=0,state={messages:[],tasks:{},actions:[],state:'idle',worker_online:true,older_cursor:null}
 await context.addInitScript(()=>{localStorage.setItem('std_session_token','fixture');localStorage.setItem('std_current_nav','topics')})
 context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)))
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());if(url.origin!==base){if(url.hostname==='127.0.0.1'&&url.port==='3003')local++;return route.abort()}
  if(!url.pathname.startsWith('/api/'))return route.continue()
  if(url.pathname.startsWith('/api/std/ai-chat')){
   if(route.request().method()==='POST'){
    const body=route.request().postDataJSON();writes.push(body)
    state={...state,messages:[{seq:1,role:'user',text:body.message},{seq:2,role:'assistant',text:'웹 기반 답변 확인'}]}
   }
   return route.fulfill({json:state})
  }
  let json={success:true,projects:[],topics:[],voices:[],categories:[]}
  if(url.pathname.endsWith('/me'))json={success:true,user:{id:'fixture',email:'fixture@example.invalid',full_name:'fixture',membership:'std'}}
  return route.fulfill({json})
 })
 try{
  await page.goto(base+'/std?tab=topics',{waitUntil:'domcontentloaded'})
  await page.getByText(/^연결됨 /).waitFor({timeout:60000})
  const button=page.getByRole('button',{name:'AI채팅',exact:true});await button.waitFor({timeout:60000})
  const opening=context.waitForEvent('page');await button.click();const popup=await opening
  await popup.waitForURL(base+'/std/ai-chat#**');await popup.getByRole('textbox',{name:'메시지',exact:true}).waitFor()
  assert.equal(await popup.evaluate(()=>window.opener),null)
  await popup.getByRole('textbox',{name:'메시지',exact:true}).fill('웹 질문 전송')
  await popup.getByRole('button',{name:'보내기',exact:true}).click();await popup.getByText('웹 기반 답변 확인',{exact:true}).waitFor()
  assert.equal(writes.length,1);assert.equal(writes[0].context,null);assert.equal(writes[0].receipt,null)
  await button.click();assert.equal(context.pages().length,2)
  assert.equal(local,0);assert.deepEqual(errors,[])
  console.log('PASS: real footer button opens same-origin web popup, bridge preparation, database API send/reply, popup reuse, no local-worker connection')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
