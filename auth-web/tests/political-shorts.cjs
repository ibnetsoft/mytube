const test=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),fs=require('node:fs'),path=require('node:path')
const rt=require('../../scripts/std_web_runtime.cjs'),{politicalShortsSettings:settings}=rt.load('politicalShorts')
const base={topic:'검증용 정치 뉴스',source_urls:[],language:'ko',target_seconds:60,as_of:'2026-12-22',visual_mode:'public_or_graphics',style:'briefing',music:'none',publish:'save_only'}
test('settings reject unsafe sources, missing production choices and automatic publication',()=>{
 assert.equal(settings(base).contract,'political_shorts/v1')
 for(const patch of [{source_urls:['https://127.0.0.1/']},{source_urls:['https://www.ktv.go.kr.evil.test/a']},{source_urls:['https://www.ktv.go.kr:444/a']},{target_seconds:999},{as_of:'2026-02-31'},{as_of:'2099-01-01'},{publish:'youtube'},{music:'stock'},{style:'propaganda'}])assert.throws(()=>settings({...base,...patch}))
})
test('real PostgreSQL engine enforces owner, lease, cancellation, selected audio and atomic final registration',async()=>{
 const {PGlite}=require('@electric-sql/pglite'),db=new PGlite()
 try{
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create table profiles(id uuid primary key,email text);
 create table std_projects(id uuid primary key default gen_random_uuid(),user_id uuid,employee_email text,title text,language text,status text,assigned_duration_minutes integer,script_style text,image_style text,scene_ae_editing boolean,source_payload jsonb,project_payload jsonb,progress_payload jsonb,submitted_at timestamptz,updated_at timestamptz default now());
 create table std_project_assets(id uuid primary key,project_id uuid,asset_type text,status text,file_name text,mime_type text,file_size bigint,metadata jsonb);
 create table std_project_scenes(project_id uuid,scene_number integer,scene_title text,scene_text text,metadata jsonb);`)
 await db.exec(fs.readFileSync(path.join(__dirname,'../../supabase/migrations/20261222120649_political_news_shorts.sql'),'utf8'))
 const sql=async(q,args=[])=>db.query(q,args),scalar=async(q,args=[])=>(await sql(q,args)).rows[0].v
 const id=randomUUID(),owner='news-test@example.invalid'
 await sql('insert into profiles values($1,$2)',[randomUUID(),owner])
 await sql('insert into std_political_shorts_jobs(id,owner_email,settings,settings_hash) values($1,$2,$3,$4)',[id,owner,base,'a'.repeat(64)])
 const j=await scalar('select std_political_shorts_claim($1,$2) v',['fixture',id]);assert(j.lease_token)
 assert.equal(await scalar('select std_political_shorts_claim($1,$2) v',['other',id]),null)
 await assert.rejects(()=>sql('select std_political_shorts_checkpoint($1,$2,$3)',[id,randomUUID(),{detail:'forged'}]))
 await assert.rejects(()=>sql('select std_political_shorts_checkpoint($1,$2,$3)',[id,j.lease_token,{state:'completed'}]))
 await sql('select std_political_shorts_checkpoint($1,$2,$3)',[id,j.lease_token,{sources:[{id:'source'}],plan:{title:'test'},stage:'plan'}])
 const doc={title:'technical only',script:'test',subtitles:[{text:'test'}],structure:{scenes:[{title:'a',scene_text:'a'},{title:'b',scene_text:'b'}]}}
 const project=await scalar('select std_political_shorts_register($1,$2,$3,$4) v',[id,j.lease_token,'b'.repeat(64),doc]);assert(project)
 assert.equal(await scalar('select std_political_shorts_register($1,$2,$3,$4) v',[id,j.lease_token,'b'.repeat(64),doc]),project)
 await assert.rejects(()=>sql('select std_political_shorts_checkpoint($1,$2,$3)',[id,j.lease_token,{sources:[]}]))
 const audio=randomUUID(),asset=randomUUID();await sql("insert into std_project_assets values($1,$2,'audio','uploaded','test.wav','audio/wav',1000,$3)",[audio,project,{sha256:'c'.repeat(64)}]);await sql('update std_projects set progress_payload=$2 where id=$1',[project,{tts_asset_id:audio}])
 const revision=await scalar('select updated_at::text v from std_projects where id=$1',[project])
 const candidate={id:asset,asset_type:'video',mime_type:'video/mp4',file_name:'test.mp4',file_size:1000,metadata:{political_shorts_job:id,evidence_sha256:'b'.repeat(64),sha256:'d'.repeat(64),audio_sha256:'c'.repeat(64),full_decode_passed:true}},out={asset_id:asset,project_id:project}
 assert.equal(await scalar('select std_political_shorts_commit($1,$2,$3,$4,$5) v',[id,randomUUID(),revision,candidate,out]),false)
 await assert.rejects(()=>sql('select std_political_shorts_commit($1,$2,$3,$4,$5)',[id,j.lease_token,revision,{...candidate,metadata:{...candidate.metadata,audio_sha256:'e'.repeat(64)}},out]))
 assert.equal(await scalar('select std_political_shorts_commit($1,$2,$3,$4,$5) v',[id,j.lease_token,revision,candidate,out]),true)
 assert.equal(await scalar('select state v from std_political_shorts_jobs where id=$1',[id]),'completed')
 assert.equal(await scalar('select progress_payload->>\'political_shorts_final_asset_id\' v from std_projects where id=$1',[project]),asset)
 const id2=randomUUID();await sql('insert into std_political_shorts_jobs(id,owner_email,settings,settings_hash) values($1,$2,$3,$4)',[id2,owner,base,'a'.repeat(64)])
 const next=await scalar('select std_political_shorts_claim($1,$2) v',['fixture',id2])
 assert.equal(await scalar('select std_political_shorts_control($1,$2,$3,$4) v',['another',id2,next.revision,'cancel']),false)
 assert.equal(await scalar('select std_political_shorts_control($1,$2,$3,$4) v',[owner,id2,next.revision,'cancel']),true)
 await assert.rejects(()=>sql('select std_political_shorts_checkpoint($1,$2,$3)',[id2,next.lease_token,{detail:'after cancel'}]))
 await sql('select std_political_shorts_checkpoint($1,$2,$3)',[id2,next.lease_token,{state:'cancelled'}])
 for(const role of ['anon','authenticated']){await db.exec('set role '+role);await assert.rejects(()=>sql('select * from std_political_shorts_jobs'));await assert.rejects(()=>sql("select std_political_shorts_claim('forged',null)"));await db.exec('reset role')}
 }finally{await db.close()}
})
