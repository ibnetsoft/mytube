// Real authenticated UI delivery of the already generated, user-authorized test script and image.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{chromium,expect}=require('@playwright/test')
const rt=require('../../scripts/std_web_runtime.cjs'),db=rt.load('supabaseAdmin').supabaseAdmin;process.loadEnvFile(path.join(rt.web,'.env.local'))
const base=process.env.STD_CHAT_LIVE_BASE||'http://127.0.0.1:3038';assert(['127.0.0.1','localhost','studio.airing.work'].includes(new URL(base).hostname))
const scriptId='28e3f4dc-92b7-43e6-8415-002ffe09af42',imageId='c5de76b6-32ed-4a6a-a036-4af3dc0b309a'
const dir=path.resolve(rt.root,'../../output/codex-local-console/chat/project-delivery-20261207');fs.mkdirSync(dir,{recursive:true})
async function ck(q){const r=await q.abortSignal(AbortSignal.timeout(20000));if(r.error)throw Error(r.error.message);return r.data}
;(async()=>{
 const source=await ck(db.from('std_ai_chat_requests').select('owner_email,state,attempt,progress').eq('id',scriptId).single());assert.equal(source.state,'completed');assert(source.progress.result.script.includes('종이배'))
 let client,token
 if(new URL(base).hostname==='studio.airing.work'){
  const p=await ck(db.from('profiles').select('id').eq('email',source.owner_email).single()),u=await db.auth.admin.getUserById(p.id);if(u.error)throw u.error;assert.equal(u.data.user.email,source.owner_email)
  const link=await db.auth.admin.generateLink({type:'magiclink',email:source.owner_email});if(link.error)throw link.error;assert.equal(link.data.user.id,p.id)
  client=require('@supabase/supabase-js').createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
  const login=await client.auth.verifyOtp({token_hash:link.data.properties.hashed_token,type:'email'});if(login.error)throw login.error;token=login.data.session.access_token
 }else token=rt.load('desktopSession').signDesktopSessionToken(source.owner_email)
 const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:450,height:1000}}),chat=await context.newPage(),errors=[],headers={Authorization:'Bearer '+token,'Content-Type':'application/json'}
 const api=async(url,body)=>{const r=await chat.request.fetch(base+url,{headers,...(body?{method:'POST',data:body}:{})});const data=await r.json();assert.equal(r.status(),200,JSON.stringify(data));return data}
 try{
  await context.addInitScript(({token,origin})=>{if(location.origin===origin)localStorage.setItem('std_session_token',token)},{token,origin:base});context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)))
  await chat.goto(base+'/std/ai-chat',{waitUntil:'domcontentloaded'})
  const script=chat.locator('[data-task-id="'+scriptId+'"]'),image=chat.locator('[data-task-id="'+imageId+'"]')
  await script.waitFor({timeout:30000})
  if(await script.getByRole('button',{name:'웹 프로젝트 등록',exact:true}).count()){
   await script.getByRole('button',{name:'웹 프로젝트 등록',exact:true}).click()
   await script.getByRole('link',{name:'씬 편집기 열기',exact:true}).waitFor({timeout:45000})
  }
  const delivery=await api('/api/std/ai-chat/requests/'+scriptId+'/delivery'),pid=delivery.project_id;assert(pid)
  const scenes=await ck(db.from('std_project_scenes').select('id,scene_number,scene_text,metadata').eq('project_id',pid).order('scene_number'))
  assert.equal(scenes.length,4);const scene=scenes.find(s=>s.scene_number===2),assetId=scene.metadata.image_asset_id;assert(assetId)
  assert.equal(scene.metadata.ai_chat_image_selection.request_id,imageId)
  const asset=await ck(db.from('std_project_assets').select('metadata').eq('id',assetId).eq('project_id',pid).single())
  const response=await chat.request.get(base+'/api/std/projects/'+pid+'/assets/file?assetId='+assetId,{headers});assert.equal(response.status(),200)
  assert.equal(crypto.createHash('sha256').update(await response.body()).digest('hex'),asset.metadata.sha256)
  await api('/api/std/ai-chat/requests/'+scriptId+'/register-project',{expected_attempt:source.attempt})
  const links=await ck(db.from('std_ai_chat_project_links').select('project_id').eq('source_request_id',scriptId));assert.equal(links.length,1);assert.equal(links[0].project_id,pid)
  await image.getByRole('link',{name:'씬 편집기 열기',exact:true}).waitFor({timeout:15000})
  const opening=context.waitForEvent('page');await image.getByRole('link',{name:'씬 편집기 열기',exact:true}).click();const editor=await opening;await editor.setViewportSize({width:1600,height:1100})
  await editor.waitForURL(url=>url.pathname==='/std'&&url.searchParams.get('projectId')===pid&&url.searchParams.get('scene')==='2')
  await editor.getByText(/^연결됨 /).waitFor({timeout:60000})
  const field=editor.getByLabel('씬 2 AE 지침',{exact:false});await field.waitFor({state:'attached',timeout:60000});const details=field.locator('xpath=ancestor::details');await details.locator('summary').first().click();await field.waitFor({timeout:30000})
  await editor.waitForFunction(()=>[...document.querySelectorAll('.std-subtitle-preview img')].some(img=>img.complete&&img.naturalWidth>500),{},{timeout:60000})
  await expect(field).toBeEnabled({timeout:30000})
  const before=await field.inputValue(),baseText=before.split('\n').filter(line=>!line.startsWith('[등록 연결 검증]')).join('\n'),checkLine='[등록 연결 검증] 흰 종이배 안의 분홍 꽃잎이 읽히는 고정 구도를 유지한다.',text=[baseText,checkLine+(before.endsWith(checkLine)?' 씬 편집 저장을 확인한다.':'')].filter(Boolean).join('\n')
  await field.fill(text)
  await editor.getByRole('button',{name:'작업저장',exact:true}).click()
  const deadline=Date.now()+30000;let saved
  while(Date.now()<deadline){saved=await ck(db.from('std_project_scenes').select('metadata').eq('id',scene.id).single());if(saved.metadata?.scene_ae_draft?.direction===text)break;await editor.waitForTimeout(500)}
  assert.equal(saved.metadata.scene_ae_draft.direction,text)
  await api('/api/std/ai-chat/requests/'+scriptId+'/register-project',{expected_attempt:source.attempt})
  const after=await ck(db.from('std_project_scenes').select('scene_text,metadata').eq('id',scene.id).single());assert.equal(after.metadata.scene_ae_draft.direction,text);assert.equal(after.metadata.image_asset_id,assetId);assert.equal(after.scene_text,scene.scene_text)
  const snapshot=await ck(db.from('std_projects').select('subtitles:project_payload->subtitles').eq('id',pid).single()),sub=snapshot.subtitles.find(s=>s.scene_number===2),original=sub.text,edited=original+'!'
  assert(!snapshot.subtitles.some(s=>/화면 설명|나레이션:|^씬 \d/.test(s.text)))
  const editSubtitle=async value=>{await editor.getByTitle('자막 텍스트 편집',{exact:true}).click();const input=editor.locator('textarea.min-h-12');await input.fill(value);await input.press('Tab');await expect.poll(async()=>{const p=await ck(db.from('std_projects').select('subtitles:project_payload->subtitles').eq('id',pid).single());return p.subtitles.find(s=>s.id===sub.id)?.text},{timeout:30000}).toBe(value)}
  await editSubtitle(edited)
  await api('/api/std/ai-chat/requests/'+scriptId+'/register-project',{expected_attempt:source.attempt})
  const preserved=await ck(db.from('std_projects').select('subtitles:project_payload->subtitles').eq('id',pid).single());assert.equal(preserved.subtitles.find(s=>s.id===sub.id).text,edited)
  await editor.reload({waitUntil:'domcontentloaded'});await expect(editor.getByText(edited,{exact:true}).first()).toBeVisible({timeout:60000})
  await editSubtitle(original)
  await editor.screenshot({path:path.join(dir,'scene-editor.png')});await editor.reload({waitUntil:'domcontentloaded'});await editor.getByLabel('씬 2 AE 지침',{exact:false}).waitFor({state:'attached',timeout:60000});await editor.getByLabel('씬 2 AE 지침',{exact:false}).locator('xpath=ancestor::details').locator('summary').first().click();await expect(editor.getByLabel('씬 2 AE 지침',{exact:false})).toHaveValue(text,{timeout:30000})
  await chat.reload({waitUntil:'domcontentloaded'});await script.getByRole('link',{name:'씬 편집기 열기',exact:true}).waitFor({timeout:30000});await image.getByRole('link',{name:'씬 편집기 열기',exact:true}).waitFor()
  await image.scrollIntoViewIfNeeded();await chat.screenshot({path:path.join(dir,'chat-registered.png')})
  assert.deepEqual(errors,[])
  const proof={base,project_id:pid,script_request_id:scriptId,image_request_id:imageId,scene_count:4,selected_scene:2,asset_id:assetId,sha256:asset.metadata.sha256,actual_authenticated_image_download:true,actual_editor_image_visible:true,editor_direction_saved_and_reloaded:true,subtitle_text_edited_saved_reloaded_and_restored:true,visual_directions_excluded_from_subtitles:true,repeat_registration_preserved_web_edits:true,no_duplicate_project:true,chat_links_persisted:true,ui_errors:errors,at:new Date().toISOString()}
  fs.writeFileSync(path.join(dir,'verification.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify(proof))
 }catch(e){for(const [index,p] of context.pages().entries())await p.screenshot({path:path.join(dir,'error-page-'+index+'.png')}).catch(()=>{});await chat.screenshot({path:path.join(dir,'error.png')}).catch(()=>{});console.error(e.stack);throw e}finally{await browser.close();if(client)await client.auth.signOut({scope:'local'})}
})().catch(e=>{console.error(e.message);process.exitCode=1})
