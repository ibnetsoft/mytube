const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),sharp=require('sharp'),load=require('./load-ts-module.cjs')
function fixture(){
 const state={project:{id:'p',employee_email:'owner@test',status:'in_progress',updated_at:'v1',project_payload:{script:'원문 유지',subtitles:[],render_settings:{subtitles_enabled:true}}},writes:[],assets:[],race:false},ctx={project:state.project,scenes:[],assets:[]},exports={}
 const db={from(table){const filters=[],q={update(value){q.value=value;return q},insert(value){state.writes.push({table,value});return Promise.resolve({error:null})},eq(k,v){filters.push([k,v]);return q},is(){return q},select(){return q},async maybeSingle(){if(state.race)return {data:null};state.writes.push({table,value:q.value,filters});return {data:{id:'p',updated_at:'v2'}}},async single(){return {data:state.writes.at(-1)?.value}}};return q}}
 const code=ts.transpileModule(fs.readFileSync('lib/stdVideoToonServer.ts','utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText
 new Function('exports','require',code)(exports,id=>{if(id==='node:crypto')return require(id);if(id==='sharp')return sharp;if(id==='./supabaseAdmin')return {supabaseAdmin:db};if(id==='./gcsStorage')return {uploadGcsBuffer:async()=>({bucket:'private',path:'saved.png'})};if(id==='./stdWebtoonReview')return {reviewContext:async()=>ctx};if(id==='./stdMotionStudio')return load('lib/stdMotionStudio.ts');if(id==='./stdVideoToon')return load('lib/stdVideoToon.ts');if(id==='./stdWuxiaPresentation')return load('lib/stdWuxiaPresentation.ts');throw Error(id)})
 return {state,ctx,server:exports}
}
test('save is owner/version scoped and preserves script, subtitles and current render settings',async()=>{const f=fixture(),draft={contract:'video_toon/v1',enabled:false,scenes:{}};await f.server.saveVideoToon(f.ctx,draft,'v1');const w=f.state.writes.at(-1);assert.equal(w.value.project_payload.script,'원문 유지');assert.equal(w.value.project_payload.render_settings.subtitles_enabled,true);assert.ok(w.filters.some(([k,v])=>k==='employee_email'&&v==='owner@test'));assert.ok(w.filters.some(([k,v])=>k==='updated_at'&&v==='v1'));await assert.rejects(f.server.saveVideoToon(f.ctx,draft,'old'),/다른 편집/);f.state.race=true;await assert.rejects(f.server.saveVideoToon(f.ctx,draft,'v1'),/다른 편집/)})
test('submitted, completed and canceled work is protected',async()=>{for(const status of ['approved','completed','paid','review_requested','canceled','cancelled']){const f=fixture();f.state.project.status=status;await assert.rejects(f.server.saveVideoToon(f.ctx,{contract:'video_toon/v1',enabled:false,scenes:{}},'v1'),/보존/);assert.equal(f.state.writes.length,0)}})
test('old configurations remain recoverable after saving a new active selection',async()=>{const f=fixture(),old={contract:'video_toon/v1',enabled:false,scenes:{}};f.state.project.project_payload.render_settings.video_toon=old;await f.server.saveVideoToon(f.ctx,old,'v1');assert.equal(f.state.writes[0].value.metadata.kind,'video_toon_revision');assert.deepEqual(f.state.writes[0].value.metadata.draft,old)})
test('real PNG decoding rejects opaque foregrounds, empty masks and absent actual-file review',async()=>{const f=fixture();async function form(background,reviewed=true){const png=await sharp({create:{width:64,height:64,channels:4,background}}).png().toBuffer(),body=new FormData();for(const [k,v] of Object.entries({expected_updated_at:'v1',role:'pose',character:'서연',expression:'neutral',view:'front',reviewed:String(reviewed),observations:'기술 검증용 PNG 실제 경계 확인'}))body.set(k,v);body.set('file',new File([png],'pose.png',{type:'image/png'}));return body}
 await assert.rejects(f.server.uploadToonAsset(f.ctx,await form('red'),'owner'),/투명 PNG/)
 await assert.rejects(f.server.uploadToonAsset(f.ctx,await form({r:0,g:0,b:0,alpha:0}),'owner'),/투명 PNG/)
 await assert.rejects(f.server.uploadToonAsset(f.ctx,await form('red',false),'owner'),/실제 그림/)
 assert.equal(f.state.writes.length,0)
})
test('route authenticates before reading any project context',async()=>{let reads=0;const api={},code=ts.transpileModule(fs.readFileSync('app/api/std/projects/[projectId]/video-toon/route.ts','utf8'),{compilerOptions:{module:1,target:9}}).outputText;new Function('exports','require',code)(api,id=>{if(id==='next/server')return {NextResponse:{json:(body,opts={})=>({body,status:opts.status||200})}};if(id.includes('stdWeb')&&!id.includes('stdVideo'))return {requireStdUser:async()=>({ok:false,response:{status:401}})};if(id.includes('stdVideoToonServer'))return {toonContext:async()=>{reads++;throw Error('should not read')}};return {}});assert.equal((await api.GET(new Request('http://localhost/api'),{params:{projectId:'foreign'}})).status,401);assert.equal(reads,0)})
test('recorded preview retains the same explicit silent tail as rendering without extending speech',async()=>{
 const api={},rows=[{text:'원문',voice_id:'voice',scene_number:1,start_num:0,end_num:1}],audio={id:'audio',metadata:{sha256:'a'.repeat(64),duration_seconds:1.3,scene_timing_starts:[0],subtitle_timeline:[{text:'원문',voice_id:'voice',start:0,end:1}]}};
 const project={id:'p',project_payload:{script:'원문',subtitles:rows,render_settings:{video_toon:{enabled:true}}}},ctx={project,scenes:[{scene_number:1,scene_title:'반응'}],assets:[audio]},clock=load('lib/stdRecordedSceneClock.ts'),identity=load('lib/stdContentIdentity.ts');
 const code=ts.transpileModule(fs.readFileSync('app/api/std/projects/[projectId]/video-toon/route.ts','utf8'),{compilerOptions:{module:1,target:9}}).outputText;
 new Function('exports','require',code)(api,id=>{
  if(id==='next/server')return {NextResponse:{json:(body)=>({body,status:200})}};
  if(id==='@/lib/stdWeb')return {requireStdUser:async()=>({ok:true,requester:{email:'owner@test'}})};
  if(id==='@/lib/stdVideoToonServer')return {toonContext:async()=>ctx};
  if(id==='@/lib/stdVideoToon')return {emptyVideoToon:()=>({}),toonLibrary:()=>[],freezeToonScene:(_p,_n,_a,r,start,end)=>({duration:end-start,lines:r})};
  if(id==='@/lib/stdContentIdentity')return {selectNarrationAsset:()=>audio};
  if(id==='@/lib/stdLipSync')return {...clock,lipSyncPlan:(p,s,a,tail)=>{assert.equal(tail,true);identity.assertNarrationIdentity(p,a[0],rows,tail)}};
  if(id==='@/lib/stdVideoToonCards')return {materializeToonCards:async v=>v};
  if(id==='@/lib/stdVideoToonPreparation')return {preparationJobs:()=>[]};throw Error(id);
 });
 const result=await api.GET(new Request('http://localhost/api?scene=1'),{params:{projectId:'p'}});
 assert.equal(result.body.preview_error,null);assert.equal(result.body.preview.duration,1.3);assert.equal(result.body.preview.lines[0].end,1);
 delete audio.metadata.scene_timing_starts;
 const invalid=await api.GET(new Request('http://localhost/api?scene=1'),{params:{projectId:'p'}});assert.match(invalid.body.preview_error,/음성 파일 길이/);assert.equal(invalid.body.preview,null);
})
