const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');
test('Blender queue and atomic selection preserve ownership, versions and recordings',async t=>{
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create table std_projects(id uuid primary key,employee_email text,status text,submitted_at timestamptz,updated_at timestamptz default now(),project_payload jsonb default '{}');
 create table std_project_scenes(id uuid primary key,project_id uuid references std_projects,scene_number int,metadata jsonb default '{}',updated_at timestamptz default now());
 create table std_project_assets(id uuid primary key,project_id uuid,scene_id uuid,scene_number int,asset_type text,status text,file_name text,mime_type text,file_size bigint,metadata jsonb);
 `);
 await db.exec(fs.readFileSync(path.resolve(__dirname,'../../supabase/migrations/20261222231409_blender_scene_jobs.sql'),'utf8'));
 const p=randomUUID(),s=randomUUID(),sha='a'.repeat(64);
 await db.query(`insert into std_projects(id,employee_email,status,project_payload)values($1,'owner@test','draft','{"audio":"approved","subtitles":[1,2]}');`,[p]);
 await db.query(`insert into std_project_scenes(id,project_id,scene_number,metadata)values($1,$2,1,'{"keep":"direction","video_asset_id":"old"}')`,[s,p]);
 async function enqueue(director=false){const id=randomUUID();await db.query(`insert into std_blender_scene_jobs(id,project_id,scene_id,scene_number,owner_email,fingerprint,input)
 select $1::uuid,p.id,s.id,1,p.employee_email,$1::uuid::text,jsonb_build_object('project_updated_at',p.updated_at,'scene_updated_at',s.updated_at,'settings',jsonb_build_object('director',$4::boolean),
 'clock','{"frames":48,"fps":24}'::jsonb,'size','{"width":1280,"height":720}'::jsonb) from std_projects p join std_project_scenes s on s.project_id=p.id where p.id=$2 and s.id=$3`,[id,p,s,director]);return id}
 const complete=(j,r)=>db.query('select complete_std_blender_scene_job($1,$2,$3::jsonb)',[j.id,j.lease_token,JSON.stringify(r)]);
 const claim=async(d=false)=>(await db.query('select * from claim_std_blender_scene_job($1)',[d])).rows[0];
 const result=id=>({sha256:sha,full_decode_passed:true,storage_roundtrip_verified:true,generated_audio_used:false,frames:48,fps:24,width:1280,height:720,file_size:1000,gcs_bucket:'b',gcs_path:`std-projects/${p}/blender/${id}/${sha}.mp4`});
 await t.test('model-requiring jobs are not claimed by unverified workers',async()=>{const id=await enqueue(true);assert.equal(await claim(),undefined);const j=await claim(true);assert.equal(j.id,id);await db.query("update std_blender_scene_jobs set status='cancelled' where id=$1",[id]);await assert.rejects(complete(j,result(id)),/lease stopped/)});
 await t.test('malformed receipt cannot become a selectable asset',async()=>{const id=await enqueue(),j=await claim();await assert.rejects(complete(j,{...result(id),frames:49}),/Verified/);await assert.rejects(complete(j,{}),/Verified/);assert.equal((await db.query('select count(*)::int as n from std_project_assets')).rows[0].n,0);await db.query("update std_blender_scene_jobs set status='cancelled' where id=$1",[id])});
 await t.test('candidate is retained separately and owner review applies atomically',async()=>{
  const id=await enqueue(),j=await claim();await complete(j,result(id));
  assert.equal((await db.query('select asset_type from std_project_assets where id=$1',[id])).rows[0].asset_type,'other');
  await assert.rejects(db.query('select apply_std_blender_scene_job($1,$2,$3,now())',[id,'other@test',sha]),/review changed/);
  await db.query('select apply_std_blender_scene_job($1,$2,$3,(select updated_at from std_projects where id=$4))',[id,'owner@test',sha,p]);
  const scene=(await db.query('select metadata from std_project_scenes where id=$1',[s])).rows[0].metadata;
  assert.equal(scene.keep,'direction');assert.equal(scene.video_asset_id,id);assert.equal(scene.scene_video_version_history[0].previous_video_asset_id,'old');
  assert.deepEqual((await db.query('select project_payload from std_projects where id=$1',[p])).rows[0].project_payload,{audio:'approved',subtitles:[1,2]});
 });
 await t.test('scene edits fence late results without changing selection',async()=>{const id=await enqueue(),j=await claim();await db.query("update std_project_scenes set updated_at=updated_at+interval '1 second' where id=$1",[s]);await assert.rejects(complete(j,result(id)),/input changed/);assert.equal((await db.query('select count(*)::int as n from std_project_assets where id=$1',[id])).rows[0].n,0);await db.query("update std_blender_scene_jobs set status='cancelled' where id=$1",[id])});
 await t.test('private queue and RPC cannot be read or executed by browser roles',async()=>{for(const role of ['anon','authenticated']){const row=(await db.query("select has_table_privilege($1,'std_blender_scene_jobs','select') as read,has_function_privilege($1,'public.claim_std_blender_scene_job(boolean)','execute') as execute",[role])).rows[0];assert.deepEqual(row,{read:false,execute:false})}});
 await db.close();
});
