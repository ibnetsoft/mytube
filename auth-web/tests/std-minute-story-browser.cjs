// Browser test with intercepted API requests. No production jobs or DB writes.
const assert=require('node:assert/strict')
const {chromium}=require('@playwright/test')
const rt=require('../../scripts/std_web_runtime.cjs')
const {minuteGenres,minuteStorySettings}=rt.load('stdMinuteStory')
const {storyAnimationDefaults}=rt.load('stdStoryAnimation')
const base=process.env.MINUTE_TEST_URL||'http://127.0.0.1:3167'
assert(['127.0.0.1','localhost'].includes(new URL(base).hostname))
assert.throws(()=>minuteStorySettings('   ','fantasy'))
assert.equal(storyAnimationDefaults('hello').script.duration_minutes,3)
;(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.MINUTE_BROWSER?{channel:process.env.MINUTE_BROWSER}:{})})
 try{
  for(const [key,genre] of Object.entries(minuteGenres)){
   const ctx=await browser.newContext({viewport:{width:key==='drama'?1280:390,height:844}})
   const page=await ctx.newPage(),writes=[],errors=[]
   page.setDefaultTimeout(8000)
   page.on('pageerror',e=>errors.push(e.message))
   await ctx.addInitScript(()=>{localStorage.setItem('std_session_token','fixture');localStorage.setItem('air-ai-chat-locale','ko')})
   await ctx.route('**/api/**',async route=>{
    const req=route.request(),url=new URL(req.url())
    if(req.method()==='POST')writes.push({path:url.pathname,body:req.postDataJSON()})
    if(url.pathname.endsWith('/production-plans')){
     if(req.method()==='POST')return route.fulfill({json:{plan:{...req.postDataJSON(),status:'setup_confirmed',settings_sha256:'a'.repeat(64)},started:false}})
     return route.fulfill({json:{plans:[],channels:[],execution_enabled:true}})
    }
    if(url.pathname.endsWith('/production-runs'))return route.fulfill({json:{runs:[]}})
    return route.fulfill({json:{messages:[],tasks:{},actions:[],state:'idle',worker_online:true,script_worker_online:true,older_cursor:null}})
   })
   const topic='오래된 우체통에서 도착한 편지'
   await page.goto(base+'/std/ai-chat')
   await page.getByRole('textbox',{name:'메시지',exact:true}).fill(topic)
   await page.getByRole('button',{name:key==='drama'?'2D 이야기 자동 제작':'전체 제작',exact:true}).click()
   const d=page.getByRole('dialog'),button=name=>d.getByRole('button',{name,exact:true})
   assert(await d.evaluate(el=>el.scrollWidth<=el.clientWidth))
   await button(genre.label).click()
   assert.equal(writes.length,0)
   assert(await button('설정 확정·저장').isDisabled())
   await button('설정 수정').click()
   assert.equal(await d.getByLabel('전체 길이(분)',{exact:true}).inputValue(),'1')
   assert.equal(await d.getByLabel('카테고리',{exact:true}).inputValue(),genre.label)
   const changed=key==='fantasy'?'그림자를 돌려주는 우체국':topic
   const brief=key==='mystery'?'별도의 줄거리와 원래 제목':changed
   if(key==='fantasy')await d.getByLabel('제목·주제',{exact:true}).fill(changed)
   const request=d.getByRole('textbox',{name:'제작 요청문',exact:true})
   assert.equal(await request.inputValue(),changed)
   if(key==='mystery')await request.fill(brief)
   await button('전체 설정 검토').click()
   await d.getByRole('checkbox').check()
   await button('설정 확정·저장').click()
   await page.getByText('설정이 저장되었습니다. 제작 시작을 눌러 실행할 수 있습니다.',{exact:true}).waitFor({state:'attached'})
   const start=page.getByRole('button',{name:'제작 시작',exact:true})
   await start.waitFor({state:'visible'})
   assert(await start.evaluate(el=>el.getBoundingClientRect().top>=0&&el.getBoundingClientRect().bottom<=innerHeight))
   await start.click()
   await page.getByRole('button',{name:'이 설정으로 제작 시작',exact:true}).waitFor()
   await page.keyboard.press('Escape')
   assert.equal(writes.length,1)
   assert(writes[0].path.endsWith('/production-plans'))
   const settings=writes[0].body.settings
   assert.equal(writes[0].body.message,brief)
   assert.equal(await page.getByRole('textbox',{name:'메시지',exact:true}).inputValue(),'')
   assert.deepEqual(settings,minuteStorySettings(changed,key))
   assert.equal(settings.script.duration_minutes,1)
   assert.equal(settings.voice.strategy,'codex_supervised')
   assert.equal(settings.delivery.target,'render')
   assert.equal(settings.delivery.visibility,'private')
   assert.deepEqual(errors,[])
   console.log('PASS',key)
   await ctx.close()
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
