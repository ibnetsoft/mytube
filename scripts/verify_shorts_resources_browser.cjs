// Isolated browser verification: exercise the actual form without production writes.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),{createRequire}=require('node:module')
const root=path.resolve(__dirname,'..'),web=path.join(root,'auth-web'),req=createRequire(path.join(web,'package.json'))
const out=path.join(root,'.codex-temp/shorts-resources-browser');fs.mkdirSync(out,{recursive:true})
;(async()=>{
 const {build}=req('esbuild')
 await build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';import Panel from './components/TopicSubmissionPanel';createRoot(document.getElementById('root')).render(<Panel headers={{}}/>);`,resolveDir:web,loader:'tsx'},outfile:path.join(out,'app.js'),bundle:true,jsx:'automatic',platform:'browser',alias:{'@':web},plugins:[{name:'fixture-next',setup(b){b.onResolve({filter:/^next\/(image|link)$/},a=>({path:a.path,namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:a.path.endsWith('image')?`import React from 'react';export default ({fill,sizes,...props})=><img {...props}/>`:`import React from 'react';export default props=><a {...props}/>`,loader:'jsx',resolveDir:web}))}}]})
 const catalog=require('../auth-web/lib/shortsResourceCatalog.json'),load=req('./tests/load-ts-module.cjs'),validate=load(path.join(web,'lib/topicSubmission.ts')).validateTopicSubmission,requests=[]
 const server=http.createServer(async(r,s)=>{
  if(r.url==='/app.js'){s.setHeader('content-type','application/javascript');s.end(fs.readFileSync(path.join(out,'app.js')));return}
  if(r.url.startsWith('/api/')){s.setHeader('content-type','application/json');if(r.method==='POST'){let body='';for await(const bytes of r)body+=bytes;requests.push(validate(JSON.parse(body)));s.end(JSON.stringify({id:'local-fixture'}));return}s.end(JSON.stringify({items:[],categories:[{id:1,name:'지식'}]}));return}
  if(r.url.startsWith('/img/')){s.writeHead(204);s.end();return}
  s.setHeader('content-type','text/html');s.end('<!doctype html><meta charset="utf-8"><style>body{background:#10141b;color:white;font-family:sans-serif}select,input,textarea{display:block;margin:8px;max-width:700px}label{display:block;margin:12px}img{display:none}</style><div id="root"></div><script src="/app.js"></script>')
 });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 const browser=await req('@playwright/test').chromium.launch({headless:true,executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'})
 try{
  const page=await browser.newPage({viewport:{width:1100,height:1200}}),errors=[];page.on('pageerror',e=>errors.push(e.message))
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  await page.getByLabel('토픽 영상 모드').selectOption('shorts')
  const category=page.getByLabel('쇼츠 생성 카테고리');if(await category.locator('option').count()!==13)throw Error('Expected default + 12 categories')
  for(const item of catalog.categories){await category.selectOption(item.id);await page.locator('[name=title]').fill(item.label);await page.locator('[name=story]').fill('한 가지 질문과 원리를 설명한다.');await page.locator('[name=category]').selectOption('지식');await page.getByRole('button',{name:'토픽 등록 · 승인 요청',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[role=status]')?.textContent.includes('등록했습니다'));await page.getByLabel('토픽 영상 모드').selectOption('shorts')}
  await category.selectOption('minutephysics_explainer');await page.screenshot({path:path.join(out,'categories.png'),fullPage:true})
  if(requests.length!==12||requests.some((row,i)=>row.shorts_resource?.category_id!==catalog.categories[i].id))throw Error('Source-bound submission mismatch')
  await page.getByLabel('토픽 영상 모드').selectOption('longform');if(await category.count())throw Error('Resource control leaked into longform')
  if(errors.length)throw Error(errors.join('\n'))
  fs.writeFileSync(path.join(out,'result.json'),JSON.stringify({categories:12,validated_submissions:requests.length,page_errors:errors,production_writes:0},null,2));console.log('Browser verified 12 source-bound Shorts submissions; no production writes or runtime errors.')
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
