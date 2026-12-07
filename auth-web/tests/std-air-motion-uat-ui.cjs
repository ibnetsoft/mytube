const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {chromium}=require('@playwright/test'),esbuild=require('esbuild')
const ROOT=path.resolve(__dirname,'..'),OUT=path.resolve(ROOT,'../output/air-motion-uat-001-20261206'),job=state=>({id:'owned-job',state,progress:20,output:null})
let browser,bundle
test.before(async()=>{
 fs.mkdirSync(OUT,{recursive:true})
 const directory=fs.mkdtempSync(path.join(OUT,'component-')),entry=path.join(directory,'entry.tsx')
 fs.writeFileSync(entry,`import React,{useMemo,useEffect,useState} from 'react';import{createRoot}from'react-dom/client';import{StdSceneAeEditor,StdSceneRendererChoice,useStdSceneAe}from${JSON.stringify(path.join(ROOT,'components/StdSceneAeEditor.tsx').replaceAll('\\','/'))};function App(){const [aspect,setAspect]=useState('16:9');window.__setAspect=setAspect;const headers=useMemo(()=>({Authorization:'Bearer synthetic-component-only'}),[]),editor=useStdSceneAe('uat-project',headers,true);useEffect(()=>{window.__native=editor.native},[editor.native]);return <><StdSceneRendererChoice scene={1} editor={editor}/><StdSceneAeEditor scene={1} baseline='' editor={editor} imageUrl='data:image/png;base64,iVBORw0KGgo=' fps={24} sceneSeconds={1} aspect={aspect} effectDirections={[]} cameraSaving={false} saveFace={async()=>{}} saveFaceMotion={async()=>{}}/></>}createRoot(document.getElementById('root')!).render(<App/>);`)
 bundle=path.join(directory,'component.js');await esbuild.build({entryPoints:[entry],bundle:true,platform:'browser',format:'iife',jsx:'automatic',outfile:bundle,nodePaths:[path.join(ROOT,'node_modules')],tsconfig:path.join(ROOT,'tsconfig.json'),define:{'process.env.NODE_ENV':'"test"'}})
 const install=process.env.AIR_MOTION_UAT_INSTALL;assert.ok(install,'Dedicated existing test Worker installation is required');const runtime=JSON.parse(fs.readFileSync(path.join(install,'runtime/motion-runtime.json')))
 browser=await chromium.launch({executablePath:path.join(install,runtime.tools.chromium.path),headless:true})
})
test.after(async()=>{if(browser)await browser.close()})
async function fixture({status=async()=>({job:null}),action=async()=>({job:null}),options={enabled:true}}={}){
 const context=await browser.newContext(),page=await context.newPage(),errors=[];let polls=0
 page.on('pageerror',e=>errors.push(e.message))
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());let result
  if(url.protocol==='data:')return route.continue()
  if(url.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:'<meta charset="utf-8"><div id="root"></div><script src="/component.js"></script>'})
  if(url.pathname==='/component.js')return route.fulfill({contentType:'text/javascript; charset=utf-8',body:fs.readFileSync(bundle)})
  if(url.pathname.endsWith('/scene-ae'))result={scenes:{},drafts:{},sound_work:{}}
  else if(url.pathname.endsWith('/air-motion'))result=request.method()==='POST'?await action(JSON.parse(request.postData())):url.searchParams.get('action')==='status'?await status(++polls):options
  else throw Error('Unexpected component test request '+url.pathname)
  await route.fulfill({status:result.httpStatus||200,contentType:'application/json',body:JSON.stringify(result)})
 })
 await page.goto('http://localhost/');if(options.enabled===true)await page.getByRole('radio',{name:'AIR Motion Engine',exact:true}).check()
 return {page,errors,close:()=>context.close(),polls:()=>polls}
}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function until(fn){for(let i=0;i<100;i++){if(fn())return;await delay(25)}throw Error('Expected intercepted request did not arrive')}
test('UAT: a late status response cannot erase a successful preparation check',async()=>{
 let release;const f=await fixture({status:async n=>{if(n===1)await new Promise(resolve=>release=resolve);return {job:null}},action:async()=>({state:'prepared'})})
 try{await until(()=>release);await f.page.getByRole('button',{name:'준비 자산 확인',exact:true}).click();await f.page.getByText('준비 완료',{exact:true}).waitFor();release();await delay(2400);assert.equal(await f.page.getByText('준비 완료',{exact:true}).count(),1);assert.deepEqual(f.errors,[])}finally{release?.();await f.close()}
})
test('UAT: missing prepared assets stay visible across background status polls',async()=>{
 const f=await fixture({action:async()=>({httpStatus:409,state:'preparation_required',error:'기존 원화의 준비 patch가 필요합니다.',missing:[{asset:'mouth-half',prepare:'기존 반열림 PNG를 연결해 주세요.'}]})})
 try{await f.page.getByRole('button',{name:'준비 자산 확인',exact:true}).click();await f.page.getByText('준비 필요',{exact:true}).waitFor();await delay(2400);assert.equal(await f.page.getByText('준비 필요',{exact:true}).count(),1);assert.equal(await f.page.getByText('mouth-half: 기존 반열림 PNG를 연결해 주세요.',{exact:true}).count(),1);assert.deepEqual(f.errors,[])}finally{await f.close()}
})
test('UAT: a pre-cancel status response cannot revive the canceled UI state',async()=>{
 let release;const f=await fixture({status:async n=>{if(n===2)await new Promise(resolve=>release=resolve);return {job:job('rendering')}},action:async body=>{assert.equal(body.action,'cancel');return {job:job('canceled')}}})
 try{await until(()=>release);await f.page.getByRole('button',{name:'Motion 작업 취소',exact:true}).click();await f.page.getByText('취소',{exact:true}).waitFor();release();await delay(150);assert.equal(await f.page.getByText('취소',{exact:true}).count(),1);assert.deepEqual(f.errors,[])}finally{release?.();await f.close()}
})
test('UAT: Worker PREPARING prevents duplicate production and renderer switching while cancellation remains available',async()=>{
 let actions=0;const f=await fixture({status:async()=>({job:job('preparing')}),action:async()=>{actions++;return {job:null}}})
 try{await f.page.getByRole('button',{name:'Motion 작업 취소',exact:true}).waitFor();assert.equal(await f.page.getByRole('button',{name:'Motion 영상 제작',exact:true}).isDisabled(),true);assert.equal(await f.page.getByRole('button',{name:'준비 자산 확인',exact:true}).isDisabled(),true);for(const name of ['기존 After Effects','AIR Motion Engine'])assert.equal(await f.page.getByRole('radio',{name,exact:true}).isDisabled(),true);assert.equal(await f.page.getByRole('button',{name:'Motion 작업 취소',exact:true}).isEnabled(),true);await f.page.evaluate(()=>window.__native.action(1,'render'));assert.equal(actions,0)}finally{await f.close()}
})

