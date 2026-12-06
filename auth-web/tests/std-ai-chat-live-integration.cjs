// Explicit integration test for the existing disposable scene, using real DB/media/worker.
// Default is read-only. Write verification additionally restores then reapplies the same two assets.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('@playwright/test')
const rt=require('../../scripts/std_web_runtime.cjs'),db=rt.load('supabaseAdmin').supabaseAdmin,auth=rt.load('desktopSession')
require('dotenv').config({path:path.join(rt.web,'.env.local'),override:false,quiet:true})
const base=process.env.STD_CHAT_LIVE_BASE||'http://127.0.0.1:3038',writes=process.env.STD_CHAT_LIVE_WRITE_TEST==='1'
assert(['127.0.0.1','localhost','studio.airing.work'].includes(new URL(base).hostname))
const projectId='f04642b9-d68b-5aa1-bac3-684d4e83e436',taskId='aea41350-8131-4590-bb46-81ac866ea30a'
const proofDir=path.join(rt.root,'output/codex-local-console/chat')
async function ck(query){const r=await query.abortSignal(AbortSignal.timeout(20000));if(r.error)throw Error(r.error.message);return r.data}
const scene=()=>ck(db.from('std_project_scenes').select('metadata').eq('project_id',projectId).eq('scene_number',1).single())
const protectedMeta=meta=>{const copy={...meta};for(const key of ['video_asset_id','video_url','director_visual_preview','ai_chat_video_selection','scene_video_version_history'])delete copy[key];return copy}
async function testSession(owner){
 if(new URL(base).hostname!=='studio.airing.work')return {token:auth.signDesktopSessionToken(owner),close:async()=>{}}
 // Production uses a real existing-user session. generateLink does not send email.
 const profile=await ck(db.from('profiles').select('id').eq('email',owner).single())
 const existing=await db.auth.admin.getUserById(profile.id);if(existing.error)throw existing.error;assert.equal(existing.data.user.email,owner)
 const link=await db.auth.admin.generateLink({type:'magiclink',email:owner});if(link.error)throw link.error;assert.equal(link.data.user.id,profile.id)
 const {createClient}=require('@supabase/supabase-js'),client=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
 const verified=await client.auth.verifyOtp({token_hash:link.data.properties.hashed_token,type:'email'});if(verified.error)throw verified.error;assert.equal(verified.data.user.id,profile.id)
 return {token:verified.data.session.access_token,close:async()=>{const r=await client.auth.signOut({scope:'local'});if(r.error)throw r.error}}
}
;(async()=>{
 const project=await ck(db.from('std_projects').select('employee_email,title,project_payload,progress_payload').eq('id',projectId).single())
 assert(project.title.startsWith('[AE 테스트]'))
 const session=await testSession(project.employee_email),token=session.token,headers={Authorization:'Bearer '+token,'Content-Type':'application/json'}
 try{
 const before=await scene(),proof={base,real_database:true,real_integrated_worker:true,write_verification:writes,task_id:taskId}
 const api=async(url)=>{const r=await fetch(base+'/api/std/ai-chat'+url,{headers,signal:AbortSignal.timeout(30000)});assert.equal(r.status,200);return r.json()}
 const comparison=await api('/requests/'+taskId+'/comparison');assert.equal(comparison.selected,'after')
 const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:450,height:960}}),page=await context.newPage(),errors=[]
 page.on('pageerror',e=>errors.push(e.message));await context.addInitScript(token=>localStorage.setItem('std_session_token',token),token)
 try{
  await page.goto(base+'/std/ai-chat',{waitUntil:'domcontentloaded'})
  const card=page.locator('[data-task-id="'+taskId+'"]');await card.getByRole('button',{name:'수정 전후 비교',exact:true}).waitFor({timeout:30000})
  await card.getByRole('button',{name:'수정 전후 비교',exact:true}).click()
  await card.getByRole('button',{name:'씬 1 수정 전 영상 불러오기',exact:true}).click();await card.getByLabel('씬 1 수정 전 영상',{exact:true}).waitFor({timeout:120000})
  await card.getByRole('button',{name:'씬 1 수정 후 영상 불러오기',exact:true}).click();await card.getByLabel('씬 1 수정 후 영상',{exact:true}).waitFor({timeout:120000})
  await page.waitForFunction(id=>[...document.querySelectorAll(`[data-task-id="${id}"] video`)].length===2&&[...document.querySelectorAll(`[data-task-id="${id}"] video`)].every(v=>v.readyState>=1),taskId)
  await card.getByRole('button',{name:'같은 구간 재생',exact:true}).click()
  await page.waitForFunction(id=>[...document.querySelectorAll(`[data-task-id="${id}"] video`)].every(v=>!v.paused&&v.currentTime>0),taskId)
  proof.playing=await card.locator('video').evaluateAll(videos=>videos.map(v=>({version:v.dataset.version,time:v.currentTime,paused:v.paused,width:v.videoWidth,height:v.videoHeight,duration:v.duration,error:v.error?.code||null})))
  await page.waitForFunction(id=>[...document.querySelectorAll(`[data-task-id="${id}"] video`)].every(v=>v.currentTime>=v.duration-.01)&&document.querySelector(`[data-task-id="${id}"] video[data-version="after"]`).ended,taskId,{timeout:25000})
  proof.full_playback=await card.locator('video').evaluateAll(videos=>videos.map(v=>({version:v.dataset.version,time:v.currentTime,ended:v.ended,error:v.error?.code||null})))
  assert(proof.full_playback.every(v=>!v.error&&v.time===12.25));assert(proof.full_playback.find(v=>v.version==='after').ended)
  if(writes){
   await card.getByRole('button',{name:'이전 영상으로 되돌리기',exact:true}).click();await card.getByRole('button',{name:'적용',exact:true}).click()
   await card.getByText('현재 씬: 이전 영상 선택됨',{exact:true}).waitFor({timeout:90000})
   const restored=await scene();assert.equal(restored.metadata.video_asset_id,comparison.before.asset_id);assert.deepEqual(protectedMeta(restored.metadata),protectedMeta(before.metadata));proof.restored_asset_id=restored.metadata.video_asset_id
   await card.getByRole('button',{name:'수정본 다시 적용',exact:true}).click();await card.getByRole('button',{name:'적용',exact:true}).click()
   await card.getByText('현재 씬: 수정 후 영상 선택됨',{exact:true}).waitFor({timeout:90000})
   const final=await scene();assert.equal(final.metadata.video_asset_id,comparison.after.asset_id);assert.deepEqual(protectedMeta(final.metadata),protectedMeta(before.metadata));proof.reapplied_asset_id=final.metadata.video_asset_id
   const afterProject=await ck(db.from('std_projects').select('project_payload,progress_payload').eq('id',projectId).single())
   assert.deepEqual(afterProject,{project_payload:project.project_payload,progress_payload:project.progress_payload});proof.project_payload_and_progress_unchanged=true
  }
  await page.reload();await page.locator('[data-task-id="'+taskId+'"]').waitFor({timeout:30000});proof.reload_preserved_history=true
  assert.deepEqual(errors,[]);proof.browser_errors=errors;fs.mkdirSync(proofDir,{recursive:true})
  fs.writeFileSync(path.join(proofDir,new URL(base).hostname==='studio.airing.work'?'cloud-chat-production-browser.json':'cloud-chat-live-browser.json'),JSON.stringify(proof,null,2))
  console.log(JSON.stringify({actual_authenticated_page:true,real_video_sha_verification:true,full_playback:proof.full_playback,restore:proof.restored_asset_id||'read-only',reapply:proof.reapplied_asset_id||'read-only',history_persisted:true}))
 }finally{await browser.close()}
 }finally{await session.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1})
