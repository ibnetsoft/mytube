const assert=require('node:assert/strict'),{chromium}=require('@playwright/test'),fs=require('node:fs'),crypto=require('node:crypto')
const base=process.env.STD_CHAT_CLOUD_TEST_URL||'http://127.0.0.1:3038'
assert(['127.0.0.1','localhost'].includes(new URL(base).hostname))
;(async()=>{
 const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:430,height:900}}),page=await context.newPage(),errors=[],writes=[]
 let state={messages:[],tasks:{},actions:[],state:'idle',worker_online:true,script_worker_online:true,older_cursor:null},seq=0
 const bytes=fs.readFileSync('public/favicon.png'),sha=crypto.createHash('sha256').update(bytes).digest('hex')
 await context.addInitScript(()=>localStorage.setItem('std_session_token','fixture'))
 context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)))
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());if(url.origin!==base)return route.abort()
  if(!url.pathname.startsWith('/api/'))return route.continue()
  if(!url.pathname.startsWith('/api/std/ai-chat'))return route.fulfill({json:{success:true,workers:[],templates:[]}})
  if(url.pathname.endsWith('/production-plans'))return route.fulfill({json:{plans:[],channels:[],execution_enabled:false}})
  if(url.pathname.endsWith('/image'))return route.fulfill({contentType:'image/png',body:bytes})
  if(route.request().method()==='POST'){
   const body=route.request().postDataJSON();writes.push(body)
   const result=body.mode==='script_generate'?{script:'Fixture generated script',job_id:'a'.repeat(32)}:{artifact_id:crypto.randomUUID(),sha256:sha}
   state.messages.push({seq:++seq,role:'user',text:body.message,request_id:body.request_id})
   state.tasks[body.request_id]={id:body.request_id,mode:body.mode,state:'completed',attempt:1,created_at:seq,detail:'Fixture result',result}
  }
  return route.fulfill({json:state})
 })
 try{
  for(const path of ['/privacy','/terms','/music-plan-templates','/']){await page.goto(base+path);await page.getByRole('button',{name:'AI채팅',exact:true}).waitFor()}
  const opening=context.waitForEvent('page');await page.getByRole('button',{name:'AI채팅',exact:true}).click();const chat=await opening
  await chat.waitForURL(base+'/std/ai-chat#**');await chat.getByText('대본·이미지 워커 연결됨',{exact:true}).waitFor()
  await chat.getByRole('textbox',{name:'메시지',exact:true}).fill('테스트 제작 요청')
  await chat.getByRole('button',{name:'대본 생성',exact:true}).click();await chat.getByRole('dialog').waitFor();assert.equal(writes.length,0)
  await chat.getByLabel('카테고리',{exact:true}).fill('검증용')
  await chat.getByRole('button',{name:'이 설정으로 대본 생성 시작',exact:true}).click()
  await chat.getByText('생성된 대본 전체 보기',{exact:true}).click();await chat.getByText('Fixture generated script',{exact:true}).waitFor()
  assert.equal(writes[0].mode,'script_generate');assert.equal(writes[0].receipt.confirmed,true);assert.equal(writes[0].receipt.settings.category,'검증용');assert.equal(writes[0].context,null)
  await page.goto(base+'/privacy');await page.getByRole('button',{name:'AI채팅',exact:true}).click();assert.equal(context.pages().length,2)
  await chat.getByLabel('이미지 원본 대본',{exact:true}).waitFor()
  await chat.getByRole('textbox',{name:'메시지',exact:true}).fill('대본 씬 이미지 테스트')
  await chat.getByRole('button',{name:'이미지 생성',exact:true}).click();await chat.getByAltText('AI채팅 생성 이미지',{exact:true}).waitFor()
  assert.equal(writes[1].mode,'image_generate');assert.equal(writes[1].context,null);assert.equal(writes[1].receipt.source_script_request_id,writes[0].request_id);assert.equal(writes[1].receipt.source_scene_number,1)
  await chat.getByLabel('이미지 원본 대본',{exact:true}).selectOption('')
  await chat.getByRole('textbox',{name:'메시지',exact:true}).fill('독립 이미지 테스트')
  await chat.getByRole('button',{name:'이미지 생성',exact:true}).click()
  await chat.waitForFunction(()=>document.querySelectorAll('img[alt="AI채팅 생성 이미지"]').length===2)
  assert.equal(writes[2].mode,'image_generate');assert.equal(writes[2].receipt,null)
  assert.equal(await chat.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[])
  const authContext=await browser.newContext(),authPage=await authContext.newPage();let fallbackAuthorization=''
  process.loadEnvFile('.env.local');const key='sb-'+new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname.split('.')[0]+'-auth-token'
  await authContext.addInitScript(({key})=>localStorage.setItem(key,JSON.stringify({access_token:'fixture-gotrue-token',refresh_token:'fixture-refresh',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer',user:{id:'11111111-2222-4333-a444-555555555555',email:'fixture@example.invalid',aud:'authenticated',role:'authenticated'}})),{key})
  await authContext.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==base)return route.abort();if(url.pathname.endsWith('/production-plans'))return route.fulfill({json:{plans:[],channels:[],execution_enabled:false}});if(url.pathname.startsWith('/api/std/ai-chat')){fallbackAuthorization=route.request().headers().authorization;return route.fulfill({json:{messages:[],tasks:{},actions:[],state:'idle',worker_online:true,older_cursor:null}})}return route.continue()})
  await authPage.goto(base+'/privacy');const authOpening=authContext.waitForEvent('page');await authPage.getByRole('button',{name:'AI채팅',exact:true}).click();const authChat=await authOpening
  await authChat.waitForURL(base+'/std/ai-chat#**');await authChat.getByText('통합워커 연결됨',{exact:true}).waitFor();assert.equal(fallbackAuthorization,'Bearer fixture-gotrue-token');await authContext.close()
  console.log('PASS: all-page launcher, popup reuse across navigation, explicit script-settings start, script result, standalone image request and authenticated SHA-verified image display')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
