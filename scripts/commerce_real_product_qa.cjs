/* User-confirmed real product QA, through the actual product registration UI.
 * Requires this task's private source files and an explicit --start-approved.
 * Credentials, signed URLs and complete browser storage never enter the report.
 */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{createRequire}=require('node:module')
const rt=require('./std_web_runtime.cjs'),req=createRequire(path.join(rt.web,'package.json')),{chromium}=req('@playwright/test')
const base=process.argv[2]||'http://127.0.0.1:3178',dir=path.join(rt.root,'.runtime/commerce-e2e'),checkpoint=path.join(dir,'execution.json')
if(!process.argv.includes('--start-approved'))throw Error('Requires the explicit confirmed production scope')
const resume=process.argv.includes('--resume-registered')
if(!resume&&fs.existsSync(checkpoint)&&JSON.parse(fs.readFileSync(checkpoint,'utf8')).request_id)throw Error('Existing real request: resume it instead of starting again')
;(async()=>{
 const source=JSON.parse(fs.readFileSync(path.join(dir,'source-product.json'),'utf8')),photos=JSON.parse(fs.readFileSync(path.join(dir,'original-photos.json'),'utf8'))
 assert(source.product.evidence.some(f=>f.field==='sku'&&f.value==='489927'),'Official product changed; review source before production')
 assert.equal(source.product.selected_options.color_code,'09');assert.equal(source.product.selected_options.size_name,'M')
 for(const p of photos)assert.equal(crypto.createHash('sha256').update(fs.readFileSync(p.file)).digest('hex'),p.sha256)
 const db=rt.load('supabaseAdmin').supabaseAdmin,owner=await db.from('std_projects').select('employee_email').eq('topic_queue_id',3456).limit(1).maybeSingle()
 assert(!owner.error&&owner.data?.employee_email,'Known owned QA account unavailable')
 const token=rt.load('desktopSession').signDesktopSessionToken(owner.data.employee_email.toLowerCase())
 const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:1440,height:1100}}),report={scope:'user_confirmed_489927_BLACK_M_30s_private',product_number:'489927',color:'09 BLACK',size:'M',source_photos:photos.map(p=>({sha256:p.sha256,source_url:p.url})),events:[],paid_voice_review:false}
 if(resume){const previous=JSON.parse(fs.readFileSync(checkpoint,'utf8'));Object.assign(report,previous);const prior=await db.from('std_ai_chat_production_runs').select('state').eq('id',previous.run_id).single();assert.equal(prior.data?.state,'cancelled','Previous run must finish cancellation before a new plan');report.recovery_history.push({run_id:previous.run_id,request_id:previous.request_id,state:'cancelled',reason:'Explicit five-source plan recovery'});delete report.request_id;delete report.run_id;delete report.failure}
 const persist=()=>fs.writeFileSync(checkpoint,JSON.stringify(report,null,2))
 try{
  await context.addInitScript(value=>localStorage.setItem('std_session_token',value),token)
  // The page must not edit an existing production project as a side effect.
  await context.route(base+'/api/**',route=>!['GET','HEAD'].includes(route.request().method())&&!new URL(route.request().url()).pathname.startsWith('/api/commerce/')?route.fulfill({status:403,contentType:'application/json',body:'{"error":"QA: preserve existing projects"}'}):route.continue())
  const page=await context.newPage();page.on('response',r=>{const u=new URL(r.url());if(u.origin===base&&u.pathname.startsWith('/api/commerce/'))report.events.push({path:u.pathname,method:r.request().method(),status:r.status()})})
  await page.goto(base+'/std?tab=topic_submissions',{waitUntil:'domcontentloaded'})
  const connectionsRead=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/commerce/v1/connections'&&r.request().method()==='GET')
  await page.getByLabel('토픽 영상 모드').selectOption('shopping_shorts',{timeout:45000})
  const connectionResponse=await connectionsRead;assert.equal(connectionResponse.status(),200)
  const connectionList=await connectionResponse.json(),pane=page.locator('details').filter({has:page.locator('summary').filter({hasText:'멀티마켓 상품 연동'})})
  await pane.locator('summary').click()
  const existing=connectionList.items.find(c=>c.external_store_id==='AIR-CATALOG-QA-20261220'&&!c.revoked_at)
  if(existing){report.connection_id=existing.id;await pane.getByRole('button',{name:'상품관리 실상품 QA · AIR-CATALOG-QA-20261220',exact:true}).click()}
  else{
   await page.getByLabel('판매점 ID',{exact:true}).fill('AIR-CATALOG-QA-20261220');await page.getByLabel('연결 이름',{exact:true}).fill('상품관리 실상품 QA')
   const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/commerce/v1/connections'&&r.request().method()==='POST')
   await page.getByRole('button',{name:'연동 키 만들기',exact:true}).click();const r=await response;assert.equal(r.status(),200);report.connection_id=(await r.json()).connection.id
   await page.getByRole('button',{name:'키 표시 닫기',exact:true}).click()
  }
  persist()
  const form=page.getByRole('region',{name:'상품 등록 및 쇼핑쇼츠 제작',exact:true})
  if(resume){await pane.locator('div.rounded-lg').filter({has:page.locator('p').filter({hasText:'QA-UNIQLO-489927-09-M-20261220'})}).getByRole('button',{name:'상품 수정·제작 설정',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[aria-label="상품 관리번호"]')?.value==='QA-UNIQLO-489927-09-M-20261220')}
  else{
  await form.getByLabel('상품 관리번호',{exact:true}).fill('QA-UNIQLO-489927-09-M-20261220')
  await form.getByLabel('등록 상품명',{exact:true}).fill('검은 티셔츠, 목선부터 소매까지 · AIRism 코튼 오버사이즈 크루넥T')
  await form.getByLabel('등록 브랜드',{exact:true}).fill('UNIQLO')
  await form.getByLabel('등록 상품 분류',{exact:true}).fill('의류 상의 · 남녀공용')
  await form.getByLabel('등록 상품 설명',{exact:true}).fill('공식 판매자료의 AIRism 코튼 오버사이즈 크루넥T(5부), 제품번호 489927의 09 BLACK·M 옵션을 소개합니다. 좁은 크루넥, 드롭 숄더, 여유 있는 실루엣과 5부 소매의 디자인을 보여줍니다. AI 착장 예시이며 실측·실제 착용 결과나 효능을 주장하지 않습니다.')
  await form.getByLabel('상품 정보 출처 URL',{exact:true}).fill(source.source.final_url)
  await form.getByLabel('확인된 상품 규격',{exact:true}).fill('공식 제품번호: 489927\n선택 색상: 09 BLACK\n선택 사이즈: M\n디자인: 좁은 크루넥, 드롭 숄더, 오버사이즈, 5부 소매\n포켓: 없음\n소재: 면 53%, 재생 폴리에스터 30%, 폴리에스터 17%')
  await form.getByLabel('SKU 1',{exact:true}).fill('UNIQLO-489927-09-M');await form.getByLabel('색상 1',{exact:true}).fill('09 BLACK');await form.getByLabel('사이즈 1',{exact:true}).fill('M')
  for(const photo of photos){const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/commerce/source-photo'&&r.request().method()==='POST');await form.getByLabel('원본 상품 사진 파일',{exact:true}).setInputFiles(photo.file);const r=await response,p=await r.json();assert.equal(r.status(),200,p.error||'source photo upload');assert.equal(p.sha256,photo.sha256);report.uploaded_photo_id=p.id;await form.getByRole('status').filter({hasText:'원본 사진을 확인했습니다'}).waitFor()}
  }
  const productResponse=resume?null:page.waitForResponse(r=>new URL(r.url()).pathname==='/api/commerce/v1/products'&&r.request().method()==='POST'),previewResponse=page.waitForResponse(r=>/\/products\/[^/]+\/video-plan$/.test(new URL(r.url()).pathname)&&r.request().method()==='POST')
  await form.getByRole('button',{name:'제작 설정 확인',exact:true}).click()
  if(productResponse){const p=await productResponse;assert.equal(p.status(),200);const product=await p.json();report.product_id=product.id;report.product_revision=product.revision;persist()}
  const v=await previewResponse;assert.equal(v.status(),200);const preview=await v.json();report.effective_settings=preview.summary;report.settings_hash=preview.settings_hash
  assert.equal(preview.settings.image_count,5);assert.equal(preview.settings.video_scene_count,1)
  assert.equal(preview.settings.target_seconds,30);assert.equal(preview.settings.paid_voice_review,false);assert.equal(preview.settings.product_source.product_id,report.product_id);assert.equal(preview.settings.product_source.variant_id,'option-1')
  assert.equal(preview.summary.source_photos[0].sha256,photos[0].sha256)
  const out=path.join(rt.root,'output/commerce-real-product-20261220');fs.mkdirSync(out,{recursive:true})
  await form.getByRole('region',{name:'등록 상품 최종 제작 설정',exact:true}).screenshot({path:path.join(out,'confirmed-settings.png')});persist()
  const startResponse=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/commerce/v1/video-requests'&&r.request().method()==='POST')
  await form.getByRole('button',{name:'상품 등록 및 홍보영상 제작 시작',exact:true}).click()
  const started=await startResponse;assert.equal(started.status(),200);const job=await started.json();report.request_id=job.id;report.run_id=job.run_id||null;report.state=job.state;report.registered_through_actual_ui=true;persist()
  await form.getByRole('region',{name:'등록 상품 제작 상태',exact:true}).screenshot({path:path.join(out,'production-accepted.png')})
  console.log(JSON.stringify({registered:true,product_id:report.product_id,request_id:report.request_id,state:report.state,model:preview.summary.model,paid_voice_review:false}))
 }catch(e){report.failure=e.message;persist();throw e}finally{await context.close();await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1})
