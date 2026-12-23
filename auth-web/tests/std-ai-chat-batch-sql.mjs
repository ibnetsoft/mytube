import {PGlite} from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const db=new PGlite(),id='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222'
await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
CREATE TABLE std_ai_chat_messages(seq bigserial,role text,text text,request_id uuid,attempt int,created_at timestamptz DEFAULT now(),owner_email text);
CREATE TABLE std_ai_chat_requests(id uuid,poll_revision uuid,owner_email text,mode text,state text,parent_request_id uuid,created_at timestamptz DEFAULT now(),attempt int);
CREATE TABLE std_ai_chat_worker_owners(worker_id text,owner_email text,enabled boolean);
CREATE TABLE std_ai_chat_workers(id text,label text,heartbeat_at timestamptz,status text);
CREATE TABLE std_ai_chat_project_links(source_request_id uuid,project_id uuid,owner_email text);
CREATE TABLE std_ai_chat_image_links(request_id uuid,attempt int,project_id uuid,scene_number int,owner_email text);
CREATE FUNCTION std_execution_server_pair(p_owner text) RETURNS text LANGUAGE sql AS $$SELECT 'server-test'$$;
GRANT USAGE ON SCHEMA public TO service_role;GRANT SELECT ON ALL TABLES IN SCHEMA public TO service_role;`)
await db.exec(readFileSync('../supabase/migrations/20261223023905_chat_state_batch_reads.sql','utf8'))
await db.query(`INSERT INTO std_ai_chat_requests VALUES($1,$1,'owner@test','chat','completed',null,now(),2),($2,$2,'other@test','chat','queued',null,now(),1)`,[id,other])
await db.query(`INSERT INTO std_ai_chat_messages(role,text,request_id,attempt,owner_email) SELECT 'assistant','saved',$1,2,'owner@test' FROM generate_series(1,180)`,[id])
await db.query(`INSERT INTO std_ai_chat_messages(role,text,request_id,attempt,owner_email) VALUES('assistant','FOREIGN SECRET',$1,1,'other@test')`,[other])
await db.exec(`INSERT INTO std_ai_chat_worker_owners VALUES('server-test','owner@test',true),('server-foreign','other@test',true);
INSERT INTO std_ai_chat_workers VALUES('server-test','Own',now(),'running'),('server-foreign','Foreign',now(),'running');`)
await db.query(`INSERT INTO std_ai_chat_project_links VALUES($1,$1,'owner@test'),($2,$2,'other@test');`,[id,other])
await db.query(`INSERT INTO std_ai_chat_image_links VALUES($1,1,$1,1,'owner@test'),($1,2,$1,2,'owner@test'),($2,1,$2,1,'other@test')`,[id,other])
const head=async(before=null,after=null,ids=[])=> (await db.query('SELECT std_ai_chat_read_head($1,$2,$3,$4) value',['owner@test',before,after,ids])).rows[0].value
await db.exec('SET ROLE service_role')
const full=await head();assert.equal(full.messages.length,60);assert.equal(full.messages[0].seq,180);assert.equal(full.messages.at(-1).seq,121);assert.equal(full.history.length,1);assert.equal(full.active.length,0);assert.equal(full.workers.length,1);assert.equal(full.workers[0].id,'server-test');assert(!JSON.stringify(full).includes('FOREIGN'))
const page1=await head(null,60),page2=await head(null,120);assert.deepEqual(page1.messages.map(m=>m.seq),Array.from({length:60},(_,i)=>i+61));assert.equal(page2.messages[0].seq,121)
assert.equal((await head(121)).messages[0].seq,120);assert.equal((await head(null,null,[other])).history.length,1)
const links=(await db.query('SELECT std_ai_chat_read_links($1,$2,$2) value',['owner@test',[id,other]])).rows[0].value
assert.equal(links.projects.length,1);assert.equal(links.images.length,1);assert.equal(links.images[0].attempt,2)
await assert.rejects(()=>head(null,null,Array(101).fill(id)),/Invalid chat read/)
await db.exec('RESET ROLE;SET ROLE anon');await assert.rejects(()=>head(),/permission denied/)
await db.exec('RESET ROLE;SET ROLE authenticated');await assert.rejects(()=>db.query('SELECT std_ai_chat_read_links($1,$2,$2)',['owner@test',[id]]),/permission denied/)
await db.close();console.log('PASS batched SQL: private service role, owner isolation, bounded paging, cursor gap recovery, latest attempts and denied public execution')