test('UAT: an explicit render after preparation resumes real job-status polling',async()=>{
 let worker=null;const f=await fixture({status:async()=>({job:worker}),action:async body=>{if(body.action==='prepare')return {state:'prepared'};assert.equal(body.action,'render');worker=job('queued');return {job:worker}}})
 try{await f.page.getByRole('button',{name:'준비 자산 확인',exact:true}).click();await f.page.getByText('준비 완료',{exact:true}).waitFor();await f.page.getByRole('button',{name:'Motion 영상 제작',exact:true}).click();await f.page.getByText('작업 대기',{exact:true}).waitFor();worker=job('rendering');await f.page.getByText('렌더링',{exact:true}).waitFor({timeout:10000});worker=job('complete');await f.page.getByText('완료',{exact:true}).waitFor({timeout:10000});assert.deepEqual(f.errors,[])}finally{await f.close()}
})


test('UAT: a server-denied account never receives the Native renderer selector',async()=>{
 const f=await fixture({options:{httpStatus:403,error:'pilot_not_authorized'}})
 try{await f.page.waitForFunction(()=>window.__native&&window.__native.enabled===false);await delay(150);assert.equal(await f.page.getByRole('group',{name:'씬 1 제작 방식',exact:true}).count(),0);assert.equal(await f.page.getByRole('radio',{name:'AIR Motion Engine',exact:true}).count(),0);assert.deepEqual(f.errors,[])}finally{await f.close()}
})


test('UAT: Native result preview follows the selected portrait format and preserves landscape',async()=>{
 const f=await fixture({status:async()=>({job:{...job('complete'),output:'verified-fixture-output'}})})
 try{
  await f.page.getByRole('button',{name:'Motion 결과 재생',exact:true}).click()
  const result=f.page.locator('video[aria-label="씬 Motion 결과 영상"]');await result.waitFor()
  assert.equal(await result.evaluate(v=>v.classList.contains('aspect-video')),true)
  await f.page.evaluate(()=>window.__setAspect('9:16'));await f.page.waitForFunction(()=>document.querySelector('video')?.classList.contains('aspect-[9/16]'))
  assert.equal(await result.evaluate(v=>v.classList.contains('aspect-video')),false)
  assert.match(await result.getAttribute('src'),/^blob:/)
  await f.page.evaluate(()=>window.__setAspect('16:9'));await f.page.waitForFunction(()=>document.querySelector('video')?.classList.contains('aspect-video'))
  assert.deepEqual(f.errors,[])
 }finally{await f.close()}
})
