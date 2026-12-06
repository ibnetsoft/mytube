const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),sharp=require('sharp')
const {chromium,expect}=require('@playwright/test'),load=require('./load-ts-module.cjs')
const origin=process.env.STD_TEST_ORIGIN||'http://127.0.0.1:3037'
assert(['127.0.0.1','localhost'].includes(new URL(origin).hostname)||(process.env.STD_OUTPUT_DEPLOYED_FIXTURE==='1'&&origin==='https://studio.airing.work'))
const id='aaae30c0-f932-4054-8f26-d783be50f890',endpoint='/api/std/projects/'+id
const project={id,title:'쇼츠 커버 검증',employee_email:'fixture@example.invalid',status:'in_progress',submitted_at:null,updated_at:'before',project_payload:{script:'approved words',thumbnail_image_prompt:'A readable face and acting hand in the source composition, --ar 16:9, no text.',thumbnail_url:'/fixture/old.jpg',thumbnail_design:{contract:'editable-background-v1'},render_settings:{output_format:{version:1,mode:'shorts',aspect_ratio:'9:16'}}},progress_payload:{thumbnail_completed:true}}
const scenes=[{id:'scene1',scene_number:1,scene_title:'One event',image_url:'/fixture/source.png',metadata:{}}],assets=[],files=new Map(),uploads=[],submissions=[]
let sequence=0
const db={from(table){let update;const q={select(){return q},eq(){return q},is(){return q},in(){return q},update(v){update=v;return q},async maybeSingle(){if(update)Object.assign(project,update);return {data:structuredClone(project)}},then(resolve,reject){return Promise.resolve({data:assets}).then(resolve,reject)}};return q}}
const deps={'next/server':{NextResponse:Response},crypto:require('crypto'),sharp,'@/lib/stdWeb':{requireStdUser:async()=>({ok:true,requester:{email:project.employee_email}})},'@/lib/supabaseAdmin':{supabaseAdmin:db},'@/lib/stdShortsProduction':load('lib/stdShortsProduction.ts'),'@/lib/stdOutputFormat':load('lib/stdOutputFormat.ts'),'@/lib/gcsStorage':{downloadGcsObject:async({objectPath})=>files.get(objectPath)}}
const api={};new Function('exports','require',ts.transpileModule(fs.readFileSync('app/api/std/projects/[projectId]/shorts-production/route.ts','utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText)(api,key=>deps[key])
async function main(){
 const source=await sharp({create:{width:1920,height:1080,channels:3,background:'#447788'}}).png().toBuffer()
 const browser=await chromium.launch({channel:'chrome',headless:true}),page=await browser.newPage({viewport:{width:1440,height:1050}}),errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 try{
  await page.addInitScript(()=>localStorage.setItem('std_session_token','fixture'))
  await page.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname
   if(url.origin!==origin)return route.abort()
   if(p==='/fixture/source.png')return route.fulfill({contentType:'image/png',body:source})
   if(p==='/fixture/upload'){files.set(url.searchParams.get('key'),req.postDataBuffer());return route.fulfill({status:200,body:''})}
   if(p===endpoint+'/shorts-production'){
    const response=await api.PUT(new Request(url,{method:'PUT',body:req.postData()}),{params:{projectId:id}})
    return route.fulfill({status:response.status,json:await response.json()})
   }
   if(p===endpoint+'/assets/init'){
    const body=req.postDataJSON(),key=String(++sequence);uploads.push(body)
    return route.fulfill({json:{storage_upload_url:origin+'/fixture/upload?key='+key,storage_bucket:'fixture',storage_path:key}})
   }
   if(p===endpoint+'/assets/complete'){
    const body=req.postDataJSON(),asset={id:`00000000-0000-4000-8000-${String(sequence).padStart(12,'0')}`,...body,status:'uploaded',metadata:{gcs_bucket:'fixture',gcs_path:body.storage_path}}
    assets.push(asset);return route.fulfill({json:{success:true,asset}})
   }
   if(p===endpoint+'/assets/file'){
    const asset=assets.find(a=>a.id===url.searchParams.get('assetId'))
    return route.fulfill({contentType:asset.mime_type,body:files.get(asset.metadata.gcs_path)})
   }
   if(p==='/api/std/topic-submissions'){
    if(req.method()==='POST')submissions.push(load('lib/topicSubmission.ts').validateTopicSubmission(req.postDataJSON()))
    return route.fulfill({json:{success:true,items:[],categories:[{id:1,name:'이야기'}]}})
   }
   if(p.startsWith('/api/')){
    let data={success:true}
    if(p.endsWith('/me'))data={user:{id:'fixture',email:project.employee_email,full_name:'fixture'}}
    if(p.endsWith('/projects'))data={projects:[project]}
    if(p===endpoint)data={project,scenes,assets}
    if(p.endsWith('/topics'))data={topics:[]}
    if(p.endsWith('/voices'))data={voices:[]}
    return route.fulfill({json:data})
   }
   return route.continue()
  })
  await page.goto(origin+'/std?tab=thumbnail&projectId='+id,{waitUntil:'domcontentloaded'})
  const preview=page.locator('[data-cover-aspect="9:16"]'),canvas=preview.locator('canvas')
  await expect(preview).toBeVisible({timeout:60000});await expect(canvas).toHaveAttribute('width','1080');await expect(canvas).toHaveAttribute('height','1920')
  await page.getByText('세로 커버 배경 프롬프트',{exact:true}).click()
  const coverPrompt=await page.getByRole('textbox',{name:'세로 커버 배경 프롬프트',exact:true}).inputValue();assert(coverPrompt.includes('9:16'));assert(!coverPrompt.includes('16:9'))
  await page.getByLabel('커버 문구',{exact:true}).fill('세로 커버의 핵심 한 줄')
  await page.getByLabel('커버 화면 맞춤').selectOption('contain')
  await page.getByRole('button',{name:'세로 커버 저장',exact:true}).click()
  await expect(page.getByText('세로 커버 PNG를 저장했습니다.')).toBeVisible({timeout:30000})
  assert.equal(uploads.length,2);assert(uploads.every(a=>a.asset_type==='original'));assert.equal(project.project_payload.thumbnail_url,'/fixture/old.jpg')
  const cover=project.project_payload.shorts_cover_design,final=assets.find(a=>a.id===cover.final_asset_id)
  const metadata=await sharp(files.get(final.metadata.gcs_path)).metadata();assert.equal(metadata.width,1080);assert.equal(metadata.height,1920);assert.equal(metadata.format,'png')
  await page.reload({waitUntil:'domcontentloaded'});await expect(page.getByLabel('커버 문구',{exact:true})).toHaveValue('세로 커버의 핵심 한 줄');await expect(page.getByLabel('커버 화면 맞춤')).toHaveValue('contain')
  await page.setViewportSize({width:390,height:844});await expect(preview).toBeVisible();const bounds=await preview.boundingBox();assert(bounds.width<=390);assert(Math.abs(bounds.width/bounds.height-9/16)<.01)
  fs.mkdirSync(path.resolve('../output/vertical-output'),{recursive:true});await page.screenshot({path:path.resolve('../output/vertical-output/shorts-cover-mobile.png'),fullPage:true})
  await page.setViewportSize({width:1440,height:1050});await page.goto(origin+'/std?tab=script_gen&projectId='+id)
  const target=page.getByLabel('프로젝트 쇼츠 목표 길이');await expect(target).toBeVisible();await target.fill('35');await page.getByLabel('프로젝트 쇼츠 대본 구성').selectOption('problem_solution');await page.getByRole('button',{name:'기획 목표 저장'}).click()
  await expect(page.getByText('기획 목표를 저장했습니다. 기존 대본·음성·타이밍은 유지됩니다.')).toBeVisible();assert.equal(project.project_payload.render_settings.shorts_production.target_seconds,35);assert.equal(project.project_payload.script,'approved words')
  await page.goto(origin+'/std?tab=topic_submissions');const mode=page.getByLabel('토픽 영상 모드');await expect(mode).toHaveValue('longform');assert.equal(await page.locator('input[name="duration_minutes"]').inputValue(),'15')
  await mode.selectOption('shorts');await page.getByLabel('쇼츠 목표 길이').fill('35');await page.locator('select[name="shorts_structure"]').selectOption('problem_solution')
  await page.locator('input[name="title"]').fill('쇼츠 테스트');await page.locator('textarea[name="story"]').fill('하나의 문제를 해결하는 이야기');await page.locator('select[name="category"]').selectOption('이야기')
  await page.locator('input[name="setting_country"]').fill('한국');await page.locator('input[name="era_region"]').fill('현대')
  await page.locator('form').filter({has:mode}).evaluate(form=>form.requestSubmit())
  await expect.poll(()=>submissions.length).toBe(1);assert.equal(submissions[0].duration_seconds,35);assert.equal(submissions[0].output_format.aspect_ratio,'9:16');await expect(mode).toHaveValue('longform')
  assert.deepEqual(errors,[])
  console.log('PASS: real shorts UI → PNG upload → authenticated cover route → fixture DB → reload/mobile; planning/submission preserve exact seconds and legacy thumbnail')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
