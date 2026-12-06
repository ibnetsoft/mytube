// Isolated browser fixture: no production reads or writes.
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path')
const {chromium}=require('@playwright/test'),{execFileSync}=require('node:child_process')
const assets=path.resolve(__dirname,'../../worker/codex_console'), base='http://127.0.0.1:3048'
const id='11111111-1111-4111-a111-111111111111'
;(async()=>{
 const ffmpeg=execFileSync('python',['-c','import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())'],{encoding:'utf8'}).trim()
 const mp4=execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=blue:s=160x90:r=24','-t','3','-c:v','libx264','-pix_fmt','yuv420p','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'])
 const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:450,height:960}})
 let selected='after',revision=1,conflict=false,reads=0;const writes=[],errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 const comparison=()=>({selected,revision:'2026-12-06T00:00:0'+revision+'Z',can_restore:selected==='after',can_reapply:selected==='before'})
 try{
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());assert.equal(url.origin,base)
   if(url.pathname==='/chat')return route.fulfill({contentType:'text/html',body:fs.readFileSync(path.join(assets,'chat-popup.html'),'utf8').replace('__LOCAL_TOKEN__','fixture')})
   if(url.pathname.startsWith('/assets/'))return route.fulfill({contentType:url.pathname.endsWith('.js')?'text/javascript':'text/css',body:fs.readFileSync(path.join(assets,path.basename(url.pathname)))})
   if(url.pathname.endsWith('/media'))return route.fulfill({contentType:'video/mp4',body:mp4})
   if(url.pathname.endsWith('/comparison'))return route.fulfill({json:comparison()})
   if(url.pathname.endsWith('/select-version')){
    const body=route.request().postDataJSON();writes.push(body)
    if(conflict)return route.fulfill({status:409,json:{detail:'비교 후 씬이 변경되었습니다.'}})
    assert.equal(body.expected_attempt,1);assert.equal(body.expected_revision,comparison().revision)
    selected=body.version;revision++;return route.fulfill({json:comparison()})
   }
   if(url.pathname==='/api/chat'){
    reads++;return route.fulfill({json:{state:'idle',error:'',messages:[],tasks:{[id]:{id,state:'completed',attempt:1,context:{project_id:id,project_title:'비교 테스트',scene_number:1},created_at:1,updated_at:2,result:{kind:'video',asset_id:'after',sha256:'b'.repeat(64)}}}}})
   }
   return route.abort()
  })
  await page.goto(base+'/chat')
  const after=page.getByLabel('씬 1 완료 영상',{exact:true})
  await page.getByRole('button',{name:'수정 전후 비교',exact:true}).click()
  await page.getByText('현재 씬: 수정 후 영상 선택됨',{exact:true}).waitFor()
  const before=page.getByLabel('씬 1 수정 전 영상',{exact:true})
  await before.waitFor();assert(await before.evaluate(v=>v.muted))
  await after.evaluate(v=>v.load());await page.waitForFunction(()=>[...document.querySelectorAll('video')].every(v=>v.readyState>=1))
  await page.getByRole('button',{name:'같은 구간 재생',exact:true}).click()
  await page.waitForFunction(()=>[...document.querySelectorAll('video')].every(v=>!v.paused&&v.currentTime>0))
  assert(Math.abs(await before.evaluate(v=>v.currentTime)-await after.evaluate(v=>v.currentTime))<.3)
  await after.evaluate(v=>v.pause())
  await page.getByRole('button',{name:'이전 영상으로 되돌리기',exact:true}).click()
  assert.equal(writes.length,0)
  await page.getByRole('button',{name:'취소',exact:true}).click();assert.equal(writes.length,0)
  await page.getByRole('button',{name:'이전 영상으로 되돌리기',exact:true}).click()
  await page.getByRole('button',{name:'적용',exact:true}).click()
  await page.getByText('현재 씬: 이전 영상 선택됨',{exact:true}).waitFor()
  assert.equal(writes.length,1);assert.equal(writes[0].version,'before')
  await page.getByRole('button',{name:'수정본 다시 적용',exact:true}).click();await page.getByRole('button',{name:'적용',exact:true}).click()
  await page.getByText('현재 씬: 수정 후 영상 선택됨',{exact:true}).waitFor();assert.equal(writes.length,2)
  await page.getByRole('button',{name:'비교 닫기',exact:true}).click();assert(await after.isVisible());assert(!await before.isVisible())
  await page.getByRole('button',{name:'수정 전후 비교',exact:true}).click();assert(await after.isVisible());assert(await before.isVisible())
  conflict=true;await page.getByRole('button',{name:'이전 영상으로 되돌리기',exact:true}).click();await page.getByRole('button',{name:'적용',exact:true}).click()
  await page.getByText(/비교 후 씬이 변경되었습니다/).waitFor();assert(await page.getByRole('button',{name:'이전 영상으로 되돌리기',exact:true}).isDisabled())
  await page.getByRole('button',{name:'선택 상태 새로고침',exact:true}).click();await page.getByText('현재 씬: 수정 후 영상 선택됨',{exact:true}).waitFor()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
  await page.reload();await page.getByRole('button',{name:'수정 전후 비교',exact:true}).click();await page.getByText('현재 씬: 수정 후 영상 선택됨',{exact:true}).waitFor()
  assert.deepEqual(errors,[]);assert(reads>=2)
  console.log('PASS: before/after playback, synchronized interval, mute, confirmation/cancel, restore, reapply, stale conflict, refresh, reopen, reload, narrow layout')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
