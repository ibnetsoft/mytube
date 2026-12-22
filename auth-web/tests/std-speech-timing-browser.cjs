const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {build}=require('esbuild'),{chromium}=require('@playwright/test');
test('web notes show only uncertainty, clear on source switch and issue no mutations',async()=>{
 const compiled=await build({jsx:'automatic',stdin:{resolveDir:path.resolve(__dirname,'..'),loader:'tsx',contents:`
 import React,{useState} from 'react';import{createRoot}from'react-dom/client';import Notes from './components/SpeechTimingNotes';
 function App(){const[n,set]=useState(0);window.change=set;return <Notes projectId={n===2?'owner-b':'owner-a'} audioId={'voice-'+n} sourceVersion={String(n)} headers={{Authorization:'Bearer fixture-only'}}/>}
 createRoot(document.getElementById('root')).render(<App/>);`},bundle:true,write:false,format:'iife',define:{'process.env.NODE_ENV':'"production"'}});
 let stage=0;const requests=[];
 const server=http.createServer((req,res)=>{
  requests.push({method:req.method,url:req.url,auth:req.headers.authorization});
  res.setHeader('Content-Type',req.url==='/bundle.js'?'application/javascript':'application/json');
  if(req.url==='/'){res.setHeader('Content-Type','text/html');return res.end('<div id="root"></div><script src="/bundle.js"></script>')}
  if(req.url==='/bundle.js')return res.end(compiled.outputFiles[0].contents);
  if(!req.url.endsWith('/speech-timing')){res.statusCode=404;return res.end('{}')}
  assert.equal(req.headers.authorization,'Bearer fixture-only');
  const notes=stage===1?[]:[{row:stage===2?2:0,scene_number:1,start:1.25,end:2.5,message:stage===2?'새 음성의 정렬 확인':'말끝 추정과 발화 검출이 다릅니다'}];
  const body=JSON.stringify({state:'completed',audio_id:stage===3?'stale-other-voice':'voice-'+stage,quality_notes:notes});
  stage===1?setTimeout(()=>res.end(body),500):res.end(body);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port);
  const aside=page.getByLabel('대사 타이밍 품질 메모');await aside.waitFor();
  assert.match(await aside.innerText(),/원본 음성과 확정 타이밍은 유지/);
  stage=1;await page.evaluate(()=>window.change(1));await aside.waitFor({state:'hidden'});
  await page.waitForTimeout(650);assert.equal(await aside.count(),0);
  stage=2;await page.evaluate(()=>window.change(2));await page.getByText('새 음성의 정렬 확인').waitFor();
  assert.equal(await page.getByText('말끝 추정과 발화 검출이 다릅니다').count(),0);
  stage=3;await page.evaluate(()=>window.change(3));await aside.waitFor({state:'hidden'});
  await page.waitForTimeout(150);assert.equal(await aside.count(),0);
  assert.ok(requests.every(r=>r.method==='GET'));
  if(process.env.AIR_SPEECH_TIMING_EVIDENCE){fs.mkdirSync(process.env.AIR_SPEECH_TIMING_EVIDENCE,{recursive:true});await page.screenshot({path:path.join(process.env.AIR_SPEECH_TIMING_EVIDENCE,'notes-browser.png')});}
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
});
