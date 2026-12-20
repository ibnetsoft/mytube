const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),sharp=require('sharp')
const load=require('./load-ts-module.cjs'), shorts=load('lib/stdShortsProduction.ts'), format=load('lib/stdOutputFormat.ts')
const vertical={version:1,mode:'shorts',aspect_ratio:'9:16'},plan={version:1,target_seconds:35,structure:'problem_solution'}

test('manual Shorts show full recording availability without inventing auditions or accepting changed local speech',()=>{
 const rows=[{id:'r1',text:'목선을 확인하세요.',start:0,end:2}]
 const p={project_payload:{structure:{manual_workflow_contract:'script_manual_workflow/v1',render_settings:{output_format:vertical},scenes:[{scene_number:1,title:'목선',visual_action:'목선',spoken_blocks:[{kind:'narration',text:rows[0].text}]}]},subtitles:rows},progress_payload:{tts_asset_id:'recorded',tts_completed:true}}
 assert.equal(shorts.manualShortsRecordedRowsAvailable(p,rows,'recorded-url'),true)
 // The editor intentionally presents speech-only script text after hydration.
 assert.equal(shorts.manualShortsRecordedRowsAvailable({...p,project_payload:{...p.project_payload,script:rows[0].text}},rows,'recorded-url'),true)
 assert.equal(shorts.manualShortsRecordedRowsAvailable(p,[{...rows[0],text:'새 문장'}],'recorded-url'),false)
 assert.equal(shorts.manualShortsRecordedRowsAvailable(p,rows,''),false)
 const audio={id:'recorded',asset_type:'audio',status:'uploaded',metadata:{gcs_path:'actual-narration.mp3'}}
 assert.equal(shorts.manualShortsRecordedRowsAvailable(p,rows,'',[audio]),true)
 assert.equal(shorts.manualShortsRecordedRowsAvailable(p,rows,'',[{...audio,status:'replaced'}]),false)
 assert.equal(shorts.manualShortsRecordedRowsAvailable({...p,progress_payload:{...p.progress_payload,script_changed_requires_audio_regeneration:true}},rows,'recorded-url'),false)
 assert.equal(shorts.manualShortsRecordedRowsAvailable({project_payload:{},progress_payload:p.progress_payload},rows,'recorded-url'),false)
})
test('manual shorts narration excludes directing text and preserves a later web edit',()=>{
 const scenes=[{scene_id:'S1',title:'시작',visual_action:'손이 펜을 가리킨다.',scene_text:'하나부터 시작해요.',spoken_blocks:[{kind:'narration',text:'하나부터 시작해요.'}],target_duration_seconds:3}]
 const structure={manual_workflow_contract:'script_manual_workflow/v1',render_settings:{output_format:vertical},scenes}
 const p={project_payload:{structure,script:'씬 1. 시작\n화면 설명: 손이 펜을 가리킨다.\n나레이션: 하나부터 시작해요.\n'}}
 assert.equal(shorts.shortsSpokenScript(p),'하나부터 시작해요.')
 assert.equal(load('lib/stdPolicy.ts').isStdImageFirstProject(p),true)
 p.project_payload.script='사용자가 고친 새 문장.'; assert.equal(shorts.shortsSpokenScript(p),null)
 p.project_payload.structure.render_settings.output_format={version:1,mode:'longform',aspect_ratio:'16:9'}
 assert.equal(shorts.shortsSpokenScript(p),null);assert.equal(load('lib/stdPolicy.ts').isStdImageFirstProject(p),false)
})

