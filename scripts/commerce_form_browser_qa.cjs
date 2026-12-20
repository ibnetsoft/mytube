// Actual browser/UI with isolated commerce HTTP fixtures; no real writes/models.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createRequire}=require('node:module')
const rt=require('./std_web_runtime.cjs'),req=createRequire(path.join(rt.web,'package.json')),{chromium}=req('@playwright/test')
const base=process.argv[2]||'http://127.0.0.1:3178',cid='11111111-1111-4111-a111-111111111111',pid='22222222-2222-4222-a222-222222222222',rid='33333333-3333-4333-a333-333333333333'
;(async()=>{
 const p=await rt.load('supabaseAdmin').supabaseAdmin.from('std_projects').select('employee_email').eq('topic_queue_id',3456).limit(1).maybeSingle();assert(!p.error&&p.data)
 const token=rt.load('desktopSession').signDesktopSessionToken(p.data.employee_email),browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1050}})
 const calls=[];let revision=0,lastProduct
 try{
  await context.addInitScript(value=>localStorage.setItem('std_session_token',value),token)
  await context.route('https://images.example.com/fixture.png',r=>r.fulfill({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2ZUAAAAASUVORK5CYII=','base64')}))
  await context.route(base+'/api/**',async route=>{
   const request=route.request(),url=new URL(request.url()),pathname=url.pathname,post=request.method()==='POST'
   if(!pathname.startsWith('/api/commerce/'))return post?route.fulfill({status:403,contentType:'application/json',body:'{"error":"QA read only"}'}):route.continue()
   const body=post?request.postDataJSON():null;calls.push({pathname,post,body});let data={}
   if(pathname.endsWith('/connections'))data={items:[{id:cid,label:'독립 폼 검증',external_store_id:'FORM-QA',expires_at:'2099-01-01',revoked_at:null}]}
   else if(pathname.endsWith('/source-photo'))data={id:'url-'+'a'.repeat(64),sha256:'a'.repeat(64),mime_type:'image/png',url:'https://images.example.com/fixture.png'}
   else if(pathname.endsWith('/products')&&post){lastProduct=body.product;data={id:pid,revision:++revision}}
   else if(pathname.endsWith('/products'))data={items:lastProduct?[{id:pid,name:lastProduct.name,external_id:lastProduct.external_id,revision}]:[]}
   else if(pathname.endsWith('/video-plan'))data={product_id:pid,product_revision:revision,settings_hash:'a'.repeat(64),summary:{product_name:lastProduct.name,sku:lastProduct.variants[0].sku,source_photos:lastProduct.assets,duration:30,format:'상품 특징 소개',style:'깔끔한 스튜디오',language:'한국어',country:'한국',era:'현대',aspect:'9:16 · 1080×1920',structure:'도입 → 특징 → 정리',camera:'고정',layers:'분리 없음',sound:'배경음악·유료 음성 검수 없음',publication:'비공개'}}
   else if(pathname.endsWith('/video-requests')&&post){await new Promise(resolve=>setTimeout(resolve,300));data={id:rid,state:'queued',revision:1,run_revision:null,detail:'격리된 UI 접수 fixture',result:null}}
   else if(pathname.endsWith('/video-requests'))data={items:[]}
   else if(pathname.endsWith('/'+rid))data={id:rid,state:'queued',revision:1,detail:'격리된 UI 접수 fixture',result:null}
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)})
  })
  const page=await context.newPage();await page.goto(base+'/std?tab=topic_submissions',{waitUntil:'domcontentloaded'});await page.getByLabel('토픽 영상 모드').selectOption('shopping_shorts',{timeout:45000})
  const pane=page.locator('details').filter({has:page.locator('summary').filter({hasText:'멀티마켓 상품 연동'})});await pane.locator('summary').click();await pane.getByRole('button',{name:'독립 폼 검증 · FORM-QA',exact:true}).click()
  const form=page.getByRole('region',{name:'상품 등록 및 쇼핑쇼츠 제작',exact:true})
  for(const [name,value] of [['상품 관리번호','fixture-product'],['등록 상품명','검증 티셔츠'],['등록 상품 분류','의류 상의'],['등록 상품 설명','검정 반소매와 크루넥 디자인'],['SKU 1','FIXTURE-BLACK'],['색상 1','BLACK'],['사이즈 1','M']])await form.getByLabel(name,{exact:true}).fill(value)
  await form.getByLabel('원본 상품 사진 URL',{exact:true}).fill('https://images.example.com/fixture.png');await form.getByRole('button',{name:'사진 확인·추가',exact:true}).click();await form.getByRole('status').filter({hasText:'원본 사진을 확인했습니다'}).waitFor()
  await form.getByRole('button',{name:'상품만 저장',exact:true}).click();await form.getByRole('status').filter({hasText:'상품을 저장했습니다'}).waitFor()
  const starts=()=>calls.filter(c=>c.post&&c.pathname.endsWith('/video-requests'))
  assert.equal(starts().length,0)
  await form.getByRole('button',{name:'제작 설정 확인',exact:true}).click();await form.getByRole('region',{name:'등록 상품 최종 제작 설정',exact:true}).waitFor()
  await form.getByLabel('등록 상품명',{exact:true}).fill('수정한 검증 티셔츠');assert.equal(await form.getByRole('region',{name:'등록 상품 최종 제작 설정',exact:true}).count(),0)
  await form.getByRole('button',{name:'제작 설정 확인',exact:true}).click();await form.getByRole('region',{name:'등록 상품 최종 제작 설정',exact:true}).waitFor()
  await form.getByRole('button',{name:'상품 등록 및 홍보영상 제작 시작',exact:true}).dblclick();await form.getByRole('region',{name:'등록 상품 제작 상태',exact:true}).waitFor()
  assert.equal(starts().length,1);assert.equal(starts()[0].body.confirmed,true);assert.equal(starts()[0].body.settings.paid_voice_review,false);assert.equal(starts()[0].body.expected_revision,2)
  assert.deepEqual(lastProduct.assets[0].variant_ids,['option-1'])
  await page.setViewportSize({width:390,height:844});await form.scrollIntoViewIfNeeded();const bounds=await form.evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth}));assert(bounds.scroll<=bounds.width+1)
  const out=path.join(rt.root,'output/commerce-real-product-20261220');fs.mkdirSync(out,{recursive:true});await form.screenshot({path:path.join(out,'form-mobile-fixture.png')})
  await pane.getByRole('button',{name:'새 상품 등록',exact:true}).click();await page.getByLabel('상품 관리번호',{exact:true}).waitFor();assert.equal(await page.getByLabel('상품 관리번호',{exact:true}).inputValue(),'')
  const result={passed:true,save_does_not_start:true,stale_preview_invalidated:true,double_click_starts:starts().length,explicit_confirmation:true,photo_variant_bound:true,new_product_resets_form:true,mobile:bounds,real_models_called:false}
  fs.writeFileSync(path.join(out,'form-browser-fixture.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result))
 }finally{await context.close();await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1})
