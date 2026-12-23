// Browser fixtures verify the real components; they do not generate production media.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const esbuild=require('esbuild'),postcss=require('postcss'),tailwind=require('@tailwindcss/postcss')
const {chromium,expect}=require('@playwright/test')
const web=path.resolve(__dirname,'..'),origin='http://127.0.0.1:43723'
const fixture=`import React,{useState} from 'react';import{createRoot}from'react-dom/client';
import Dialog from './components/StdSceneVideoGenerationDialog';import Tasks from './components/StdSceneVideoTasks';import Refresh from './components/StdSceneRefreshButton';
const headers={Authorization:'Bearer fixture-only'};
function App(){const[open,setOpen]=useState(false),[refreshed,setRefreshed]=useState(0),[locale,setLocale]=useState('ko');window.locale=setLocale;
async function refresh(n){await fetch('/api/std/projects/project-a/scene-refresh?scene='+n);setRefreshed(n)}
return <><button onClick={()=>setOpen(true)}>씬 2 영상 생성</button><div><button>패널 구성</button><Refresh scene={2} busy={false} onRefresh={()=>refresh(2)} locale={locale}/></div><p>scene-refreshed:{refreshed}</p><input aria-label="unsaved subtitle" defaultValue="keep speech"/>
<Tasks projectId="project-a" headers={headers} locale={locale} onRefresh={refresh}/>
{open&&<Dialog projectId="project-a" scene={2} imageUrl={'blob:'+location.origin+'/cached-playback'} prompt="" sceneSeconds={4.99} aspect="16:9" headers={headers} locale={locale} onClose={()=>setOpen(false)}/>}</>}
createRoot(document.getElementById('root')).render(<App/>);`
async function main(){
 const bundle=await esbuild.build({absWorkingDir:web,stdin:{contents:fixture,loader:'tsx',resolveDir:web},jsx:'automatic',bundle:true,write:false,logLevel:'silent'})
 const css=await postcss([tailwind({base:web})]).process('@import "tailwindcss";',{from:path.join(web,'workflow-fixture.css')})
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),mutations=[],refreshes=[],errors=[]
 let job=null,submitted,posts=0
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',route=>{
  const r=route.request(),u=new URL(r.url());if(u.origin!==origin)return route.abort()
  if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<html><head><meta name="viewport" content="width=device-width,initial-scale=1"/><link rel="stylesheet" href="/style.css"/></head><body style="background:#111827;color:white"><div id="root"></div><script src="/app.js"></script></body></html>'})
  if(u.pathname==='/app.js')return route.fulfill({contentType:'application/javascript',body:bundle.outputFiles[0].text})
  if(u.pathname==='/style.css')return route.fulfill({contentType:'text/css',body:css.css})
  if(u.pathname.endsWith('/video-source'))return route.fulfill({json:{image_url:'/api/std/projects/project-a/assets/file?assetId=source'}})
  if(u.pathname.endsWith('/assets/file')){assert.equal(r.headers().authorization,'Bearer fixture-only');return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#715"/></svg>'})}
  if(u.pathname.endsWith('/scene-video')){
   if(r.method()==='POST'){posts++;mutations.push(u.pathname);submitted=r.postDataJSON();job={id:'fixture-job',scene_number:2,state:'queued',created_at:new Date().toISOString()};return route.fulfill({status:202,json:{job}})}
   return route.fulfill({json:{jobs:job?[job]:[]}})
  }
  if(u.pathname.endsWith('/scene-refresh')){refreshes.push(u.searchParams.get('scene'));return route.fulfill({json:{success:true}})}
  mutations.push(u.pathname);return route.abort()
 })
 await page.goto(origin)
 await page.getByRole('textbox',{name:'unsaved subtitle'}).fill('unsaved edits survive')
 await page.getByRole('button',{name:'씬 2 영상 생성',exact:true}).click()
 const dialog=page.getByRole('dialog'),run=dialog.getByRole('button',{name:'영상 생성 실행',exact:true})
 await expect(run).toBeDisabled()
 await expect(dialog.getByText('로컬 Codex 대본 워커',{exact:true})).toHaveCount(0)
 await expect(dialog.getByRole('button',{name:'프롬프트 작성 요청',exact:true})).toHaveCount(0)
 await dialog.getByRole('textbox',{name:'원하는 동작 · 추가 요청'}).fill('팔짱을 끼고 눈을 깜빡인다.')
 await expect(dialog.getByRole('img')).toBeVisible()
 await expect(run).toBeEnabled()
 await run.dblclick()
 await expect(dialog).toHaveCount(0)
 assert.equal(posts,1);assert.equal(submitted.instructions,'팔짱을 끼고 눈을 깜빡인다.');assert.equal(submitted.scene_seconds,4.99)
 assert.equal(submitted.image_url,'/api/std/projects/project-a/assets/file?assetId=source')
 await expect(page.getByText('씬 2 영상 작업 접수',{exact:true})).toBeVisible()
 job={...job,state:'failed',error:'fixture runtime interruption'}
 await expect(page.getByText('씬 2 영상 작업 확인 필요',{exact:true})).toBeVisible({timeout:15000})
 job={...job,state:'ready',error:'',clip_id:'real-fixture-clip',result:{prompt:'fixture generated prompt'}}
 await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
 await expect(page.getByText('씬 2 영상 생성 완료',{exact:true})).toBeVisible({timeout:15000})
 await page.getByRole('button',{name:'이 씬 새로고침',exact:true}).click()
 await expect(page.getByText('scene-refreshed:2',{exact:true})).toBeVisible()
 await expect(page.getByRole('textbox',{name:'unsaved subtitle'})).toHaveValue('unsaved edits survive')
 await page.getByRole('button',{name:'씬 2 새로고침',exact:true}).click()
 assert.deepEqual(refreshes,['2','2']);assert.deepEqual(mutations,['/api/std/projects/project-a/scene-video']);assert.deepEqual(errors,[])
 await page.evaluate(()=>locale('th'))
 await page.getByRole('button',{name:'씬 2 영상 생성',exact:true}).click()
 await expect(dialog.getByRole('img')).toBeVisible()
 assert.doesNotMatch(await dialog.innerText(),/[가-힣]/)
 await page.setViewportSize({width:390,height:844})
 const box=await dialog.boundingBox();assert(box.width<=390&&box.x>=0)
 const out=process.env.AIR_TEST_OUTPUT_DIR||path.resolve(web,'../_dev/artifacts/scene-video-workflow');fs.mkdirSync(out,{recursive:true});await page.screenshot({path:path.join(out,'mobile.png')})
 console.log('PASS: one request closes modal; completion arrives outside it; scene refresh preserves edits; duplicate clicks, auth, Thai and mobile checked. Media were fixtures.')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
