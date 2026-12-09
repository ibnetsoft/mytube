// Actual local web -> production queue -> integrated CLI -> media -> web playback.
// Uses only the existing disposable AE test project; no paid generation.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{chromium}=require('@playwright/test')
const rt=require('../../scripts/std_web_runtime.cjs'),db=rt.load('supabaseAdmin').supabaseAdmin
const base=process.env.STD_CHAT_DIRECT_LIVE_BASE||'http://127.0.0.1:3053'
assert(['127.0.0.1','localhost'].includes(new URL(base).hostname))
const projectId='f04642b9-d68b-5aa1-bac3-684d4e83e436'
const dir=path.resolve(process.env.STD_CHAT_DIRECT_PROOF_DIR||path.join(rt.root,'.codex-temp/direct-command-live'))
fs.mkdirSync(dir,{recursive:true})
const report={contract:'ai_chat_direct_command_live/v1',base,project_id:projectId,started_at:new Date().toISOString(),events:[]}
const persist=()=>fs.writeFileSync(path.join(dir,'report.json'),JSON.stringify(report,null,2))
async function ck(q){const r=await q.abortSignal(AbortSignal.timeout(20000));if(r.error)throw Error(r.error.message);return r.data}
;(async()=>{
 const project=await ck(db.from('std_projects').select('id,title,employee_email').eq('id',projectId).single());assert(project.title.startsWith('[AE 테스트]'))
 const before=await ck(db.from('std_project_scenes').select('scene_number,metadata,updated_at').eq('project_id',projectId).eq('scene_number',1).single())
 report.before={asset_id:before.metadata.video_asset_id,sha256:before.metadata.director_visual_preview?.sha256,revision:before.updated_at};persist()
 const token=rt.load('desktopSession').signDesktopSessionToken(project.employee_email)
 const browser=await chromium.launch({headless:true}),context=await browser.newContext({viewport:{width:800,height:1100}}),page=await context.newPage()
 let requestId,submitted,writes=0
 await context.addInitScript(token=>localStorage.setItem('std_session_token',token),token)
 page.on('request',req=>{if(req.method()==='POST'&&new URL(req.url()).pathname==='/api/std/ai-chat'){const b=req.postDataJSON();submitted=b;writes++;requestId=b.request_id;assert.equal(b.mode,'chat');assert.equal(b.context.scene_number,null);assert.equal(b.receipt,null);report.request_id=requestId;persist()}})
 try{
  await page.goto(base+'/std/ai-chat#bridge=direct-live')
  const box=page.getByRole('textbox',{name:'메시지',exact:true});await box.waitFor()
  await page.evaluate(project=>window.postMessage({type:'air:chat:context',bridge:'direct-live',locale:'ko',context:{project_id:project.id,project_title:project.title,view:'subtitle_vrew',scene_number:null,can_edit:false,cut_id:'',scene_text:'',direction:''}},location.origin),project)
  await page.getByText(project.title,{exact:true}).first().waitFor()
  const message='일반 보내기의 실제 실행 검증입니다. 프로젝트 「'+project.title+'」의 1씬을 수정해 주세요. 선택된 씬은 없어도 이 메시지의 1씬을 대상으로 바로 실행하세요. 현재 선택 영상 자산 '+report.before.asset_id+' (SHA '+report.before.sha256+')만 입력으로 FFmpeg eq brightness=0.005를 적용한 새 MP4를 만들고 같은 테스트 씬에 등록·선택해 주세요. 기존 프레임 수·FPS·길이·모든 오디오 패킷/시각·대사·자막·원본과 이전 버전은 보존합니다. 유료 생성·새 이미지/음성·본편 프로젝트 수정·게시/유튜브 업로드는 요청하지 않습니다. 현재 소스와 저장 지시를 읽고 기존 .chat-brightness-56b22687-attempt2 및 테스트 씬의 검증·등록 경로를 참고하되 이번 요청 ID·회차·지시 revision을 사용하세요. 실제 출력 대표 프레임·전체 디코딩·오디오 보존·DB/GCS SHA 재조회를 검증하고 제공된 결과 계약에 영수증을 저장하세요. 브라우저 재생 확인은 이 검증 실행자가 맡습니다. 이 변경을 테스트 프로젝트의 새 버전으로 보존해도 됩니다.'
  await box.fill(message);await page.getByRole('button',{name:'보내기',exact:true}).click()
  await page.waitForFunction(()=>document.querySelector('textarea').value==='')
  assert(requestId);assert.equal(writes,1)
  let current,last=''
  for(let i=0;i<240;i++){
   current=await ck(db.from('std_ai_chat_requests').select('id,mode,state,context,receipt,progress,attempt').eq('id',requestId).single())
   const label=current.mode+':'+current.state+':'+current.progress?.detail
   if(label!==last){last=label;report.events.push({at:new Date().toISOString(),mode:current.mode,state:current.state,detail:current.progress?.detail});persist();console.log(label)}
   if(['completed','failed','interrupted','result_failed','cancelled'].includes(current.state))break
   await page.waitForTimeout(5000)
  }
  report.final={state:current.state,mode:current.mode,scene:current.context?.scene_number,result:current.progress?.result};persist()
  assert.equal(current.mode,'scene_edit');assert.equal(current.context.scene_number,1);assert.equal(current.state,'completed',JSON.stringify(current.progress))
  const after=await ck(db.from('std_project_scenes').select('metadata').eq('project_id',projectId).eq('scene_number',1).single())
  assert.notEqual(after.metadata.video_asset_id,report.before.asset_id);assert.equal(after.metadata.video_asset_id,current.progress.result.asset_id)
  assert.equal(after.metadata.director_visual_preview.sha256,current.progress.result.sha256)
  assert(current.receipt.direction.endsWith('[AI채팅 수정 요청]\n'+message))
  const card=page.locator('[data-task-id="'+requestId+'"]')
  const load=card.getByRole('button',{name:'씬 1 완료 영상 불러오기',exact:true});await load.waitFor({timeout:20000});await load.click()
  const video=card.locator('video')
  await video.waitFor({timeout:120000});await video.evaluate(v=>v.play())
  await page.waitForFunction(id=>{const v=document.querySelector('[data-task-id="'+id+'"] video');return v&&v.currentTime>1&&!v.error},requestId,{timeout:30000})
  report.authenticated_browser_playback={verified:true,...await video.evaluate(v=>({duration:v.duration,width:v.videoWidth,height:v.videoHeight,time:v.currentTime}))}
  const replay=await fetch(base+'/api/std/ai-chat',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(submitted)})
  assert.equal(replay.status,200);report.original_send_replay_verified=true
  const counts=await ck(db.from('std_ai_chat_messages').select('role').eq('request_id',requestId));assert.equal(counts.filter(m=>m.role==='user').length,1)
  await page.screenshot({path:path.join(dir,'completed-playback.png')});report.finished_at=new Date().toISOString();persist()
  console.log('PASS: one normal send, no selected scene, semantic target binding, saved original instruction, actual replacement clip, DB selection/SHA and authenticated browser playback')
 }catch(e){report.error=String(e);if(requestId){const row=await ck(db.from('std_ai_chat_requests').select('progress').eq('id',requestId).single());report.failure_progress=row.progress}await page.screenshot({path:path.join(dir,'failure.png')});persist();throw e}
 finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
