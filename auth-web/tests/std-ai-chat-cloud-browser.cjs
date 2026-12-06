// Isolated API/media fixture against the built web app. No production writes.
const assert=require('node:assert/strict'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process')
const {chromium}=require('@playwright/test'),base=process.env.STD_CHAT_CLOUD_TEST_URL||'http://127.0.0.1:3038'
assert(['localhost','127.0.0.1'].includes(new URL(base).hostname))
const projectId='11111111-1111-4111-a111-111111111111',taskId='22222222-2222-4222-a222-222222222222'
;(async()=>{
 const ffmpeg=execFileSync('python',['-c','import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())'],{encoding:'utf8'}).trim()
 const clip=color=>execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-f','lavfi','-i',`color=c=${color}:s=160x90:r=24`,'-t','3','-c:v','libx264','-pix_fmt','yuv420p','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'])
 const media={before:clip('red'),after:clip('blue')},sha=v=>crypto.createHash('sha256').update(v).digest('hex')
 const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:450,height:960}}),page=await context.newPage()
 let state={messages:[],tasks:{},actions:[],state:'idle',worker_online:false,older_cursor:null},selected='after',revision=1,seq=0,localRequests=0
 const writes=[],errors=[];page.on('pageerror',e=>errors.push(e.message))
 const comparison=()=>({revision:'revision-'+revision,selected,can_restore:selected==='after',can_reapply:selected==='before'})
 const data=()=>JSON.parse(JSON.stringify(state))
 await context.addInitScript(()=>localStorage.setItem('std_session_token','fixture'))
 await context.route('**/*',async route=>{
  const url=new URL(route.request().url());if(url.hostname==='127.0.0.1'&&url.port==='3003'){localRequests++;return route.abort()}
  if(url.origin!==base)return route.abort()
  if(url.pathname.startsWith('/fixture/'))return route.fulfill({contentType:'video/mp4',body:media[url.pathname.includes('before')?'before':'after']})
  if(!url.pathname.startsWith('/api/std/ai-chat'))return route.continue()
  const request=route.request(),body=request.method()==='POST'?request.postDataJSON():null
  if(body)writes.push({path:url.pathname,body})
  if(url.pathname.endsWith('/media')){const version=url.searchParams.get('version');return route.fulfill({json:{url:base+'/fixture/'+version+'.mp4',sha256:sha(media[version])}})}
  if(url.pathname.endsWith('/comparison'))return route.fulfill({json:comparison()})
  if(url.pathname.endsWith('/select-version')){state.actions=[{id:body.request_id,parent_request_id:taskId,state:'queued',attempt:1,created_at:Date.now()/1000}];state.state='running'}
  else if(url.pathname.endsWith('/retry')){state.tasks[url.pathname.split('/').at(-2)].state='working';state.tasks[url.pathname.split('/').at(-2)].attempt++;state.state='running'}
  else if(url.pathname.endsWith('/cancel')){state.tasks[url.pathname.split('/').at(-2)].state='cancelled';state.state='idle'}
  else if(body){
   const id=body.request_id;state.messages.push({seq:++seq,role:'user',text:body.message,request_id:id});state.state='running'
   state.tasks[id]={id,mode:body.mode,state:'queued',attempt:1,created_at:Date.now()/1000,context:body.context,detail:'통합워커 수신 대기'}
  }
  return route.fulfill({json:data()})
 })
 try{
  await page.goto(base+'/std/ai-chat')
  await page.getByText('통합워커 연결 대기 · 요청은 웹에 저장됩니다',{exact:true}).waitFor()
  await page.getByRole('textbox',{name:'메시지',exact:true}).fill('다른 기기에서도 볼 수 있는 질문')
  await page.getByRole('button',{name:'보내기',exact:true}).click()
  await page.getByRole('button',{name:'작업 취소',exact:true}).click();await page.getByText(/취소됨/).waitFor()
  const id=Object.keys(state.tasks)[0];assert.equal(writes[0].path,'/api/std/ai-chat');assert.equal(writes[0].body.mode,'chat')
  state.tasks[id].state='failed';await page.getByRole('button',{name:'같은 요청 다시 시도',exact:true}).waitFor({timeout:10000})
  await page.getByRole('button',{name:'같은 요청 다시 시도',exact:true}).click();assert.equal(writes.at(-1).body.expected_attempt,1)
  state.state='idle';state.worker_online=true;state.tasks[id].state='completed'
  state.messages.push({seq:++seq,role:'assistant',text:'Supabase에서 읽은 완료 답변',request_id:id})
  state.tasks[taskId]={id:taskId,mode:'scene_edit',state:'completed',attempt:1,created_at:Date.now()/1000,context:{project_id:projectId,project_title:'웹 비교 테스트',scene_number:1},result:{kind:'video'}}
  await page.getByRole('button',{name:'수정 전후 비교',exact:true}).waitFor({timeout:10000});await page.getByRole('button',{name:'수정 전후 비교',exact:true}).click()
  await page.getByRole('button',{name:'씬 1 수정 전 영상 불러오기',exact:true}).click();await page.getByLabel('씬 1 수정 전 영상',{exact:true}).waitFor()
  await page.getByRole('button',{name:'씬 1 수정 후 영상 불러오기',exact:true}).click();await page.getByLabel('씬 1 수정 후 영상',{exact:true}).waitFor()
  await page.waitForFunction(()=>[...document.querySelectorAll('video')].every(v=>v.readyState>=1));await page.getByRole('button',{name:'같은 구간 재생',exact:true}).click()
  await page.waitForFunction(()=>[...document.querySelectorAll('video')].every(v=>!v.paused&&v.currentTime>0));assert(await page.getByLabel('씬 1 수정 전 영상',{exact:true}).evaluate(v=>v.muted))
  await page.getByRole('button',{name:'이전 영상으로 되돌리기',exact:true}).click();await page.getByRole('button',{name:'취소',exact:true}).click()
  assert(!writes.some(w=>w.path.endsWith('/select-version')))
  await page.getByRole('button',{name:'이전 영상으로 되돌리기',exact:true}).click();await page.getByRole('button',{name:'적용',exact:true}).click()
  assert.equal(writes.at(-1).body.version,'before');assert(writes.at(-1).body.request_id)
  selected='before';revision++;state.actions[0].state='completed';state.actions[0].selection=comparison();state.state='idle'
  await page.getByText('현재 씬: 이전 영상 선택됨',{exact:true}).waitFor({timeout:10000})
  await page.getByRole('button',{name:'수정본 다시 적용',exact:true}).click();await page.getByRole('button',{name:'적용',exact:true}).click()
  selected='after';revision++;state.actions[0].state='completed';state.actions[0].selection=comparison();state.state='idle'
  await page.getByText('현재 씬: 수정 후 영상 선택됨',{exact:true}).waitFor({timeout:10000})
  await page.reload();await page.getByText('Supabase에서 읽은 완료 답변',{exact:true}).waitFor();assert.equal(localRequests,0)
  const other=await context.newPage();await other.goto(base+'/std/ai-chat');await other.getByText('Supabase에서 읽은 완료 답변',{exact:true}).waitFor();await other.close()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[])
  console.log('PASS: web-only queue, offline persistence, cancel, same-request retry, database reply, verified before/after playback, restore/reapply, reload, another tab, narrow layout; no localhost worker calls')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
