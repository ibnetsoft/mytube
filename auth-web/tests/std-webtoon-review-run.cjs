const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),crypto=require('node:crypto');
const clone=v=>structuredClone(v);
test('worker continuation requires its configured scoped token and retains legacy-only compatibility',async()=>{
 const saved=[process.env.WEBTOON_REVIEW_WORKER_TOKEN,process.env.SUPABASE_SERVICE_ROLE_KEY];
 const lib={},code=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../app/api/worker/webtoon-review/route.ts'),'utf8'),{compilerOptions:{module:1,target:9}}).outputText;
 new Function('exports','require',code)(lib,id=>id==='next/server'?{NextResponse:{json:(data,options)=>Response.json(data,options)}}:id==='@/lib/stdWebtoonReview'?{advanceReview:async()=>{throw Error('Invalid input reached DB')}}:require(id));
 try{
  process.env.WEBTOON_REVIEW_WORKER_TOKEN='scoped-secret';process.env.SUPABASE_SERVICE_ROLE_KEY='different-db-secret';
  const send=token=>lib.POST(new Request('http://localhost/api/worker/webtoon-review',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{"run_id":"invalid"}'}));
  assert.equal((await send('different-db-secret')).status,401);
  assert.equal((await send('invalid')).status,401);
  assert.equal((await send('scoped-secret')).status,400);
  delete process.env.WEBTOON_REVIEW_WORKER_TOKEN;
  assert.equal((await send('different-db-secret')).status,400);
 }finally{for(const [i,key]of ['WEBTOON_REVIEW_WORKER_TOKEN','SUPABASE_SERVICE_ROLE_KEY'].entries())if(saved[i]===undefined)delete process.env[key];else process.env[key]=saved[i]}
});
function harness(){
 let stamp=0,calls=0;const tables={std_projects:[{id:'project',employee_email:'owner@example.test',updated_at:'version-1',status:'draft',submitted_at:null,project_payload:{subtitles:[{scene_number:1,text:'original'}],render_settings:{}}}],std_project_scenes:[{project_id:'project',scene_number:1,scene_text:'original'}],std_project_assets:[{id:'art',project_id:'project',scene_number:1,status:'uploaded',asset_type:'image',metadata:{sha256:'a'.repeat(64)}}]};
 const value=(row,key)=>key.split('->>').reduce((v,k)=>k.split('->').reduce((a,p)=>a?.[p],v),row);
 class Query{
  constructor(name){this.name=name;this.filters=[];this.mode='read'}
  eq(k,v){this.filters.push(row=>value(row,k)===v);return this}is(k,v){return this.eq(k,v)}
  in(k,vs){this.filters.push(row=>vs.includes(value(row,k)));return this}
  select(){return this}order(){return this}range(a,b){this.bounds=[a,b];return this}
  insert(data){this.mode='insert';this.data=data;return this}update(data){this.mode='update';this.data=data;return this}
  maybeSingle(){return this.execute(true)}single(){return this.execute(true)}
  then(ok,bad){return this.execute(false).then(ok,bad)}
  async execute(single){
   let rows=tables[this.name].filter(row=>this.filters.every(f=>f(row)));
   if(this.mode==='insert'){
    if(tables[this.name].some(r=>r.id===this.data.id))return {data:null,error:{code:'23505'}};
    const item={created_at:`created-${++stamp}`,updated_at:`updated-${stamp}`,...clone(this.data)};tables[this.name].push(item);rows=[item];
   }else if(this.mode==='update'){for(const row of rows)Object.assign(row,clone(this.data),{updated_at:`updated-${++stamp}`})}
   if(this.bounds)rows=rows.slice(this.bounds[0],this.bounds[1]+1);
   return {data:clone(single?rows[0]||null:rows),error:null};
  }
 }
 const db={from:name=>new Query(name)};
 const inputs=(project,scenes,assets)=>scenes.map(scene=>{
  const source=assets.find(a=>a.id===project.project_payload.render_settings.webtoon_review.sources[String(scene.scene_number)][0]);
  if(!source)throw Error('Missing selected source');
  const fingerprint=crypto.createHash('sha256').update(JSON.stringify([scene.scene_text,source.metadata.sha256,project.project_payload.subtitles])).digest('hex');
  return {number:scene.scene_number,fingerprint,asset:source,input:{asset:source,task:'direction',review:{contract:'webtoon_review/v1'}}};
 });
 const motion=require('./load-ts-module.cjs')(path.resolve(__dirname,'../lib/stdMotionStudio.ts'));
 const mocks={
  './supabaseAdmin':{supabaseAdmin:db},'./stdContentIdentity':{assetMatchesContentRevision:()=>true},'./stdMotionStudio':motion,
  './stdHorizontalWebtoon':{webtoonInputs:inputs,reviewSourceAssets:(_,assets)=>assets.filter(a=>a.asset_type==='image'),readyWebtoonPlan:(item,assets)=>{assert(assets.some(a=>a.metadata?.fingerprint===item.fingerprint&&a.metadata.state==='ready'));}},
  './stdWebtoonReviewPlan':{WEBTOON_REVIEW:'webtoon_review/v1'},
  './stdWebtoonReviewSounds':{seedReviewSounds:async()=>[]},
  './stdMotionAutomation':{registerMotionAutomation:async(project,scenes,assets,user)=>{
   calls++;assert.equal(user,'owner-user');const id='pipeline';tables.std_project_assets.push({id,project_id:'project',status:'uploaded',metadata:{kind:'horizontal_webtoon_automation',state:'queued',input:{webtoon_review_run_id:project.project_payload.render_settings.webtoon_review.run_id}}});tables.std_projects[0].submitted_at='submitted';return {job_id:id};
  }},
 };
 const lib={};const code=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../lib/stdWebtoonReview.ts'),'utf8'),{compilerOptions:{module:1,target:9}}).outputText;
 new Function('exports','require',code)(lib,id=>mocks[id]||require(id));
 const start=async()=>lib.startReview(await lib.reviewContext('project','owner@example.test'),'owner-user','version-1',{'1':['art']});
 const ready=()=>{const job=tables.std_project_assets.find(a=>a.metadata?.kind==='motion_preview');job.metadata.state='ready';return job};
 return {lib,tables,start,ready,calls:()=>calls};
}
test('a persisted run advances after the browser closes and submits exactly once under concurrent callbacks',async()=>{
 const h=harness(),run=await h.start();assert.equal(run.metadata.state,'planning');
 assert.equal((await h.lib.advanceReview(run.id)).metadata.state,'planning');assert.equal(h.calls(),0);
 h.ready();await Promise.all([h.lib.advanceReview(run.id),h.lib.advanceReview(run.id)]);assert.equal(h.calls(),1);
 await h.lib.advanceReview(run.id);assert.equal(h.calls(),1);
 h.tables.std_project_assets.find(a=>a.id==='pipeline').metadata.state='complete';
 assert.equal((await h.lib.advanceReview(run.id)).metadata.state,'complete');
});
test('changed source or script preserves user edits and stops automatic submission',async()=>{
 for(const mutate of [h=>h.tables.std_project_assets[0].metadata.sha256='b'.repeat(64),h=>h.tables.std_project_scenes[0].scene_text='user edit',h=>h.tables.std_projects[0].updated_at='new edit']){
  const h=harness(),run=await h.start();h.ready();mutate(h);const result=await h.lib.advanceReview(run.id);assert.equal(result.metadata.state,'needs_attention');assert.equal(h.calls(),0);
 }
});
test('canceling the saved intent prevents submission even if its scene analysis later finishes',async()=>{
 const h=harness(),run=await h.start();await h.lib.cancelReview(run.id,'owner@example.test');h.ready();assert.equal((await h.lib.advanceReview(run.id)).metadata.state,'canceled');assert.equal(h.calls(),0);
});
test('foreign originals, ownership and stale project versions never start a run',async()=>{
 const h=harness(),ctx=await h.lib.reviewContext('project','owner@example.test');
 await assert.rejects(()=>h.lib.reviewContext('project','foreign@example.test'));
 await assert.rejects(()=>h.lib.startReview(ctx,'owner-user','stale',{'1':['art']}));
 await assert.rejects(()=>h.lib.startReview(ctx,'owner-user','version-1',{'1':['foreign']}));
 assert.equal(h.tables.std_projects[0].updated_at,'version-1');assert.equal(h.calls(),0);
});