test('first manual shorts recording binds exact spoken blocks to actual times without an editor save',()=>{
 const scenes=[{scene_id:'S1',title:'Start',visual_action:'Standing still',scene_number:1,spoken_blocks:[{kind:'narration',speaker:'내레이터',text:'실제 발화입니다.'}]}]
 const p={project_payload:{structure:{manual_workflow_contract:'script_manual_workflow/v1',render_settings:{output_format:vertical},scenes}}}
 const timeline=[{text:'실제 발화입니다.',voice_id:'voice',start:0,end:2.7}]
 const rows=shorts.recordedManualShortsSubtitles(p,timeline)
 assert.equal(rows[0].scene_number,1);assert.equal(rows[0].text,timeline[0].text);assert.equal(rows[0].voice_id,'voice')
 assert.equal(shorts.recordedManualShortsSubtitles(p,[{...timeline[0],text:'다른 문장'}]),null)
 p.project_payload.script='사용자가 수정한 대본';assert.equal(shorts.recordedManualShortsSubtitles(p,timeline),null)
 delete p.project_payload.script;p.project_payload.structure.render_settings.output_format={version:1,mode:'longform',aspect_ratio:'16:9'}
 assert.equal(shorts.recordedManualShortsSubtitles(p,timeline),null)
})
test('narration-only manual shorts skip the legacy opening-video AE pass, retaining explicit work',()=>{
 const postwork=load('lib/stdSubmittedVideoPostwork.ts')
 const p={project_payload:{structure:{manual_workflow_contract:'script_manual_workflow/v1',render_settings:{output_format:vertical},scenes:[]},subtitles:[{text:'설명',dialogue_kind:'narration'}]}}
 const scenes=[{scene_number:3}],assets=[{asset_type:'video',scene_number:3,status:'uploaded'}]
 assert.equal(postwork.hasSubmittedVideoPostwork(p,scenes,assets),false)
 p.project_payload.subtitles[0].dialogue_kind='dialogue';assert.equal(postwork.hasSubmittedVideoPostwork(p,scenes,assets),true)
 p.project_payload.subtitles[0].dialogue_kind='narration';p.project_payload.render_settings={motion:{version:1,enabled:true,aspect:'9:16',fps:24,production_method:'ae',scenes:{}}}
 assert.equal(postwork.hasSubmittedVideoPostwork(p,scenes,assets),true)
 delete p.project_payload.render_settings;p.project_payload.structure.render_settings.output_format={version:1,mode:'longform',aspect_ratio:'16:9'}
 assert.equal(postwork.hasSubmittedVideoPostwork(p,scenes,assets),true)
})
test('new manual shorts require only selected clips; old longform keeps its opening video policy',()=>{
 const policy=load('lib/stdPolicy.ts'),visual=load('lib/stdVisualStepStatus.ts')
 const structure={manual_workflow_contract:'script_manual_workflow/v1',render_settings:{output_format:vertical},scenes:[1,2,3,4].map(n=>({scene_id:'S'+n,scene_number:n})),manual_image_prompts:{cuts:[1,2,3,4].map(n=>({cut_id:'C'+n,scene_id:'S'+n}))},manual_video_directions:{selections:[{cut_id:'C3',selected:true,video_prompt:'Fixed camera. Pick up the single pen.'}]}}
 const p={project_payload:{structure}},before=JSON.stringify(p)
 assert.equal(policy.stdRequiredVideoSceneCount(p),0);assert.deepEqual(shorts.shortsSelectedVideoScenes(p),[3])
 assert.equal(shorts.shortsVideoPromptForScene(p,3),'Fixed camera. Pick up the single pen.');assert.equal(shorts.shortsVideoPromptForScene(p,2),'')
 for(let n=1;n<=4;n++)assert.equal(policy.isStdVideoPromptScene(n,p),n===3)
 const assets=[1,2,3,4].map(n=>({id:String(n),scene_number:n,asset_type:'image',status:'uploaded',metadata:{gcs_path:'image'+n}}))
 assert.equal(visual.savedStdVisualStepStatus(p,assets).isVideoStepDone,false)
 assets.push({id:'clip',scene_number:3,asset_type:'video',status:'uploaded',metadata:{gcs_path:'clip.mp4'}})
 assert.equal(visual.savedStdVisualStepStatus(p,assets).isVideoStepDone,true)
 assert.equal(JSON.stringify(p),before)
 assert.equal(policy.stdRequiredVideoSceneCount({}),18)
 assert.equal(policy.stdRequiredVideoSceneCount({project_payload:{structure:{...structure,render_settings:{output_format:{version:1,mode:'longform',aspect_ratio:'16:9'}}}}}),18)
})
test('shorts opt-in retains exact seconds, portrait prompts and incrementally delivered settings; legacy stays unchanged',()=>{
 const submit=load('lib/topicSubmission.ts'),base={title:'Story',story:'One event',category:'Story',duration_minutes:15,language:'ko',production_mode:'standard',setting_country:'한국',era_region:'현대',image_style:'실사'}
 const legacy=submit.validateTopicSubmission(base);assert.equal(legacy.duration_minutes,15);assert(!('output_format'in legacy));assert(!('duration_seconds'in legacy))
 const saved=submit.validateTopicSubmission({...base,output_format:vertical,shorts_production:plan,image_style:'sumi_e_ukiyo_e'})
 assert.equal(saved.duration_seconds,35);assert.equal(saved.duration_minutes,1);assert.deepEqual(saved.shorts_production,plan)
 for(const n of [9,181,35.5,NaN])assert.throws(()=>shorts.normalizeShortsProduction({...plan,target_seconds:n}))
 const p={project_payload:{structure:{render_settings:{output_format:vertical},shorts_production:plan}}}
 assert.deepEqual(format.outputFormatForProject(p),vertical);assert.deepEqual(shorts.shortsProductionForProject(p),plan)
 const source='Medium two-shot --ar 16:9, 16:9 framing',prompt=shorts.imagePromptForOutput(source,p)
 assert(prompt.includes('acting hand'));assert(!prompt.includes('16:9'));assert.equal(shorts.imagePromptForOutput(prompt,p),prompt);assert.equal(shorts.imagePromptForOutput(source,{}),source)
 const assets=[{id:'old',asset_type:'thumbnail'},{id:'new',asset_type:'original'}]
 p.project_payload.shorts_cover_design={contract:'shorts-cover/v1',width:1080,height:1920,final_asset_id:'new'};p.progress_payload={shorts_cover_completed:true}
 assert.equal(shorts.selectedCoverAsset(p,assets).id,'new');assert(shorts.shortsCoverDone(p));assert.equal(shorts.selectedCoverAsset({},assets).id,'old')
 const status=load('lib/stdOutputStepStatus.ts').savedStdOutputStepStatus
 assert.equal(status({project_payload:{render_settings:{output_format:vertical},thumbnail_url:'old.jpg'},progress_payload:{thumbnail_completed:true}}).isThumbnailDone,false)
 assert.equal(status(p).isThumbnailDone,true)
})
function fixture(){
 const state={logged:true,owner:true,conflict:false,writes:[],image:null,assets:[]}
 const project={id:'fixture',status:'in_progress',updated_at:'before',submitted_at:null,project_payload:{script:'approved words',audio_url:'approved.wav',thumbnail_url:'old.jpg',thumbnail_design:{contract:'editable-background-v1'},render_settings:{output_format:vertical}},progress_payload:{thumbnail_completed:true}}
 const db={from(table){let update,filters=[];const q={select(){return q},eq(k,v){filters.push([k,v]);return q},is(k,v){filters.push([k,v]);return q},in(k,v){filters.push([k,v]);return q},update(v){update=v;return q},async maybeSingle(){
  assert(filters.some(([k,v])=>k==='employee_email'&&v==='owner'))
  if(!update)return {data:state.owner?structuredClone(project):null}
  assert(filters.some(([k,v])=>k==='updated_at'&&v===project.updated_at));assert(filters.some(([k,v])=>k==='submitted_at'&&v===null))
  if(state.conflict)return {data:null};state.writes.push(update);Object.assign(project,update);return {data:{id:project.id,updated_at:project.updated_at}}
 },then(resolve,reject){assert.equal(table,'std_project_assets');assert(filters.some(([k,v])=>k==='project_id'&&v===project.id));return Promise.resolve({data:state.assets}).then(resolve,reject)}};return q}}
 const deps={'next/server':{NextResponse:Response},crypto:require('crypto'),sharp,'@/lib/stdWeb':{requireStdUser:async()=>state.logged?{ok:true,requester:{email:'owner'}}:{response:Response.json({},{status:401})}},'@/lib/supabaseAdmin':{supabaseAdmin:db},'@/lib/stdShortsProduction':shorts,'@/lib/stdOutputFormat':format,'@/lib/gcsStorage':{downloadGcsObject:async()=>state.image}}
 const ex={};new Function('exports','require',ts.transpileModule(fs.readFileSync('app/api/std/projects/[projectId]/shorts-production/route.ts','utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText)(ex,key=>deps[key])
 return {state,project,put:body=>ex.PUT(new Request('https://fixture.invalid',{method:'PUT',body:JSON.stringify(body)}),{params:{projectId:'fixture'}})}
}
test('owner plan edits preserve longform thumbnail, approved script and audio; auth, locks, stale versions and CAS protect writes',async()=>{
 const f=fixture(),body={kind:'plan',base:null,plan};f.state.logged=false;assert.equal((await f.put(body)).status,401);f.state.logged=true;f.state.owner=false;assert.equal((await f.put(body)).status,404);f.state.owner=true
 f.project.submitted_at='now';assert.equal((await f.put(body)).status,409);f.project.submitted_at=null
 f.state.conflict=true;assert.equal((await f.put(body)).status,409);f.state.conflict=false
 const old=structuredClone(f.project.project_payload);assert.equal((await f.put(body)).status,200)
 for(const key of ['script','audio_url','thumbnail_url','thumbnail_design'])assert.deepEqual(f.project.project_payload[key],old[key])
 assert.equal((await f.put(body)).status,409);assert.equal(f.state.writes.length,1)
 f.project.project_payload.render_settings.shorts_production={structure:plan.structure,target_seconds:35,version:1}
 assert.equal((await f.put({...body,base:plan,plan:{...plan,target_seconds:40}})).status,200,'JSONB property order is not an edit conflict')
 f.project.project_payload.render_settings.output_format={version:1,mode:'longform',aspect_ratio:'16:9'};assert.equal((await f.put({...body,base:plan})).status,409)
})
for (const mode of ['shorts','longform']) test(`${mode} portrait cover keeps verified pixels, revisions and horizontal assets`,async()=>{
 const f=fixture(),ids=['12345678-1234-4234-8234-123456789abc','22345678-1234-4234-8234-123456789abc']
 f.project.project_payload.render_settings.output_format={version:1,mode,aspect_ratio:'9:16'}
 f.state.assets=ids.map(id=>({id,asset_type:'original',status:'uploaded',mime_type:'image/png',file_size:100,metadata:{gcs_bucket:'fixture',gcs_path:id}}))
 const body={kind:'cover',base:null,design:{background_asset_id:ids[0],final_asset_id:ids[1],fit:'contain',focus_x:.5,focus_y:.5,text_layers:[]}}
 f.state.image=await sharp({create:{width:1280,height:720,channels:3,background:'#123456'}}).png().toBuffer();assert.equal((await f.put(body)).status,400);assert.equal(f.state.writes.length,0)
 f.state.image=await sharp({create:{width:1080,height:1920,channels:3,background:'#123456'}}).png().toBuffer()
 const missing=f.state.assets.pop();assert.equal((await f.put(body)).status,400);f.state.assets.push(missing)
 assert.equal((await f.put(body)).status,200);assert(shorts.shortsCoverDone(f.project));assert.equal(shorts.selectedCoverAsset(f.project,f.state.assets).id,ids[1]);assert.equal(load('lib/stdOutputStepStatus.ts').savedStdOutputStepStatus(f.project).isThumbnailDone,true);assert.equal(f.project.project_payload.thumbnail_url,'old.jpg');assert(f.project.progress_payload.thumbnail_completed)
 const previous=f.project.project_payload.shorts_cover_design;assert.equal((await f.put(body)).status,409)
 assert.equal((await f.put({...body,base:previous.revision})).status,200);assert.deepEqual(f.project.project_payload.shorts_cover_history,[previous]);
 if(mode==='longform')assert.equal((await f.put({kind:'plan',base:null,plan})).status,409);
 f.project.project_payload.render_settings.output_format={version:1,mode:'longform',aspect_ratio:'16:9'};assert.equal((await f.put({...body,base:f.project.project_payload.shorts_cover_design.revision})).status,409)
})
test('portrait canvas keeps headline inside frame, supports focal crop/contain; legacy geometry remains exact',async()=>{
 const {drawThumbnail}=load('lib/stdThumbnailRender.ts'),calls=[]
 global.document={fonts:{load:async()=>{},ready:Promise.resolve()}}
 const ctx={fillRect(){},drawImage:(...args)=>calls.push(args),save(){},restore(){},scale(){},measureText:t=>({width:t.length*20}),strokeText(){},fillText:(t,x,y)=>{assert(x>=t.length*10);assert(x<=480-t.length*10);assert(y>0)}}
 const canvas={getContext:()=>ctx},image={naturalWidth:1920,naturalHeight:1080},layer={text:'Readable',fontFamily:'sans-serif',fontSize:28,x:0,y:0}
 await drawThumbnail(canvas,image,[layer],'9:16',{fit:'cover',focus_x:0,focus_y:.5});assert.equal(canvas.width,1080);assert.equal(canvas.height,1920);assert(calls[0][1]===0)
 await drawThumbnail(canvas,image,[],'9:16',{fit:'cover',focus_x:1,focus_y:.5});assert(calls[1][1]<0)
 await drawThumbnail(canvas,image,[],'9:16',{fit:'contain',focus_x:.5,focus_y:.5});assert.equal(calls[2][3],1080);assert(calls[2][2]>0)
 await drawThumbnail(canvas,image,[]);assert.equal(canvas.width,1280);assert.equal(canvas.height,720)
})
