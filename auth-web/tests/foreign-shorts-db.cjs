// Real PostgreSQL fixture on an explicitly isolated loopback port. No production DB.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{randomUUID,createHash}=require('node:crypto'),{Client}=require('pg')
const config={host:'127.0.0.1',port:55462,user:'postgres',database:'postgres'},client=new Client(config)
const owner='foreign-fixture@example.invalid',hash='a'.repeat(64),sourceHash='b'.repeat(64),video='abcdefghijk'
test.before(async()=>{
 await client.connect()
 await client.query(`do $$ begin if not exists(select 1 from pg_roles where rolname='anon') then create role anon;create role authenticated;create role service_role bypassrls;end if;end $$;
 create table if not exists profiles(id uuid primary key,email text);
 create table if not exists std_projects(id uuid primary key default gen_random_uuid(),user_id uuid,employee_email text not null,title text not null,language text,status text,assigned_duration_minutes integer,script_style text,image_style text,scene_ae_editing boolean,source_payload jsonb default '{}',project_payload jsonb default '{}',progress_payload jsonb default '{}',submitted_at timestamptz,updated_at timestamptz default now());
 create table if not exists std_project_assets(id uuid primary key,project_id uuid references std_projects(id),asset_type text,status text,file_name text,mime_type text,file_size bigint,metadata jsonb);
 create table if not exists std_project_scenes(id uuid primary key default gen_random_uuid(),project_id uuid references std_projects(id),scene_number integer,scene_title text,scene_text text,metadata jsonb);
 grant all on profiles,std_projects,std_project_assets,std_project_scenes to service_role;`)
 await client.query(fs.readFileSync(path.join(__dirname,'../../supabase/migrations/20261222040000_foreign_shorts.sql'),'utf8'))
 await client.query(fs.readFileSync(path.join(__dirname,'../../supabase/migrations/20261222080000_foreign_shorts_templates.sql'),'utf8'))
})
test.after(async()=>client.end())
async function transaction(fn){await client.query('begin');try{await fn()}finally{await client.query('rollback')}}
async function job(){const id=randomUUID();await client.query('insert into std_foreign_shorts_jobs(id,owner_email,settings,settings_hash) values($1,$2,$3,$4)',[id,owner,{language:'ko',target_seconds:30},hash]);const r=await client.query('select std_foreign_shorts_claim($1,$2) j',['fixture',id]);return r.rows[0].j}
async function checkpoint(j,patch,lease=j.lease_token){return client.query('select std_foreign_shorts_checkpoint($1,$2,$3) j',[j.id,lease,patch])}
async function rejected(query){await client.query('savepoint failure');await assert.rejects(query);await client.query('rollback to failure')}
async function register(j){
 await checkpoint(j,{sources:[{id:video}]});await client.query('insert into profiles values($1,$2)',[randomUUID(),owner])
 const doc={title:'fixture',script:'source-bound test',subtitles:[{text:'source-bound test'}],structure:{scenes:[{scene_number:1,title:'source',scene_text:'source-bound test'}]}},scriptHash=createHash('sha256').update(doc.script).digest('hex')
 const r=await client.query('select std_foreign_shorts_register($1,$2,$3,$4,$5,$6) id',[j.id,j.lease_token,video,sourceHash,scriptHash,doc]);return {id:r.rows[0].id,scriptHash,doc}
}
test('private tables and worker RPCs deny anon/authenticated access',()=>transaction(async()=>{
 for(const role of ['anon','authenticated']){
  await client.query('set local role '+role)
  await rejected(()=>client.query('select * from std_foreign_shorts_jobs'))
  await rejected(()=>client.query("select std_foreign_shorts_claim('forged',null)"))
  await client.query('reset role')
 }
}))

