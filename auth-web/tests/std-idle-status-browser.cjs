// Real component timers/network lifecycle; media and API data are fixtures.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),esbuild=require('esbuild');
const {chromium,expect}=require('@playwright/test'),web=path.resolve(__dirname,'..'),origin='http://127.0.0.1:43724';
const fixture=`import React,{useState}from'react';import{createRoot}from'react-dom/client';import Tasks from'./components/StdSceneVideoTasks';import Notifications from'./components/SocialPublishNotifications';
function App(){const[token,setToken]=useState('first');window.session=setToken;const h={Authorization:'Bearer '+token};return <><input aria-label="unsaved work" defaultValue="original"/><Tasks projectId="project-a" headers={h} locale="ko" onRefresh={async()=>true}/><Notifications headers={h}/></>}createRoot(document.getElementById('root')).render(<App/>);`;
(async()=>{
 const bundle=await esbuild.build({absWorkingDir:web,stdin:{contents:fixture,loader:'tsx',resolveDir:web},jsx:'automatic',bundle:true,write:false,logLevel:'silent'});
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage(),calls={video:0,notices:0},errors=[];let job=null,status=200;
  await page.clock.install();await page.clock.pauseAt(new Date());
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{window.testHidden=false;Object.defineProperty(document,'hidden',{get:()=>window.testHidden,configurable:true})});
  await page.route('**/*',route=>{
   const u=new URL(route.request().url());
   if(u.origin!==origin)return route.abort();
   if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<div id="root"></div><script src="/app.js"></script>'});
   if(u.pathname==='/app.js')return route.fulfill({contentType:'application/javascript',body:bundle.outputFiles[0].text});
   if(u.pathname.endsWith('/scene-video')){calls.video++;return route.fulfill({status,json:{jobs:job?[job]:[],batches:[]}})}
   if(u.pathname.endsWith('/notifications')){calls.notices++;return route.fulfill({status,json:{items:[]}})}
   return route.abort();
  });
  await page.goto(origin);await expect.poll(()=>calls.video).toBe(1);await expect.poll(()=>calls.notices).toBe(1);
  await page.getByRole('textbox',{name:'unsaved work'}).fill('keep this unsaved draft');
  const advance=async ms=>{await page.clock.runFor(ms);await new Promise(r=>setTimeout(r,100))};
  await advance(59000);assert.deepEqual(calls,{video:1,notices:1});
  await advance(1001);await expect.poll(()=>calls.video).toBe(2);await expect.poll(()=>calls.notices).toBe(2);
  job={id:'job',scene_number:1,state:'queued',created_at:new Date().toISOString()};
  await page.evaluate(job=>window.dispatchEvent(new CustomEvent('air:scene-video-requested',{detail:{projectId:'project-a',job}})),job);
  await expect.poll(()=>calls.video).toBe(3);await advance(3100);await expect.poll(()=>calls.video).toBe(4);
  await page.evaluate(()=>{window.testHidden=true;document.dispatchEvent(new Event('visibilitychange'))});
  const hidden={...calls};await advance(65000);assert.deepEqual(calls,hidden);
  job={...job,state:'ready'};
  await page.evaluate(()=>{window.testHidden=false;document.dispatchEvent(new Event('visibilitychange'))});
  await expect.poll(()=>calls.video).toBe(hidden.video+1);await expect.poll(()=>calls.notices).toBe(hidden.notices+1);
  await expect(page.getByText('씬 1 영상 생성 완료',{exact:true})).toBeVisible();
  const terminal={...calls};await advance(10000);assert.deepEqual(calls,terminal);
  await expect(page.getByRole('textbox',{name:'unsaved work'})).toHaveValue('keep this unsaved draft');
  status=401;await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(()=>calls.video).toBe(terminal.video+1);await expect.poll(()=>calls.notices).toBe(terminal.notices+1);
  const denied={...calls};await advance(180000);await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));assert.deepEqual(calls,denied);
  status=200;await page.evaluate(()=>window.session('new-session'));
  await expect.poll(()=>calls.video).toBe(denied.video+1);await expect.poll(()=>calls.notices).toBe(denied.notices+1);
  assert.deepEqual(errors,[]);await expect(page.getByRole('textbox',{name:'unsaved work'})).toHaveValue('keep this unsaved draft');
  if(process.env.AIR_TEST_OUTPUT_DIR){fs.mkdirSync(process.env.AIR_TEST_OUTPUT_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.AIR_TEST_OUTPUT_DIR,'idle-status-fixture.png')})}
  console.log(JSON.stringify({passed:true,checks:['60s idle reads','3s active video','mutation wake','hidden pause and resume catch-up','401 circuit breaker and new session','unsaved draft preserved'],calls}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
