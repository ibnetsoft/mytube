// Run against a local production build with no external calls.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
const ops=require('./load-ts-module.cjs')('lib/shoppingOps.ts')
const base='http://127.0.0.1:34731',dir=process.env.AIR_QA
const board=ops.blank()
board.directory='1'.repeat(24)
board.profiles=board.channels.map((c,i)=>({id:c.id,account:'',hidden:[],token:String(i+1).repeat(24)}))
board.profiles[0].account=board.channels[0].account='channel-A'
board.products=board.channels.map((c,i)=>ops.offer({id:'P'+i,name:c.keywords.split(',')[0],category:c.category,model:'MODEL'+i,stock:'in_stock',link:'https://shop.invalid/item/'+i,url:'https://shop.invalid/product/'+i,expires:'2099-12-31',rights:'제품 사진 상업적 사용 허가',facts:'판매자 제공 크기 표기 자료'},'fixture'))
;(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true})
 try{
  const page=await browser.newPage({viewport:{width:1440,height:960},deviceScaleFactor:.7})
  const errors=[],writes=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(()=>localStorage.setItem('std_session_token','fixture'))
  await page.route('**/*',async route=>{
   const r=route.request(),u=new URL(r.url())
   if(u.origin!==base)return route.abort()
   if(!u.pathname.startsWith('/api/'))return route.continue()
   let body={success:true}
   if(u.pathname.endsWith('/me'))body.user={id:'fixture',email:'fixture@example.invalid'}
   if(u.pathname.endsWith('/projects'))body.projects=[]
   if(u.pathname.endsWith('/topics'))body.topics=[]
   if(u.pathname.endsWith('/shopping-ops')){
    if(u.searchParams.get('stats')==='1')return route.fulfill({json:{
     views:141,visitors:97,clicks:46,channels:[{channel:'C01',visitors:97,views:141,clicks:46}],
     items:[{channel:'C01',product:'CP0000001',video:'abcdefg1234',clicks:46}]}})
    if(r.method()==='POST'){
      const input=r.postDataJSON()
      writes.push(input.action)
      if(input.action==='reserve'){
        const planner=require('./load-ts-module.cjs')('lib/shoppingPlanner.ts')
        const now=Date.now()
        ops.reserve(board,input.date,input.ids,()=> 'qa-job',now,planner.strategyFor(board,now))
        Object.assign(board.jobs[0],{state:'review',project:'test',asset:'asset'})
      }else if(input.action==='performancePlan'){
        require('./load-ts-module.cjs')('lib/shoppingPlanner.ts').authorizePlan(board,input)
      }else if(input.action==='cpVideoIds'){
        assert.equal(input.ids,'vid01')
        assert.equal(input.video,'abcdefg1234')
        assert.equal(input.confirmed,true)
        board.cp.videoTags=[{page:board.profiles[0].token,channel:'C01',subId:'vid01',video:input.video,product:'CP0000001',link:'https://coupa.ng/test',since:Date.now()-86400000}]
        board.cp.message='전용 링크 적용'
        board.cp.planning={start:ops.day(Date.now()-30*86400000),end:ops.day(Date.now()-86400000),updated:Date.now(),rows:[{date:ops.day(Date.now()-86400000).replaceAll('-',''),trackingCode:'AF1',subId:'vid01',click:40,order:4,cancel:0,gmv:90000,commission:2700}]}
        board.cp.report={start:ops.day(Date.now()-7*86400000),end:ops.day(),updated:Date.now(),rows:[{date:ops.day().replaceAll('-',''),trackingCode:'AF1',subId:'vid01',click:40,order:4,cancel:1,gmv:90000,commission:2700}]}
      }else if(input.action==='profileScan'){
        assert.equal(input.channel,'C01')
        board.profiles[0].history={videos:[{video:'abcdefg1234',state:'public',title:'싱크대 선반 활용법',method:'상품 미확인'}],scanned:34,lastCheck:Date.now(),finished:Date.now()}
      }else if(input.action==='profileBind'){
        assert.equal(input.confirmed,true)
        assert.equal(input.product,'CP0000001')
        assert.equal(input.video,'abcdefg1234')
        Object.assign(board.profiles[0].history.videos[0],{product:input.product,identity:ops.productIdentity(board.products[0]),published:Date.now(),checked:Date.now(),method:'직접 확인'})
      }else if(input.action==='profileVisibility'){
        require('./load-ts-module.cjs')('lib/shoppingProfiles.ts').changeVisibility(board,input.channel,input.product,input.hidden)
      }else if(input.action==='cpConnect'){
        assert.equal(input.secretKey,'not-a-secret')
        board.cp={connection:'fixture',autoReport:true,autoSearch:false,bindings:[],report:{start:'2026-12-01',end:'2026-12-30',updated:Date.now(),
        rows:[{date:'20261215',subId:'home',trackingCode:'AFTEST',click:100,order:3,cancel:1,gmv:72000,commission:2160},{date:'20261214',subId:'',trackingCode:'AFTEST',click:12,order:0,cancel:1,gmv:-10000,commission:-300}]}}
      }else if(input.action==='cpConfig'){
        board.cp.bindings=input.bindings;board.cp.autoSearch=input.autoSearch
      }else if(input.action==='cpSearch'){
        board.products.unshift({...board.products[0],id:'CP0000001',link:'https://link.coupang.com/a/fixture',source:'coupang',checked:Date.now(),cp:{connection:'fixture',channel:input.channel,subId:'home',rank:2,price:15400,productId:'123'}})
      }else if(input.action==='cpLinks'){
        board.cp.message='제휴 링크 1개 준비 완료'
      }else if(input.action==='cpReport'){
        board.cp.report.updated=Date.now()
      }
    }
    body={board,accounts:[],version:0}
   }
   return route.fulfill({json:body})
  })
  page.setDefaultTimeout(9000)
  await page.goto(base+'/std?tab=shopping_ops',{waitUntil:'domcontentloaded'})
  const panel=page.locator('section[aria-label="쇼핑쇼츠 통합 관리"]')
  await panel.waitFor()
  const action=name=>panel.getByRole('button',{name,exact:true}).click()
  const check=async name=>{
   const dims=await page.locator('main').evaluate(m=>[m.scrollWidth,m.clientWidth])
   await page.screenshot({path:dir+'/'+name+'.png'})
   assert.ok(dims[0]<=dims[1]+1,JSON.stringify(dims))
  }
  await action('추천 전체 선택')
  assert.equal(await panel.locator('input:checked').count(),3)
  await check('ops-desktop')
  await page.setViewportSize({width:390,height:844})
  await check('ops-mobile')
  for(const t of ['상품 발굴','제작 · 검수','예약 · 게시','정산','운영 설정']){await action(t);await check('ops-tab-'+t.slice(0,2))}
  await action('채널 추가')
  assert.equal(await panel.getByText('채널 이름',{exact:true}).count(),4)
  const config=JSON.stringify({channels:Array.from({length:10},(_,i)=>({...board.channels[i%3],id:'C'+i,name:'운영 '+i}))})
  await panel.locator('input[type=file]').setInputFiles({name:'ten.json',mimeType:'application/json',buffer:Buffer.from(config)})
  await panel.getByText('채널 이름',{exact:true}).nth(9).waitFor()
  assert.equal(await panel.getByText('채널 이름',{exact:true}).count(),10)
  await page.locator('[aria-controls="studio-menu"]').click()
  await page.locator('#studio-menu').getByRole('button',{name:'쇼핑쇼츠',exact:true}).click()
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[])
  await action('운영 설정')
  await panel.locator('input[name="accessKey"]').fill('test-key')
  await panel.locator('input[name="secretKey"]').fill('not-a-secret')
  await panel.getByText('본인 계정의 최근', {exact:false}).locator('input').check()
  await action('키 검증 · 파트너스 연결')
  await panel.locator('input[name="sub-C01"]').fill('home')
  await panel.locator('input[name="search"]').check()
  await panel.getByText('입력한 ID가', {exact:false}).locator('input').check()
  await action('쿠팡 설정 저장')
  await action('상품 발굴')
  await panel.getByText('subId · home',{exact:true}).waitFor()
  await action('상품 검색 · 링크 발급')
  await panel.getByLabel('발급된 제휴 링크').waitFor()
  await check('cp-mobile')
  await panel.getByText('상품 주소로 제휴 링크 만들기').click()
  await panel.getByLabel('원본 주소 · 한 줄').fill('https://www.coupang.com/vp/products/123')
  await action('일괄 발급 · 후보 저장')
  await panel.getByText('제휴 링크 1개 준비 완료').waitFor()
  await action('정산')
  await panel.getByText('1,860원',{exact:true}).waitFor()
  await panel.getByLabel('보고서 필터').selectOption('home')
  await panel.getByText('2,160원',{exact:true}).waitFor()
  await check('cp-report-mobile')
  await page.setViewportSize({width:1420,height:900})
  await action('실적 동기화 · 최대 31일')
  await panel.getByText('1,860원',{exact:true}).waitFor()
  await check('cp-report-desktop')
  assert.deepEqual(writes,['cpConnect','cpConfig','cpSearch','cpLinks','cpReport'])
  assert.deepEqual(errors,[])
  await action('프로필 페이지')
  const address=panel.getByLabel('살림 한 칸 상품 페이지 주소')
  assert.equal(await address.inputValue(),base+'/shop/'+'1'.repeat(48))
  assert.equal(await panel.getByText('페이지 열기',{exact:true}).count(),3)
  await panel.getByText('페이지 숨기기',{exact:true}).first().click()
  await panel.getByText('페이지 다시 공개',{exact:true}).waitFor()
  assert.equal(await panel.getByText('페이지 열기',{exact:true}).count(),2)
  await action('페이지 다시 공개')
  await panel.getByText('페이지 열기',{exact:true}).nth(2).waitFor()
  await check('profiles-desktop')
  await page.setViewportSize({width:390,height:844})
  await check('profiles-mobile')
  await action('기존 쇼츠 동기화')
  await panel.getByText('영상 검토 및 직접 연결',{exact:false}).click()
  await panel.getByLabel('기존 영상 선택').selectOption('abcdefg1234')
  await panel.getByLabel('연결할 쿠팡 상품').selectOption('CP0000001')
  await panel.getByText('공개 쇼츠의 상품과',{exact:false}).locator('input').check()
  await panel.getByText('상품 연결 저장').scrollIntoViewIfNeeded()
  await check('history-mobile')
  await action('상품 연결 저장')
  await panel.getByText('공개 상품 1개',{exact:true}).waitFor()
  await page.setViewportSize({width:1420,height:900})
  await check('history-desktop')
  await page.setViewportSize({width:390,height:844})
  await action('성과 분석')
  await panel.getByRole('cell',{name:'97',exact:true}).waitFor()
  await panel.locator('select[name=video]').selectOption('abcdefg1234')
  await panel.getByLabel('전용 ID 목록').fill('vid01')
  await panel.getByText('등록된 새 ID이며',{exact:false}).locator('input').check()
  await action('전용 ID 등록')
  await panel.getByText('전환율 10%',{exact:false}).waitFor()
  await panel.getByText('영상별 전환과 수익').scrollIntoViewIfNeeded()
  await check('stats-video-mobile')
  await panel.getByText('방문과 구매 전환').scrollIntoViewIfNeeded()
  await check('stats-mobile')
  await page.setViewportSize({width:1420,height:1050})
  await panel.getByLabel('분석 채널').selectOption('C01')
  await action('통계 조회')
  await panel.getByRole('cell',{name:'97',exact:true}).waitFor()
  await check('stats-desktop')
  await action('성과 반영 편성 보기')
  await panel.getByText('성과 우선 편성 · 1편').waitFor()
  await action('예산 내 우수 상품 선택')
  assert.equal(await panel.locator('input:checked').count(),1)
  await panel.getByText('성과 우선 편성 · 1편').scrollIntoViewIfNeeded()
  await check('performance-desktop')
  await page.setViewportSize({width:390,height:844})
  await panel.getByText('우수 상품 반복 제작 · 꺼짐').click()
  await panel.locator('input[name=channels]').first().check()
  await panel.locator('input[name=approved]').check()
  await panel.getByText('반복 제작 승인 및 시작').scrollIntoViewIfNeeded()
  await check('performance-mobile')
  await action('반복 제작 승인 및 시작')
  await action('다음 회차부터 중지')
  await panel.getByText('우수 상품 반복 제작 · 꺼짐').waitFor()
  assert.deepEqual(writes.slice(-2),['performancePlan','performancePlan'])
  assert.ok(!writes.includes('publish')&&!writes.includes('reserve'))
  await panel.getByText('1편 설정 확인 · 제작 시작',{exact:false}).click()
  const schedule=panel.getByText('편성 시각 적용 ·',{exact:false})
  await schedule.click()
  assert.equal(await panel.getByLabel('공개 범위').inputValue(),'schedule')
  const at=await panel.getByLabel('예약 시각 · KST').inputValue()
  assert.equal(at,ops.day(Date.now()+86400000)+'T12:10')
  assert.ok(!writes.includes('publish'))
  await check('performance-schedule')
  await action('프로필 페이지')
  await page.setViewportSize({width:390,height:844})
  const view={name:'살림 한 칸',items:['싱크대 틈새 선반','다용도 수납 정리함','컵 세척 브러시'].map((name,i)=>({
    id:'CP00TEST'+i,video:'a123456789'+i,link:'https://link.coupang.com/a/fixture'+i+'?t=1&subId=home',published:Date.now()-i*86400000,name
  }))}
  const url=await address.inputValue()
  await page.route(url,async route=>{
    const res=require('./load-ts-module.cjs')('lib/shopPage.ts').shopResponse(view)
    return route.fulfill({body:await res.text(),headers:Object.fromEntries(res.headers)})
  })
  await page.goto(url)
  const search=page.getByRole('searchbox')
  await search.waitFor()
  await check('shop-mobile')
  await search.fill('cp00test1')
  const card=page.locator('article:visible')
  assert.equal(await card.count(),1)
  assert.equal(await card.locator('a').last().getAttribute('href'),view.items[1].link)
  await search.fill('틈새선반')
  assert.equal(await card.count(),1)
  await search.fill('없음')
  await page.getByText('일치하는 상품이 없습니다.',{exact:false}).waitFor()
  await search.clear()
  await page.setViewportSize({width:1420,height:900})
  await check('shop-desktop')
  assert.deepEqual(errors,[])
  console.log('PASS shopping operations and Coupang, desktop and mobile, fixture calls only')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
