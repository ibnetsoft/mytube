// Run against a local production build with no external calls.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
const ops=require('./load-ts-module.cjs')('lib/shoppingOps.ts')
const base='http://127.0.0.1:34731',dir=process.env.AIR_QA
const board=ops.blank()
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
    if(r.method()==='POST')writes.push(r.postDataJSON())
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
  console.log('PASS shopping operations navigation, six tabs, desktop and mobile, no writes')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
