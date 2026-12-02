// Isolated fixtures only. Every API/media request is intercepted; no production queue or Gemini call.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),esbuild=require('esbuild'),postcss=require('postcss'),tailwind=require('@tailwindcss/postcss')
const {chromium,expect}=require('@playwright/test'),web=path.resolve(__dirname,'..'),origin='http://127.0.0.1:43724'
const fixture=`import React,{useState}from'react';import{createRoot}from'react-dom/client';import Control from './components/StdSceneVideoBatchControl';import Tasks from './components/StdSceneVideoTasks';import{StdSceneVideoStatus}from'./components/StdSceneVideoBatchProgress';
const headers={Authorization:'Bearer fixture-only'};
function App(){const[selected,setSelected]=useState([]),[refreshed,setRefreshed]=useState(0),[locale,setLocale]=useState('ko');window.locale=setLocale;
return <><input aria-label="unsaved subtitle" defaultValue="keep original speech"/>{[2,25,28].map(n=><label key={n}><input type="checkbox" aria-label={'씬 '+n+' 선택'} checked={selected.includes(n)} onChange={e=>setSelected(e.target.checked?[...selected,n]:selected.filter(s=>s!==n))}/>{n}<StdSceneVideoStatus projectId="fixture" scene={n} locale={locale}/></label>)}
<div style={{whiteSpace:"nowrap"}}><Control projectId="fixture" selected={selected.map(n=>({scene_number:n,scene_seconds:n===25?4.61:5}))} headers={headers} locale={locale}/></div><p>refreshed:{refreshed}</p><Tasks projectId="fixture" headers={headers} locale={locale} onRefresh={async n=>{await fetch('/api/std/projects/fixture/scene-refresh?scene='+n,{headers});setRefreshed(n)}}/></>}
createRoot(document.getElementById('root')).render(<App/>);`
async function main(){
 const bundle=await esbuild.build({absWorkingDir:web,stdin:{contents:fixture,loader:'tsx',resolveDir:web},jsx:'automatic',bundle:true,write:false,logLevel:'silent'})
 const css=await postcss([tailwind({base:web})]).process('@import "tailwindcss";',{from:path.join(web,'batch-video-fixture.css')})
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],posts=[],patches=[],refreshes=[];let batches=[],jobs=[],previews=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>{
   const r=route.request(),u=new URL(r.url());if(u.origin!==origin)throw Error('Unexpected external request '+r.url())
   if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<html><head><meta name="viewport" content="width=device-width,initial-scale=1"/><link rel="stylesheet" href="/style.css"/></head><body style="background:#111827;color:white"><div id="root"></div><script src="/app.js"></script></body></html>'})
   if(u.pathname==='/app.js')return route.fulfill({contentType:'application/javascript',body:bundle.outputFiles[0].text})
   if(u.pathname==='/style.css')return route.fulfill({contentType:'text/css',body:css.css})
   if(u.pathname.startsWith('/api/'))assert.equal(r.headers().authorization,'Bearer fixture-only')
   if(u.pathname.endsWith('/scene-video-batch')){
    if(r.method()==='GET'){
     const ns=u.searchParams.get('scenes').split(',').map(Number);previews.push(ns)
     return route.fulfill({json:{scenes:ns.map(n=>({scene_number:n,title:'Source '+n,image_url:n===28?'':'/api/image?scene='+n,error:n===28?'Fixture source requires review':''}))}})
    }
    const body=r.postDataJSON();posts.push(body)
    const results=body.scenes.map(s=>{const id='fixture-'+s.scene_number+'-'+posts.length;jobs.push({id,scene_number:s.scene_number,state:'queued',phase:'writing_prompt',created_at:new Date().toISOString()});return{scene_number:s.scene_number,job_id:id}})
    const batch={id:body.batch_id,created_at:new Date().toISOString(),phase:'submitted',total:body.scenes.length,input:body,results};batches.unshift(batch)
    return route.fulfill({status:202,json:{batch}})
   }
   if(u.pathname.endsWith('/scene-video')){
    if(r.method()==='PATCH'){const body=r.postDataJSON();patches.push(body);jobs.find(j=>j.id===body.job_id).state='cancelled';return route.fulfill({json:{success:true}})}
    return route.fulfill({json:{jobs,batches}})
   }
   if(u.pathname==='/api/image')return route.fulfill({contentType:'image/svg+xml',body:`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="${u.searchParams.get('scene')==='25'?'#315':'#153'}"/><text x="30" y="100" fill="white" font-size="50">Scene ${u.searchParams.get('scene')}</text></svg>`})
   if(u.pathname.endsWith('/scene-refresh')){refreshes.push(Number(u.searchParams.get('scene')));return route.fulfill({json:{success:true}})}
   throw Error('Unexpected mutation or request '+r.method()+' '+u.pathname)
  })
  await page.goto(origin)
  await expect(page.getByRole('button',{name:'선택한 0개 씬 영상 생성'})).toBeDisabled()
  await page.getByRole('textbox',{name:'unsaved subtitle'}).fill('preserve unsaved speech')
  for(const n of [2,25,28])await page.getByRole('checkbox',{name:'씬 '+n+' 선택',exact:true}).check()
  await page.getByRole('button',{name:'선택한 3개 씬 영상 생성',exact:true}).click()
  const dialog=page.getByRole('dialog');await expect(dialog.getByRole('img')).toHaveCount(2);assert(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'Dialog must not inherit toolbar overflow')
  await expect(dialog.getByText('요청 제외',{exact:true})).toBeVisible()
  await expect(dialog.getByRole('button',{name:'0개 씬 영상 생성 요청',exact:true})).toBeDisabled()
  await dialog.getByRole('textbox',{name:'공통 영상 요청',exact:true}).fill('Fixed camera; preserve artwork.')
  await dialog.getByRole('textbox',{name:'씬 25 개별 요청',exact:true}).fill('Subtle breathing only.')
  const out=path.resolve(web,'../_dev/artifacts/scene-video-batch');fs.mkdirSync(out,{recursive:true});await page.screenshot({path:path.join(out,'desktop.png')})
  await dialog.getByRole('button',{name:'2개 씬 영상 생성 요청',exact:true}).dblclick()
  await expect(dialog).toHaveCount(0);assert.equal(posts.length,1);assert.deepEqual(posts[0].scenes.map(s=>s.scene_number),[2,25]);assert.equal(posts[0].scenes[1].scene_seconds,4.61);assert.equal(posts[0].scenes[1].instructions,'Subtle breathing only.');assert.equal(posts[0].scenes[1].image_url,'/api/image?scene=25')
  await expect(page.getByText('전체 2 · 완료 0 · 진행 0 · 대기 2 · 확인 0 · 취소 0',{exact:true})).toBeVisible({timeout:15000})
  await page.getByText('여러 씬 영상 작업',{exact:true}).click()
  await page.getByRole('button',{name:'씬 2 영상 작업 취소',exact:true}).click();assert.equal(patches.length,1)
  jobs.find(j=>j.scene_number===25).state='failed';jobs.find(j=>j.scene_number===25).error='fixture output needs attention'
  await expect(page.getByText('전체 2 · 완료 0 · 진행 0 · 대기 0 · 확인 1 · 취소 1',{exact:true})).toBeVisible({timeout:15000})
  await page.getByRole('button',{name:'실패한 씬 다시 요청',exact:true}).click()
  await expect(dialog.getByRole('textbox',{name:'씬 25 개별 요청',exact:true})).toHaveValue('Subtle breathing only.')
  await expect(dialog.getByRole('textbox',{name:'공통 영상 요청',exact:true})).toHaveValue('Fixed camera; preserve artwork.')
  assert.deepEqual(previews.at(-1),[25]);await expect(dialog.getByRole('textbox',{name:'씬 2 개별 요청',exact:true})).toHaveCount(0)
  await dialog.getByRole('button',{name:'1개 씬 영상 생성 요청',exact:true}).click();await expect(dialog).toHaveCount(0);assert.equal(posts.length,2);assert(posts[1].scenes[0].retry_of)
  const retried=jobs.at(-1);retried.state='ready';retried.clip_id='fixture-clip';retried.result={prompt:'Fixture reviewed prompt'}
  await expect(page.getByText('전체 1 · 완료 1 · 진행 0 · 대기 0 · 확인 0 · 취소 0',{exact:true})).toBeVisible({timeout:15000})
  await page.getByText('영상 작업 처리 완료',{exact:true}).first().click()
  await page.getByRole('button',{name:'씬 25 새로고침',exact:true}).click();assert.deepEqual(refreshes,[25])
  await expect(page.getByRole('textbox',{name:'unsaved subtitle'})).toHaveValue('preserve unsaved speech')
  await page.reload();await expect(page.getByText('전체 1 · 완료 1 · 진행 0 · 대기 0 · 확인 0 · 취소 0',{exact:true})).toBeVisible({timeout:15000})
  await page.evaluate(()=>locale('th'));await page.getByRole('checkbox',{name:'씬 25 선택',exact:true}).check()
  await page.getByRole('button',{name:'สร้างวิดีโอสำหรับ 1 ฉากที่เลือก',exact:true}).click();await expect(dialog.getByRole('img')).toHaveCount(1)
  await page.setViewportSize({width:390,height:844});const box=await dialog.boundingBox();assert(box.width<=390&&box.x>=0);assert.doesNotMatch(await dialog.innerText(),/[가-힣]/)
  await page.screenshot({path:path.join(out,'mobile.png')});assert.deepEqual(errors,[])
  console.log('PASS: selected sources, shared/per-scene direction, one submission, popup close, partial failure, individual cancel, failed-only retry, completion/refresh, persistence, unsaved speech, Thai/mobile. All API/media were isolated fixtures; no video generated.')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
