// Browser fixtures only: never dispatches real synthesis, rendering or upload.
const assert=require('node:assert/strict'),{chromium}=require('@playwright/test'),fs=require('node:fs'),path=require('node:path')
const base=process.env.STD_CHAT_VOICE_BASE||'http://127.0.0.1:3048'
assert(['127.0.0.1','localhost','studio.airing.work'].includes(new URL(base).hostname))
const id='00000000-0000-4000-8000-000000000001',audio='00000000-0000-4000-8000-000000000002',final='00000000-0000-4000-8000-000000000003'
let run={id,plan_id:id,stage:'voice',state:'waiting_input',voice_phase:'choose',revision:1,detail:'',scene_count:2,scene_cursor:3},posts=[],browser
const auditions=[0,1].map(slot=>({id:'sample-'+slot,role:'narrator',slot,voice_name:'Fixture '+slot,asset_id:'audio-'+slot}))
let versions=[]
const snapshot=()=>({versions,phase:run.voice_phase,cast:[{role:'narrator',label:'narrator',sample_text:'Actual source line fixture.'}],auditions,voice_asset_id:run.voice_asset_id,voice_sha256:'a'.repeat(64),final_asset_id:run.final_asset_id,quality_notes:run.state==='completed'?[{scene:1,category:'fixture',detail:'Output review fixture.'}]:[]})
const wav=Buffer.alloc(44+16000);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(16000,40)
;(async()=>{
 browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:438,height:953}}),page=await context.newPage(),errors=[]
 await context.addInitScript(()=>localStorage.setItem('std_session_token','fixture-token'))
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/api/std/ai-chat**',async route=>{
  const request=route.request(),url=new URL(request.url()),suffix=url.pathname.slice('/api/std/ai-chat'.length);let data
  if(request.method()==='POST'){
   const body=request.postDataJSON();posts.push({suffix,body})
   if(suffix.endsWith('/voice')){
    assert.equal(body.expected_revision,run.revision);assert.equal(body.reviewed,true)
    if(body.action==='choose'){assert.equal(body.choices.narrator,'sample-1');run={...run,state:'queued',voice_phase:'synthesize',revision:run.revision+1}}
    else if(body.action==='review'){assert.equal(body.asset_id,audio);assert.equal(body.sha256,'a'.repeat(64));run={...run,stage:'postproduction',state:'queued',revision:run.revision+1}}
   }else if(suffix==='/production-runs/'+id){
    assert.equal(body.expected_revision,run.revision);run={...run,state:body.action==='cancel'?'cancelled':'running',revision:run.revision+1}
   }
   data={runs:[run]}
  }else if(suffix==='/production-plans')data={plans:[],channels:[],execution_enabled:true}
  else if(suffix.endsWith('/voice'))data=snapshot()
  else if(suffix.endsWith('/media'))data={url:'data:audio/wav;base64,'+wav.toString('base64'),sha256:'a'.repeat(64)}
  else if(suffix==='/production-runs')data={runs:[run]}
  else data={messages:[],tasks:{},actions:[],state:'idle',worker_online:true,worker_paired:true,script_worker_online:true}
  await route.fulfill({json:data})
 })
 const open=async()=>{await page.goto(base+'/std/ai-chat',{waitUntil:'domcontentloaded'});await page.locator('[data-production-run="'+id+'"]').waitFor()}
 await open();let card=page.locator('[data-production-run="'+id+'"]')
 const choose=card.getByRole('button',{name:'선택한 성우로 음성 제작',exact:true});assert(await choose.isDisabled())
 await card.getByRole('button',{name:'비교 음성 1 · 불러오기',exact:true}).click();await card.locator('audio').waitFor();await card.locator('audio').evaluate(el=>el.play())
 await card.getByRole('radio').nth(1).check();await card.getByLabel('실제 비교 음성을 확인하고 성우를 선택했습니다.',{exact:true}).check();await choose.click()
 await card.getByRole('button',{name:'선택한 성우로 음성 제작',exact:true}).waitFor({state:'hidden'})
 run={...run,state:'waiting_input',voice_phase:'review',voice_asset_id:audio,revision:run.revision+1};await page.reload();await card.getByRole('button',{name:'완성 음성 · 불러오기',exact:true}).click()
 const confirm=card.getByRole('button',{name:'음성 확정·최종 렌더 시작',exact:true});assert(await confirm.isDisabled())
 const reviewed=card.getByLabel('완성 음성의 대사와 연기를 확인했습니다.',{exact:true});assert(await reviewed.isDisabled())
 await card.locator('audio').evaluate(el=>el.play());await reviewed.check();await confirm.click();await confirm.waitFor({state:'hidden'})
 run={...run,stage:'render',state:'running',render_job:{current_scene:1,total_scenes:2},revision:run.revision+1};await page.reload();await card.getByText('렌더 씬 1 / 2',{exact:true}).waitFor()
 await card.getByRole('button',{name:'전체 작업 취소',exact:true}).click();await card.getByRole('button',{name:'저장된 단계부터 재개',exact:true}).click();await card.getByRole('button',{name:'전체 작업 취소',exact:true}).waitFor()
 run={...run,stage:'done',state:'completed',final_asset_id:final,revision:run.revision+1};await page.reload();await card.getByRole('button',{name:'최종 영상 · 불러오기',exact:true}).click();await card.locator('video[controls]').waitFor()
 const writesBefore=posts.length
 versions=[{id:'00000000-0000-4000-8000-000000000004'}]
 await card.getByRole('button',{name:'결과 새로고침',exact:true}).click()
 await card.getByRole('button',{name:'연출 보정본 · 불러오기',exact:true}).waitFor()
 assert.equal(posts.length,writesBefore)
 await card.getByText('출력 검토 메모',{exact:true}).click();await card.getByText('1 · fixture · Output review fixture.',{exact:true}).waitFor()
 assert(!/Codex|유튜브 업로드/.test(await card.innerText()));assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 await page.evaluate(()=>localStorage.setItem('air-ai-chat-locale','th'));run={...run,stage:'voice',state:'waiting_input',voice_phase:'choose',voice_asset_id:null,final_asset_id:null,revision:run.revision+1};await page.reload();await card.getByRole('radio').first().waitFor()
 assert(!/[가-힣]/.test(await card.innerText()));assert.deepEqual(errors,[])
 assert.deepEqual(posts.filter(p=>!p.suffix.endsWith('/advance')).map(p=>p.body.action),['choose','review','cancel','retry'])
 const output=path.resolve(__dirname,'../../.codex-temp');fs.mkdirSync(output,{recursive:true});await page.screenshot({path:path.join(output,'voice-finish-browser.png')})
 fs.writeFileSync(path.join(output,'voice-finish-browser.json'),JSON.stringify({base,source_bound_choice:true,playback_gate:true,voice_sha_confirmed:true,render_progress:true,cancel_and_retry:true,final_player_notes:true,thai_ui:true,fixtures_only:true,real_media_generated:false,at:new Date().toISOString()},null,2))
 console.log('PASS: browser voice choice, actual HTML audio play event, review, render progress, cancel/retry, final controls/notes, Thai (fixtures only)')
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{if(browser)await browser.close()})
