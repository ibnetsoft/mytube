// Local React/Edge integration; no production project or paid media is created.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),{createRequire}=require('node:module')
const root=path.resolve(__dirname,'..'),web=path.join(root,'auth-web'),req=createRequire(path.join(web,'package.json'))
;(async()=>{
 const out=path.join(root,'output/political-tests/browser');fs.mkdirSync(out,{recursive:true})
 await req('esbuild').build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import Panel from './components/TopicSubmissionPanel';createRoot(document.getElementById('root')).render(<Panel headers={{'X-Fixture':'test'}}/>);`,resolveDir:web,loader:'tsx'},outfile:path.join(out,'app.js'),bundle:true,jsx:'automatic',platform:'browser',alias:{'@':web},plugins:[{name:'fixture',setup(b){b.onResolve({filter:/^next\/(image|link)$/},a=>({path:a.path,namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:a.path.endsWith('image')?`import React from 'react';export default ({fill,sizes,...p})=><img {...p}/>`:`import React from 'react';export default p=><a {...p}/>`,loader:'jsx',resolveDir:web}));b.onLoad({filter:/ShoppingShortsStudio\.tsx$/},()=>({contents:`import React from 'react';export default ()=> <div aria-label="기존 쇼핑쇼츠">상품 제작</div>`,loader:'tsx',resolveDir:web}))}}]})
 const settings=req('./tests/load-ts-module.cjs')(path.join(web,'lib/politicalShorts.ts')).politicalShortsSettings,requests=[],jobs=[]
 const server=http.createServer(async(r,s)=>{try{
  if(r.url==='/app.js'){s.setHeader('content-type','application/javascript');s.end(fs.readFileSync(path.join(out,'app.js')));return}
  if(r.url==='/style.css'){s.setHeader('content-type','text/css');const dir=path.join(web,'.next/static/css');s.end(fs.readdirSync(dir).filter(f=>f.endsWith('.css')).map(f=>fs.readFileSync(path.join(dir,f),'utf8')).join('\n'));return}
  if(r.url==='/technical.mp4'){s.setHeader('content-type','video/mp4');s.end(fs.readFileSync(path.join(root,'output/political-tests/render/graphics/final.mp4')));return}
  if(r.url.startsWith('/api/std/projects/')&&r.url.includes('/assets/file')){s.setHeader('content-type','application/json');s.end(JSON.stringify({url:'/technical.mp4'}));return}
  if(r.url.startsWith('/api/')){
   s.setHeader('content-type','application/json')
   if(r.method==='POST'){
    assert.equal(r.url,'/api/std/political-shorts');let raw='';for await(const p of r)raw+=p;const b=JSON.parse(raw);requests.push(b)
    if(b.action==='start'){assert.equal(b.confirmed,true);const selected=settings(b.settings);jobs.unshift({id:b.id,state:'completed',stage:'done',revision:5,detail:'기술 시험 완성본',settings:selected,quality_notes:['실제 뉴스 제작이 아닌 기술 시험'],output:{project_id:'fixture',asset_id:'fixture',duration:3,public_video_scenes:0,graphic_scenes:2,sources:[{id:'fixture',url:'https://www.korea.kr/news/policyNewsView.do?newsId=148978422',title:'공식 자료 연결',published_at:'2026-12-21'}]}})}
    s.end(JSON.stringify({id:b.id}));return
   }
   s.end(JSON.stringify({items:r.url==='/api/std/political-shorts'?jobs:[],channel_styles:[],categories:[]}));return
  }
  s.setHeader('content-type','text/html');s.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><style>body{background:#0b1020;color:white;padding:20px;font-family:sans-serif}img{display:none}</style><div id="root"></div><script src="/app.js"></script>')
 }catch(e){s.statusCode=400;s.end(JSON.stringify({error:e.message}))}})
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const browser=await req('@playwright/test').chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'})
 try{
  const page=await browser.newPage({viewport:{width:1100,height:1200}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port)
  await page.getByLabel('토픽 영상 모드').selectOption('political_shorts');await page.getByLabel('정치 뉴스 주제').fill('정치 뉴스 자동 제작 기술 검사');await page.getByLabel('정치 뉴스 공식 자료').fill('https://www.korea.kr/news/policyNewsView.do?newsId=148978422')
  const start=page.getByRole('button',{name:'이 설정으로 정치 뉴스 쇼츠 제작 시작',exact:true}),confirm=page.getByLabel('정치 뉴스 설정 확인')
  assert.equal(await start.isEnabled(),false);await confirm.check();assert.equal(await start.isEnabled(),true)
  await page.getByLabel('정치 뉴스 길이').selectOption('45');assert.equal(await start.isEnabled(),false);assert.equal(await confirm.isChecked(),false)
  await page.getByLabel('정치 뉴스 화면 제작').selectOption('graphics');await confirm.check();await start.click()
  await page.getByText('기술 시험 완성본',{exact:true}).waitFor();assert.equal(requests.length,1);assert.equal(requests[0].settings.visual_mode,'graphics');assert.equal(requests[0].settings.target_seconds,45)
  await page.waitForFunction(()=>{const v=document.querySelector('video');return v?.videoWidth===1080&&v.videoHeight===1920})
  await page.getByText('출처·제작 검토 기록',{exact:true}).click();await page.getByRole('link',{name:'공식 자료 연결'}).waitFor()
  await page.screenshot({path:path.join(out,'desktop.png'),fullPage:true});await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(out,'mobile.png'),fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false)
  await page.getByLabel('토픽 영상 모드').selectOption('shopping_shorts');await page.getByLabel('기존 쇼핑쇼츠').waitFor();assert.equal(await page.getByLabel('정치 뉴스 주제').count(),0)
  await page.getByLabel('토픽 영상 모드').selectOption('foreign_shorts');await page.getByLabel('해외 채널 또는 영상 URL').waitFor();assert.deepEqual(errors,[])
  const result={explicit_settings_confirmation:true,changed_settings_invalidates_confirmation:true,actual_mp4_playback:true,source_report:true,mobile_no_overflow:true,separate_existing_modes:true,page_errors:errors,production_writes:0};fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result))
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
