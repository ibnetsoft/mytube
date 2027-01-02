// Mobile layout smoke test with local API fixtures only.
const { chromium } = require('@playwright/test')
const assert = require('node:assert/strict')
const dir=process.env.AIR_QA
assert.ok(dir)
const catalog=require('../lib/videoCatalogDefaults.json')
const series=require('../lib/dailySeriesDefaults.json').map((s,i)=>({...s,enabled:i%2===0,applied:true}))
let fail=false
const writes=[]
const base = process.env.STD_WORKSPACE_TEST_URL||'http://127.0.0.1:3137', id = '00000000-0000-4000-8000-000000000100'
const scenes = Array.from({length:3},(_,i)=>({scene_number:i+1,scene_text:'日本語のナレーションです。',image_url:'/fixture.svg',start_seconds:i*5,end_seconds:(i+1)*5,duration_seconds:5}))
const subtitles = scenes.map((scene,i)=>({id:`s${i}`,scene_number:i+1,text:scene.scene_text,start_num:i*5,end_num:(i+1)*5,start_time:i*5,end_time:(i+1)*5,translation_manual:true}))
const project={id,title:'모바일 화면 확인 프로젝트',status:'in_progress',language:'ja',project_payload:{script:'日本語のナレーションです。',structure:{required_video_scene_count:0,scenes},scenes,subtitles,render_settings:{}},progress_payload:{}}
const topic={id:3428,topic:'日本語の長いタイトル テスト',generated_title:'日本語の長いタイトル テスト',category_name:'무협 웹툰',language:'ja',assigned_duration_minutes:10,scene_count:26,video_not_required:true,pregenerated_structure:{scenes}}
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try {
  const page=await browser.newPage({viewport:{width:1440,height:930}})
  const errors=[];page.on('pageerror',error=>{console.log(error.message);errors.push(error.message)})
  await page.addInitScript(()=>{localStorage.setItem('std_session_token','fixture')})
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url()); if(u.origin!==base)return route.abort()
   if(u.pathname==='/fixture.svg')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="green"/></svg>'})
   if(!u.pathname.startsWith('/api/'))return route.continue()
   let body={success:true};if(u.pathname.endsWith('/me'))body={success:true,user:{id:'fixture',email:'fixture@example.invalid'}}
   if(u.pathname.endsWith('/projects'))body={success:true,projects:[project]}
   if(u.pathname===`/api/std/projects/${id}`)body={success:true,project,scenes,assets:[]}
   if(u.pathname.endsWith('/topics'))body={success:true,topics:[topic]}
   if(u.pathname.endsWith('/topic-submissions'))body={success:true,items:[],categories:[]}
   if(u.pathname.endsWith('/voices'))body={success:true,voices:[]}
   if(u.pathname.endsWith('/speaker-coordinates'))body={success:true,scenes:[],state:'complete',count:0,results:[]}
   if(route.request().method()!=='GET' && /series|production-center|video-categories/.test(u.pathname))writes.push(u.pathname)
   if(u.pathname.endsWith('/video-categories')){
     if(fail)return route.fulfill({status:502,json:{error:'test'}})
     body={categories:catalog.map(c=>({...c,dailyEnabled:series.some(s=>s.id===c.asset&&s.enabled)}))}
   }
   if(u.pathname.endsWith('/social/state'))body={channels:[],jobs:[],origin:base}
   if(u.pathname.endsWith('/social/projects'))body={items:[],recent:[]}
   if(u.pathname.endsWith('/web-series'))body={categories:catalog,schedules:[],jobs:[],account:null}
   if(u.pathname.endsWith('/daily-series/channel'))body={channels:{},registered:0,lastRelease:null}
   if(u.pathname.endsWith('/daily-series'))body={series,managed:true,managedIds:series.map(s=>s.id)}
   if(u.pathname.endsWith('/daily-series/overview'))body={snapshot:{at:Date.now(),items:series.map((s,i)=>({id:s.id,status:['working','off','waiting','off','registered'][i],start:s.production,day:'2026-12-30'}))}}
   return route.fulfill({json:body})
  })

  assert.ok(/^http:\/\/(localhost|127\.0\.0\.1):[0-9]+$/.test(base))
  page.setDefaultTimeout(10000)
  await page.goto(base+'/std',{waitUntil:'domcontentloaded',timeout:75000})
  async function check(name,text){
    await page.getByText(text,{exact:true}).first().waitFor({state:'visible'})
    await page.evaluate(()=>document.fonts.ready)
    const dims=await page.locator('main').evaluate(m=>[m.scrollWidth,m.clientWidth])
    console.log(name,dims)
    await page.screenshot({path:dir+'/'+name+'.png'})
    assert.ok(dims[0]<=dims[1]+1,name+' overflow')
  }
  const nav=async text=>{
    if(page.viewportSize().width<768)await page.locator('[aria-controls="studio-menu"]').click()
    await page.getByRole('navigation',{name:'주 메뉴'}).getByRole('button',{name:text,exact:true}).click()
  }
  await check('overview','등록 완료')
  const background=()=>page.locator('main').evaluate(el=>getComputedStyle(el).backgroundColor)
  assert.equal(await background(),'rgb(16, 25, 25)')
  await page.getByRole('button',{name:'라이트 모드로 전환'}).click()
  assert.equal(await background(),'rgb(246, 246, 242)')
  await page.reload({waitUntil:'domcontentloaded'})
  await check('overviewLight','등록 완료')
  assert.equal(await background(),'rgb(246, 246, 242)')
  await page.getByRole('button',{name:'다크 모드로 전환'}).click()
  await nav('새 영상');await check('create','매일 자동 제작 3')
  await nav('내 작업');await check('work','상세 목록 열기')
  await nav('자동 제작');await check('schedule','기존 제작 채팅 예약')
  await nav('채널 관리');await check('channels','계정 연결 · 카테고리 설정')
  await nav('설정');await check('settings','프로젝트 출력 설정')
  await nav('제작 도구');await check('tools','토픽 등록')
  await page.setViewportSize({width:375,height:812})
  await nav('대시보드');await check('phone','제작 현황')
  await page.getByRole('button',{name:'라이트 모드로 전환'}).click()
  await page.getByRole('button',{name:'다크 모드로 전환'}).click()
  assert.equal(await background(),'rgb(16, 25, 25)')
  await nav('자동 제작');await check('phoneSchedule','기존 제작 채팅 예약')
  await nav('새 영상');await check('phoneCreate','매일 자동 제작 3')
  await nav('내 작업');await check('phoneWork','상세 목록 열기')
  await nav('채널 관리');await check('phoneChannels','계정 연결 · 카테고리 설정')
  await nav('설정');await check('phoneSettings','프로젝트 출력 설정')
  await nav('제작 도구');await check('phoneTools','토픽 등록')
  fail=true
  await nav('새 영상');await check('failed','예약 확인 불가')
  assert.equal(await page.getByText('매일 자동 제작 0').count(),0)
  fail=false
  await page.getByRole('button',{name:'다시 불러오기',exact:true}).click()
  await page.getByText('매일 자동 제작 3',{exact:true}).waitFor()
  await nav('자동 제작')
  await page.getByText('기존 제작 채팅 예약',{exact:true}).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('settings_tab'),'daily_series')
  await page.reload({waitUntil:'domcontentloaded'})
  await page.getByText('기존 제작 채팅 예약',{exact:true}).waitFor()
  await nav('내 작업')
  await page.getByRole('button',{name:'상세 목록 열기'}).click()
  await page.getByRole('button',{name:'닫기',exact:true}).click()
  await page.locator('main').getByText('모바일 화면 확인 프로젝트',{exact:true}).click()
  await page.waitForURL(url=>url.searchParams.get('tab')==='topics')
  await page.goto(base+'/std?tab=topic_submissions',{waitUntil:'domcontentloaded'})
  await page.getByText('매일 자동 제작 3',{exact:true}).click()
  await page.getByText('한국 중장년 반전극',{exact:true}).click()
  await check('phoneForm','← 카테고리 목록')
  await page.getByRole('button',{name:'← 카테고리 목록'}).click()
  await page.getByText('매일 자동 제작 3',{exact:true}).waitFor()
  await nav('제작 도구')
  await page.getByText('토픽 등록',{exact:true}).click()
  await check('phoneManual','전체 작업 공간 열기 →')
  assert.deepEqual(writes,[])
  assert.deepEqual(errors,[])
  console.log('PASS')
 }catch(e){console.error(e);process.exitCode=1}finally{await browser.close()}
})()
