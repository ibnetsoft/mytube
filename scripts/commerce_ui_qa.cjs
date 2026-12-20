// Read-only browser check of the actual built user web; no generation or edits.
const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module'),assert=require('node:assert/strict')
const rt=require('./std_web_runtime.cjs'),req=createRequire(path.join(rt.web,'package.json')),{chromium}=req('@playwright/test')
const base=process.argv[2]||'http://127.0.0.1:3178'
;(async()=>{
 const result=await rt.load('supabaseAdmin').supabaseAdmin.from('std_projects').select('employee_email').eq('topic_queue_id',3456).limit(1).maybeSingle()
 assert(!result.error&&result.data?.employee_email,'Known QA owner unavailable')
 const token=rt.load('desktopSession').signDesktopSessionToken(result.data.employee_email)
 const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1050}})
 const blocked=[]
 try{
  await context.addInitScript(value=>localStorage.setItem('std_session_token',value),token)
  await context.route(base+'/api/**',async route=>{if(!['GET','HEAD'].includes(route.request().method())){blocked.push(new URL(route.request().url()).pathname);return route.fulfill({status:403,contentType:'application/json',body:'{"error":"Read-only UI QA"}'})}return route.continue()})
  const page=await context.newPage();await page.goto(base+'/std?tab=topic_submissions',{waitUntil:'domcontentloaded'})
  const connectionRead=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/commerce/v1/connections'&&r.request().method()==='GET')
  await page.getByLabel('토픽 영상 모드').selectOption('shopping_shorts',{timeout:45000})
  assert.equal((await connectionRead).status(),200,'Owned connection list was not read back')
  const pane=page.locator('details').filter({has:page.locator('summary').filter({hasText:'멀티마켓 상품 연동'})})
  await pane.locator('summary').click();await page.getByLabel('판매점 ID').waitFor({state:'visible'})
  const directory=path.join(rt.root,'output/commerce-qa');fs.mkdirSync(directory,{recursive:true})
  await pane.screenshot({path:path.join(directory,'connections-desktop.png')})
  await page.setViewportSize({width:390,height:844})
  await pane.scrollIntoViewIfNeeded()
  const bounds=await pane.evaluate(element=>({width:element.clientWidth,scroll:element.scrollWidth,buttons:[...element.querySelectorAll('button')].map(b=>({text:b.textContent,width:b.getBoundingClientRect().width}))}))
  assert(bounds.scroll<=bounds.width+1,'New connection pane overflows horizontally')
  assert(await page.getByRole('button',{name:'연동 키 만들기',exact:true}).isVisible())
  await pane.screenshot({path:path.join(directory,'connections-mobile.png')})
  fs.writeFileSync(path.join(directory,'ui-readback.json'),JSON.stringify({passed:true,desktop:true,mobile:true,pane_bounds:bounds,blocked_mutations:blocked,models_called:false},null,2))
  console.log(JSON.stringify({passed:true,desktop:true,mobile:true,blocked_mutations:blocked.length,models_called:false}))
 }finally{await context.close();await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1})
