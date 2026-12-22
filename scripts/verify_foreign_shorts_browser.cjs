// Real React/Edge fixture. No production DB writes or paid narration.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),{createRequire}=require('node:module'),{randomUUID}=require('node:crypto'),{execFileSync}=require('node:child_process')
const root=path.resolve(__dirname,'..'),web=path.join(root,'auth-web'),req=createRequire(path.join(web,'package.json'))
;(async()=>{
 const out=path.join(root,'.codex-temp/foreign-browser');fs.mkdirSync(out,{recursive:true})
 const clip=path.join(out,'technical-square.mp4');execFileSync(req('ffmpeg-static'),['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','testsrc2=size=1080x1080:rate=24','-f','lavfi','-i','anullsrc=r=44100:cl=mono','-t','1','-c:v','libx264','-preset','ultrafast','-c:a','aac',clip])
 await req('esbuild').build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import Panel from './components/TopicSubmissionPanel';createRoot(document.getElementById('root')).render(<Panel headers={{}}/>);`,resolveDir:web,loader:'tsx'},outfile:path.join(out,'app.js'),bundle:true,jsx:'automatic',platform:'browser',alias:{'@':web},plugins:[{name:'fixture',setup(b){b.onResolve({filter:/^next\/(image|link)$/},a=>({path:a.path,namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:a.path.endsWith('image')?`import React from 'react';export default ({fill,sizes,...p})=><img {...p}/>`:`import React from 'react';export default p=><a {...p}/>`,loader:'jsx',resolveDir:web}));b.onLoad({filter:/ShoppingShortsStudio\.tsx$/},()=>({contents:`import React from 'react';export default function Shopping(){return <div aria-label="쇼핑쇼츠 기존 화면">상품 제작</div>}`,loader:'tsx',resolveDir:web}))}}]})
 const lib=req('./tests/load-ts-module.cjs')(path.join(web,'lib/foreignShorts.ts')),requests=[],jobs=[],profiles=[]
 const artifact={sha256:'a'.repeat(64),duration:1,width:1080,height:1080}
 const server=http.createServer(async(r,s)=>{try{
  if(r.url==='/app.js'){s.setHeader('content-type','application/javascript');s.end(fs.readFileSync(path.join(out,'app.js')));return}
  if(r.url==='/style.css'){s.setHeader('content-type','text/css');const d=path.join(web,'.next/static/css');s.end(fs.existsSync(d)?fs.readdirSync(d).filter(n=>n.endsWith('.css')).map(n=>fs.readFileSync(path.join(d,n),'utf8')).join('\n'):'');return}
  if(r.url==='/fixture-video.mp4'){s.setHeader('content-type','video/mp4');s.end(fs.readFileSync(clip));return}
  if(r.url.startsWith('/api/std/foreign-shorts/preview?')){s.setHeader('content-type','application/json');s.end(JSON.stringify({url:'/fixture-video.mp4'}));return}
  if(r.url.startsWith('/api/')){
   s.setHeader('content-type','application/json')
   if(r.method==='POST'){
    if(r.url!=='/api/std/foreign-shorts')throw Error('Unexpected shopping/legacy mutation')
    let raw='';for await(const p of r)raw+=p;const b=JSON.parse(raw);requests.push(b)
    if(b.action==='analyze'){
     const settings=lib.foreignShortsSettings({...b.settings,...lib.templateStyle('explain'),contract:'foreign_shorts/v2',source_snapshot_id:null,publish:'save_only'})
     const channel='UCabcdefghijklmnopqrstuv',recommendation={template_id:'animal_moment',confidence:.6,reasons:['기술 fixture의 실제 추천 필드'],quality_notes:['fixture'],suggested_style:lib.templateStyle('animal_moment'),alternatives:[{template_id:'asmr_process',reason:'과정 중심 대안'}],channel_id:channel,channel_title:'검사용 채널'}
     jobs.unshift({id:b.id,state:'completed',phase:'analysis',stage:'done',revision:2,detail:'technical fixture analysis',settings,recommendation,artifacts:[artifact],outputs:[]});s.end(JSON.stringify({id:b.id}));return
    }
    if(b.action==='save_style'){
     const analysis=jobs.find(j=>j.id===b.id),prior=profiles.find(p=>p.channel_id===analysis.recommendation.channel_id&&p.language===b.language)
     if((prior?.revision||0)!==b.expected_revision)throw Error('stale style')
     const p={channel_id:analysis.recommendation.channel_id,channel_title:'검사용 채널',language:b.language,style:lib.foreignStyle(b.style),revision:(prior?.revision||0)+1}
     if(prior)profiles.splice(profiles.indexOf(prior),1);profiles.push(p);s.end(JSON.stringify({saved:true}));return
    }
    if(b.action==='preview'){
     if(b.confirmed!==true)throw Error('Missing explicit preview start')
     const settings=lib.foreignShortsSettings(b.settings);if(!jobs.some(j=>j.id===settings.source_snapshot_id))throw Error('Source snapshot missing')
     jobs.unshift({id:b.id,state:'preview_ready',phase:'preview',stage:'preview',revision:3,detail:'technical fixture preview',settings,outputs:[],artifacts:[artifact]});s.end(JSON.stringify({id:b.id}));return
    }
    if(b.action==='produce'){
     const j=jobs.find(j=>j.id===b.id);if(!j||b.confirmed!==true||j.revision!==b.expected_revision||JSON.stringify(lib.foreignShortsSettings(j.settings))!==JSON.stringify(lib.foreignShortsSettings(b.settings)))throw Error('Preview/settings mismatch')
     j.phase='final';j.state='queued';s.end(JSON.stringify({id:j.id}));return
    }
    throw Error('Unexpected action')
   }
   s.end(JSON.stringify({items:r.url==='/api/std/foreign-shorts'?jobs:[],channel_styles:profiles,categories:[]}));return
  }
  s.setHeader('content-type','text/html');s.end('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><style>body{background:#0b1020;color:white;padding:24px;font-family:sans-serif}img{display:none}</style><div id="root"></div><script src="/app.js"></script>')
 }catch(e){s.statusCode=400;s.end(JSON.stringify({error:e.message}))}})
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const browser=await req('@playwright/test').chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'})
 try{
  const page=await browser.newPage({viewport:{width:1100,height:1200}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port)
  await page.getByLabel('토픽 영상 모드').selectOption('foreign_shorts');await page.getByLabel('해외 채널 또는 영상 URL').fill('https://youtube.com/@fixture');await page.getByLabel('재편집 출력 언어').selectOption('ja');await page.getByLabel('채널 처리 개수').selectOption('3')
  await page.getByRole('button',{name:'1. 영상 분석·템플릿 추천',exact:true}).click();await page.getByLabel('영상 템플릿 추천').waitFor()
  await page.waitForFunction(()=>document.querySelector('[aria-label="재편집 내레이션"]').value==='off');if(await page.getByLabel('재편집 원음').inputValue()!=='keep')throw Error('Recommendation did not preserve source sound')
  await page.getByRole('button',{name:'요리·공정·ASMR',exact:false}).first().click();await page.getByLabel('재편집 화면 비율').selectOption('square');await page.getByRole('button',{name:'현재 스타일을 채널에 저장',exact:true}).click();await page.getByText('저장 스타일 v1',{exact:false}).waitFor()
  await page.getByRole('button',{name:'3. 이 설정으로 첫 영상 미리보기 제작',exact:true}).click();const preview=page.getByLabel('선택 스타일 실제 미리보기');await preview.waitFor()
  await page.waitForFunction(()=>{const v=document.querySelector('[aria-label="선택 스타일 실제 미리보기"] video');return v?.videoWidth===1080&&v.videoHeight===1080})
  await page.getByLabel('재편집 화면 비율').selectOption('portrait');if(await page.getByRole('button',{name:'4. 미리보기 확인 · 이 설정으로 최종 제작 시작',exact:true}).count())throw Error('Changed settings retained old approval')
  await page.getByLabel('재편집 화면 비율').selectOption('square');await page.getByRole('button',{name:'4. 미리보기 확인 · 이 설정으로 최종 제작 시작',exact:true}).click()
  await page.getByRole('button',{name:'1. 영상 분석·템플릿 추천',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[aria-label="재편집 화면 비율"]').value==='square')
  if(await page.getByLabel('재편집 자막').inputValue()!=='none')throw Error('Stored channel style was replaced by recommendation')
  await page.getByLabel('재편집 출력 언어').selectOption('ko');await page.getByRole('button',{name:'1. 영상 분석·템플릿 추천',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[aria-label="재편집 화면 비율"]').value==='square_panel')
  await page.screenshot({path:path.join(out,'foreign-shorts.png'),fullPage:true});await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(out,'foreign-shorts-mobile.png'),fullPage:true});if(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+2))throw Error('Mobile horizontal overflow')
  await page.getByLabel('토픽 영상 모드').selectOption('shopping_shorts');await page.getByLabel('쇼핑쇼츠 기존 화면').waitFor();if(await page.getByLabel('해외 채널 또는 영상 URL').count())throw Error('Foreign form leaked into shopping')
  if(errors.length)throw Error(errors.join('\n'));const result={actions:requests.map(r=>r.action),templates:7,recommendation:true,channel_style_reload:true,language_isolation:true,actual_square_preview:true,stale_preview_hidden:true,separate_from_shopping:true,page_errors:errors,production_writes:0};fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result))
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
