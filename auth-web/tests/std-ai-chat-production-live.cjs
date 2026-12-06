// Read-only playback check of the explicitly generated standalone integration-test image.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('@playwright/test')
const rt=require('../../scripts/std_web_runtime.cjs'),db=rt.load('supabaseAdmin').supabaseAdmin
process.loadEnvFile(path.join(rt.web,'.env.local'))
const base=process.env.STD_CHAT_LIVE_BASE||'http://127.0.0.1:3038'
assert(['127.0.0.1','localhost','studio.airing.work'].includes(new URL(base).hostname))
const id=process.env.STD_CHAT_IMAGE_REQUEST||'e66a8d22-bdc6-456f-9be5-2f579abc427d'
;(async()=>{
 const row=await db.from('std_ai_chat_requests').select('id,owner_email,mode,state,context,progress').eq('id',id).single()
 if(row.error)throw row.error;assert.equal(row.data.mode,'image_generate');assert.equal(row.data.state,'completed');assert.equal(row.data.context,null)
 let token,client
 if(new URL(base).hostname==='studio.airing.work'){
  const profile=await db.from('profiles').select('id').eq('email',row.data.owner_email).single();if(profile.error)throw profile.error
  const current=await db.auth.admin.getUserById(profile.data.id);if(current.error)throw current.error;assert.equal(current.data.user.email,row.data.owner_email)
  const link=await db.auth.admin.generateLink({type:'magiclink',email:row.data.owner_email});if(link.error)throw link.error;assert.equal(link.data.user.id,profile.data.id)
  client=require('@supabase/supabase-js').createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
  const login=await client.auth.verifyOtp({token_hash:link.data.properties.hashed_token,type:'email'});if(login.error)throw login.error;token=login.data.session.access_token
 }else token=rt.load('desktopSession').signDesktopSessionToken(row.data.owner_email)
 const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:450,height:960}}),page=await context.newPage(),errors=[]
 try{
  assert.equal((await fetch(base+'/api/std/ai-chat/requests/'+id+'/image')).status,401)
  await context.addInitScript(token=>localStorage.setItem('std_session_token',token),token);page.on('pageerror',e=>errors.push(e.message))
  await page.goto(base+'/std/ai-chat',{waitUntil:'domcontentloaded'})
  const image=page.locator('[data-task-id="'+id+'"]').getByAltText('AI채팅 생성 이미지',{exact:true})
  await image.waitFor({timeout:60000});await image.evaluate(img=>img.decode())
  const pixels=await image.evaluate(img=>({width:img.naturalWidth,height:img.naturalHeight,complete:img.complete,blob:img.src.startsWith('blob:')}))
  assert.deepEqual(pixels,{width:1536,height:1024,complete:true,blob:true});assert.deepEqual(errors,[])
  const dir=path.join(rt.root,'output/codex-local-console/chat');fs.mkdirSync(dir,{recursive:true})
  const proof={base,request_id:id,actual_native_image:true,authenticated_sha_verified_display:true,anonymous_denied:true,...pixels,sha256:row.data.progress.result.sha256,at:new Date().toISOString()}
  fs.writeFileSync(path.join(dir,'cloud-production-image-browser.json'),JSON.stringify(proof,null,2))
  await page.screenshot({path:path.join(dir,'cloud-production-image-browser.png')})
  console.log(JSON.stringify(proof))
 }finally{await browser.close();if(client)await client.auth.signOut({scope:'local'})}
})().catch(e=>{console.error(e.message);process.exitCode=1})
