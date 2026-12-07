// Conversation ordering and late media sizing: isolated API fixture, no production writes.
const assert=require('node:assert/strict'),crypto=require('node:crypto'),{chromium,expect}=require('@playwright/test')
const base=process.env.STD_CHAT_TEST_URL||'http://127.0.0.1:3038';assert(['127.0.0.1','localhost'].includes(new URL(base).hostname))
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')
;(async()=>{
 const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:450,height:960}}),errors=[]
 const state={messages:[{seq:1,role:'user',request_id:'old-image',text:'이전 이미지 요청'},{seq:2,role:'assistant',request_id:'old-image',text:'이전 이미지 답변'},{seq:3,role:'user',request_id:'current',text:'현재 질문'},{seq:4,role:'assistant',request_id:'current',text:'방금 도착한 답변'}],tasks:{
  orphan:{id:'orphan',mode:'chat',state:'completed',attempt:1,created_at:0,detail:'이전 기록 '.repeat(160)},
  'old-image':{id:'old-image',mode:'image_generate',state:'completed',attempt:1,created_at:1,result:{artifact_id:'fixture',sha256:crypto.createHash('sha256').update(png).digest('hex')}},
  current:{id:'current',mode:'chat',state:'completed',attempt:1,created_at:2,detail:'현재 질문 처리 완료'},
 },actions:[],state:'idle',worker_online:false,older_cursor:null}
 let releaseImage;const imageReady=new Promise(resolve=>releaseImage=resolve)
 page.on('pageerror',e=>errors.push(e.message));await page.addInitScript(()=>localStorage.setItem('std_session_token','fixture'))
 await page.route('**/api/std/ai-chat**',async route=>{if(route.request().url().endsWith('/old-image/image')){await imageReady;return route.fulfill({contentType:'image/png',body:png})}return route.fulfill({json:state})})
 const reply=()=>page.locator('[data-message-role="assistant"] p').last()
 const inLog=()=>reply().evaluate(el=>{const r=el.getBoundingClientRect(),l=el.closest('main').getBoundingClientRect();return r.top>=l.top&&r.bottom<=l.bottom})
 try{
  await page.goto(base+'/std/ai-chat',{waitUntil:'domcontentloaded'});await expect(reply()).toHaveText('방금 도착한 답변');await expect.poll(inLog).toBe(true)
  const order=await page.locator('[aria-label="대화와 작업"] > article').evaluateAll(nodes=>nodes.map(n=>n.dataset.taskId||n.querySelector('p')?.textContent))
  assert.deepEqual(order,['orphan','이전 이미지 요청','old-image','이전 이미지 답변','현재 질문','current','방금 도착한 답변'])
  releaseImage();await page.getByAltText('AI채팅 생성 이미지').evaluate(img=>img.decode());await expect.poll(inLog).toBe(true)
  await page.setViewportSize({width:450,height:700});await expect.poll(inLog).toBe(true)
  const log=page.getByRole('log',{name:'대화',exact:true});await log.hover();await page.mouse.wheel(0,-10000);await expect.poll(()=>log.evaluate(el=>el.scrollTop)).toBe(0)
  state.tasks.current.detail='작업 상태 갱신 '.repeat(120);await page.getByText(state.tasks.current.detail,{exact:true}).waitFor({timeout:10000});await expect.poll(()=>log.evaluate(el=>el.scrollTop)).toBe(0)
  await page.mouse.wheel(0,10000);await expect.poll(()=>log.evaluate(el=>el.scrollHeight-el.scrollTop-el.clientHeight<5)).toBe(true);state.tasks.current.attempt=2;state.messages.push({seq:5,role:'assistant',request_id:'current',text:'같은 요청의 재시도 답변'})
  await expect(reply()).toHaveText('같은 요청의 재시도 답변',{timeout:10000});await expect.poll(inLog).toBe(true);assert.equal(await page.locator('[data-task-id="current"]').count(),1)
  await page.reload({waitUntil:'domcontentloaded'});await expect(reply()).toHaveText('같은 요청의 재시도 답변');await expect.poll(inLog).toBe(true);assert.deepEqual(errors,[])
  console.log('PASS: request/task/answer order, latest answer visible, delayed image and viewport resize follow bottom, intentional reading preserves scroll, retry has one card, reload shows latest reply')
 }finally{releaseImage();await browser.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1})