async function analyzed(){
 const j=await job();await client.query("update std_foreign_shorts_jobs set phase='analysis' where id=$1",[j.id]);await checkpoint(j,{sources:[{id:video}]})
 const artifact={kind:'style_preview',video_id:video,sha256:'f'.repeat(64),source_sha256:sourceHash,settings_hash:hash,full_decode_passed:true,gcs_path:`foreign-shorts-previews/${j.id}/fixture.mp4`}
 const recommendation={video_id:video,source_sha256:sourceHash,channel_id:'UCabcdefghijklmnopqrstuv',channel_title:'fixture'}
 const row=(await checkpoint(j,{state:'completed',recommendation,artifacts:[artifact]})).rows[0].j
 return {j:row,artifact,recommendation}
}
test('source analysis completes without a script; preview promotion requires owner, revision and identical settings',()=>transaction(async()=>{
 const {j,artifact}=await analyzed()
 assert.equal((await client.query('select count(*)::int n from std_foreign_shorts_items where job_id=$1',[j.id])).rows[0].n,0)
 const p=await job();await client.query("update std_foreign_shorts_jobs set phase='preview' where id=$1",[p.id]);await checkpoint(p,{sources:[{id:video}]})
 await rejected(()=>checkpoint(p,{state:'preview_ready'}))
 const ready=(await checkpoint(p,{state:'preview_ready',artifacts:[{...artifact,gcs_path:`foreign-shorts-previews/${p.id}/fixture.mp4`}]})).rows[0].j
 for(const [who,revision,h] of [['other',ready.revision,hash],[owner,ready.revision-1,hash],[owner,ready.revision,'e'.repeat(64)]])assert.equal((await client.query('select std_foreign_shorts_produce($1,$2,$3,$4) ok',[who,p.id,revision,h])).rows[0].ok,false)
 assert.equal((await client.query('select std_foreign_shorts_produce($1,$2,$3,$4) ok',[owner,p.id,ready.revision,hash])).rows[0].ok,true)
 const final=(await client.query('select phase,state from std_foreign_shorts_jobs where id=$1',[p.id])).rows[0];assert.equal(final.phase,'final');assert.equal(final.state,'queued')
}))
test('channel presets are owner/language scoped and reject stale updates and forged analysis',()=>transaction(async()=>{
 const {j}=await analyzed(),s={template_id:'animal_moment',narration:'off',original_audio:'keep',layout:'square',framing:'contain',caption_mode:'none'}
 const save=(who,language,revision)=>client.query('select std_foreign_shorts_save_style($1,$2,$3,$4,$5) s',[who,j.id,language,s,revision])
 assert.equal((await save('other','ko',0)).rows[0].s,null)
 assert.equal((await save(owner,'ko',0)).rows[0].s.revision,1)
 assert.equal((await save(owner,'ko',0)).rows[0].s,null)
 assert.equal((await save(owner,'ko',1)).rows[0].s.revision,2)
 assert.equal((await save(owner,'ko',1)).rows[0].s,null)
 assert.equal((await save(owner,'ja',0)).rows[0].s.revision,1)
 await client.query('set local role authenticated');await rejected(()=>client.query('select * from std_foreign_shorts_styles'));await rejected(()=>save(owner,'ja',1));await client.query('reset role')
}))
test('claim is fenced, duplicate active settings are rejected, owner cancellation preserves outputs',()=>transaction(async()=>{
 const j=await job();assert(j.lease_token)
 assert.equal((await client.query('select std_foreign_shorts_claim($1,$2) j',['other',j.id])).rows[0].j,null)
 await rejected(()=>checkpoint(j,{detail:'forged'},randomUUID()))
 await rejected(()=>checkpoint(j,{state:'completed'}))
 await rejected(()=>client.query('insert into std_foreign_shorts_jobs(id,owner_email,settings,settings_hash) values($1,$2,$3,$4)',[randomUUID(),owner,{},hash]))
 assert.equal((await client.query('select std_foreign_shorts_control($1,$2,$3,$4) ok',['other@example.invalid',j.id,j.revision,'cancel'])).rows[0].ok,false)
 assert.equal((await client.query('select std_foreign_shorts_control($1,$2,$3,$4) ok',[owner,j.id,j.revision,'cancel'])).rows[0].ok,true)
 await rejected(()=>checkpoint(j,{detail:'after cancel'}))
 assert.equal((await checkpoint(j,{state:'cancelled'})).rows[0].j.state,'cancelled')
}))
test('retry preserves source selection; duplicate source IDs never complete',()=>transaction(async()=>{
 const j=await job()
 await rejected(()=>checkpoint(j,{sources:[{id:video},{id:video}]}))
 const failed=(await checkpoint(j,{state:'failed',sources:[{id:video}]})).rows[0].j
 assert.equal((await client.query('select std_foreign_shorts_control($1,$2,$3,$4) ok',[owner,j.id,failed.revision,'retry'])).rows[0].ok,true)
 const again=(await client.query('select std_foreign_shorts_claim($1,$2) j',['retry',j.id])).rows[0].j
 assert.notEqual(again.lease_token,j.lease_token);assert.equal(again.sources[0].id,video)
 await rejected(()=>checkpoint(j,{state:'completed'}))
}))
test('registration is source-bound and idempotent; final commit requires selected audio and unchanged project',()=>transaction(async()=>{
 const j=await job(),p=await register(j)
 const duplicate=await client.query('select std_foreign_shorts_register($1,$2,$3,$4,$5,$6) id',[j.id,j.lease_token,video,sourceHash,p.scriptHash,p.doc]);assert.equal(duplicate.rows[0].id,p.id)
 await rejected(()=>client.query('select std_foreign_shorts_register($1,$2,$3,$4,$5,$6)',[j.id,j.lease_token,video,'c'.repeat(64),p.scriptHash,p.doc]))
 const revision=(await client.query('select updated_at::text as updated_at from std_projects where id=$1',[p.id])).rows[0].updated_at
 await rejected(()=>client.query('select std_foreign_shorts_commit($1,$2,$3,$4,$5)',[j.id,j.lease_token,video,revision,{}]))
 const audio=randomUUID();await client.query("insert into std_project_assets values($1,$2,'audio','uploaded','voice.mp3','audio/mpeg',1000,$3)",[audio,p.id,{sha256:'d'.repeat(64)}])
 await client.query('update std_projects set progress_payload=$2 where id=$1',[p.id,{tts_asset_id:audio}])
 const asset={id:randomUUID(),asset_type:'video',mime_type:'video/mp4',file_name:'final.mp4',file_size:1000,metadata:{foreign_shorts_job:j.id,source_sha256:sourceHash,script_sha256:p.scriptHash,audio_sha256:'d'.repeat(64),sha256:'e'.repeat(64),full_decode_passed:true}}
 const accepted=await client.query('select std_foreign_shorts_commit($1,$2,$3,$4,$5) ok',[j.id,j.lease_token,video,revision,asset]);assert.equal(accepted.rows[0].ok,true)
 const out={video_id:video,project_id:p.id,asset_id:asset.id}
 await rejected(()=>checkpoint(j,{outputs:[out,out],state:'completed'}))
 assert.equal((await checkpoint(j,{outputs:[out],state:'completed',stage:'done'})).rows[0].j.state,'completed')
}))
test('narration-off final output needs verified selected mix, never a fabricated TTS asset',()=>transaction(async()=>{
 const j=await job();await client.query("update std_foreign_shorts_jobs set settings=settings||$2::jsonb where id=$1",[j.id,{contract:'foreign_shorts/v2',narration:'off'}])
 const p=await register(j),revision=(await client.query('select updated_at::text r from std_projects where id=$1',[p.id])).rows[0].r
 const asset={id:randomUUID(),asset_type:'video',mime_type:'video/mp4',file_name:'square.mp4',file_size:1000,metadata:{foreign_shorts_job:j.id,source_sha256:sourceHash,script_sha256:p.scriptHash,audio_sha256:null,narration:'off',sha256:'e'.repeat(64),full_decode_passed:true,expected_audio_sha256:'f'.repeat(64)}}
 const commit=()=>client.query('select std_foreign_shorts_commit($1,$2,$3,$4,$5) ok',[j.id,j.lease_token,video,revision,asset])
 delete asset.metadata.expected_audio_sha256;await rejected(commit)
 asset.metadata.expected_audio_sha256='f'.repeat(64);await client.query("update std_foreign_shorts_jobs set phase='preview' where id=$1",[j.id]);assert.equal((await commit()).rows[0].ok,false)
 await client.query("update std_foreign_shorts_jobs set phase='final' where id=$1",[j.id]);assert.equal((await commit()).rows[0].ok,true)
 assert.equal((await client.query("select count(*)::int n from std_project_assets where project_id=$1 and asset_type='audio'",[p.id])).rows[0].n,0)
}))
