const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),http=require('http'),crypto=require('crypto');
const {chromium}=require('playwright'),esbuild=require('esbuild');
test('Browser submits a scene and verifies the actual MP4 before applying it',async()=>{
 const home=process.env.AIR_BLENDER_SMOKE_HOME;
 assert.ok(home&&path.isAbsolute(home),'Provide AIR_BLENDER_SMOKE_HOME');
 const bytes=fs.readFileSync(process.env.AIR_BLENDER_BROWSER_VIDEO||path.join(home,'queue-output.mp4')),sha=crypto.createHash('sha256').update(bytes).digest('hex');
 const actor=process.env.AIR_BLENDER_BROWSER_ACTOR==='1',review=actor?fs.readFileSync(path.join(home,'queue-review.mp4')):null;
 const review_sha256=review?crypto.createHash('sha256').update(review).digest('hex'):undefined;
 const bundle=await esbuild.build({entryPoints:[path.join(__dirname,'fixtures/blender-scene.tsx')],bundle:true,write:false,format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"test"'},alias:{'@':path.resolve(__dirname,'..')},logLevel:'silent'});
 const cssDirectory=path.resolve(__dirname,'../.next/static/css');
 const css=fs.readdirSync(cssDirectory).filter(f=>f.endsWith('.css')).map(f=>fs.readFileSync(path.join(cssDirectory,f),'utf8')).join('\n');
 const requests=[];let job=null,online=false;
 const server=http.createServer(async(req,res)=>{
  if(req.url==='/bundle.js'){res.setHeader('Content-Type','application/javascript');return res.end(bundle.outputFiles[0].contents)}
  if(review&&req.url==='/review.mp4'){res.setHeader('Content-Type','video/mp4');return res.end(review)}
  if(req.url==='/video.mp4'){res.setHeader('Content-Type','video/mp4');return res.end(bytes)}
  if(req.url.startsWith('/api/')){
   assert.equal(req.headers.authorization,'Bearer fixture-only');res.setHeader('Content-Type','application/json');
   if(req.method==='POST'){let body='';for await(const chunk of req)body+=chunk;const b=JSON.parse(body);requests.push(b);
    if(b.action==='generate'&&b.scene_number===1)job={id:'job',scene_number:1,title:'점화와 이륙',storyboard:{intent:'로켓 발사',fps:24,shots:[{start:1,action:'점화'},{start:21,action:'이륙'}]},status:'needs_review',file_url:'/video.mp4',sha256:sha,asset_id:'job',...(actor?{review_url:'/review.mp4',review_sha256,capture:{channels:48,motion:96,credits:'CC BY 3.0'},physics:{engine:'Cycles OPTIX',checked:4,inspect:[12]},actors:[{role:'주인공',model:'jun_scan',moves:['Talk'],speaking_frames:77}]}:{})};
    if(b.action==='apply'){assert.equal(b.sha256,sha);assert.equal(b.review_sha256,review_sha256);assert.equal(b.actual_playback_reviewed,true);job.status='completed'}
    return res.end(JSON.stringify({job}));
   }
   return res.end(JSON.stringify({editable:true,worker_online:online,director_ready:online,jobs:job?[job]:[]}));
  }
  res.setHeader('Content-Type','text/html');res.end('<html><meta name="viewport" content="width=device-width, initial-scale=1"><meta charset="utf-8"><style>'+css+'</style><div id="root"></div><script src="/bundle.js"></script></html>');
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:900,height:1100}});await page.goto(`http://127.0.0.1:${server.address().port}`);await page.locator('summary').click();
  assert.equal(await page.getByRole('button',{name:'대본으로 1개 장면 제작'}).isDisabled(),true);
  await page.getByLabel('영상 종류').selectOption('product_card');
  await page.getByLabel('제목',{exact:true}).fill('테스트 제품');await page.getByLabel('확인된 특징·설명').fill('입력한 제품 사진 유지\n확정 음성 길이 유지');
  assert.equal(await page.getByRole('button',{name:'장면 영상 제작'}).isDisabled(),true);
  assert.equal(await page.getByLabel('아스트라 6.3으로 특징과 강조색 선택').isDisabled(),true);
  online=true;await page.waitForFunction(()=>document.querySelector('button')?.disabled===false,null,{timeout:30000});
  await page.getByLabel('아스트라 6.3으로 특징과 강조색 선택').check();
  await page.getByText('아스트라 6.3 연출 사용 가능',{exact:false}).waitFor();
  await page.getByLabel('영상 종류').selectOption('script_3d');
  await page.getByLabel('제작 범위').selectOption('2');
  if(actor){
   await page.getByLabel('인물 연기 · 배역 고정과 립싱크').check();
   assert.equal(await page.getByLabel('영화 조명 · 얼굴 디테일 · 한국어 발음 정렬').isChecked(),true);
   assert.ok(await page.getByLabel('머리카락·의상 물리와 피부 광원 효과').isChecked());
   const paired=page.getByLabel('2인 격투 안무');
   assert.ok(await paired.isDisabled());
   await page.getByText('＋ 배역 추가').click();
   await paired.check();assert.ok(await paired.isChecked());
   await paired.uncheck();
   await page.getByText('배역 빼기').last().click();
   const precision=page.getByLabel('정밀 얼굴 연기 · 격투 모션 캡처')
   assert.ok(await precision.isChecked())
   await precision.uncheck()
   await page.getByLabel('인물 모델 1').selectOption('jun_scan')
   assert.ok(await precision.isChecked()&&await precision.isDisabled())
   await page.getByLabel('내레이션도 첫 번째 배역이 말하도록 설정').check();
  }
  await page.getByLabel('추가 연출 요청').fill('두 컷으로 보여 줘');
  await page.getByRole('button',{name:'대본으로 2개 장면 제작'}).click();
  await page.getByText('0.83초 · 이륙').waitFor();
  if(actor){
   await page.getByText('접촉·회피 검사 4회',{exact:false}).waitFor()
   await page.getByText('얼굴 제어 48채널',{exact:false}).waitFor()
   await page.getByText('0.46초',{exact:false}).waitFor()
  }
  const apply=page.getByRole('button',{name:'검수한 영상을 장면에 적용'});await apply.waitFor();assert.equal(await apply.isDisabled(),true);
  const video=page.locator('video');await video.evaluate(v=>v.play());await page.getByLabel('전체 영상을 재생하고 장면 내용과 움직임을 확인했습니다.').check({timeout:15000});
  await apply.click();await page.getByTestId('applied').filter({hasText:'applied=1'}).waitFor();
  assert.deepEqual(requests.map(r=>r.action),['generate','generate','apply']);
  assert.deepEqual(requests.slice(0,2).map(r=>r.scene_number),[1,2]);
  assert.deepEqual(requests[0].settings,{template:'script_3d',director:true,note:'두 컷으로 보여 줘',...(actor?{cast:[{role:'주인공',model:'jun_scan'}],narrate:true,cinema:true,duel:false,physical:true,capture:true}:{})});
  assert.equal(requests[0].settings.director,true);
  fs.writeFileSync(path.join(home,'browser-playback-receipt.json'),JSON.stringify({sha256:sha,review_sha256,actual_playback_ended:true,director:true,fixture_api:true,requests:requests.map(r=>r.action)},null,2));
  await page.screenshot({path:path.join(home,'desktop.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);await page.screenshot({path:path.join(home,'mobile.png'),fullPage:true});
 }finally{await browser.close();await new Promise(r=>server.close(r))}
});
