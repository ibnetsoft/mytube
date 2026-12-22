import {PGlite} from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
const db=new PGlite()
await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE authenticator; CREATE ROLE supabase_realtime_admin;
CREATE SCHEMA realtime; CREATE SCHEMA air_internal;
CREATE TABLE realtime.messages(topic text,extension text DEFAULT 'broadcast',private boolean DEFAULT true,event text,payload jsonb);
GRANT USAGE ON SCHEMA realtime TO anon; GRANT SELECT,INSERT ON realtime.messages TO anon;
ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION realtime.topic() RETURNS text LANGUAGE sql AS $$SELECT current_setting('realtime.topic',true)$$;
CREATE FUNCTION realtime.send(payload jsonb,event text,topic text,private boolean) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$INSERT INTO realtime.messages(topic,event,payload,private) VALUES($3,$2,$1,$4)$$;
CREATE TABLE std_ai_chat_requests(id uuid PRIMARY KEY,owner_email text,state text,progress jsonb,context jsonb,receipt jsonb,attempt int,mode text,reply_locale text,parent_request_id uuid,cancel_requested boolean,lease_expires_at timestamptz);
CREATE TABLE std_ai_chat_messages(seq bigserial PRIMARY KEY,owner_email text,request_id uuid,text text);
CREATE TABLE std_ai_chat_project_links(owner_email text,source_request_id uuid,project_id uuid);
CREATE TABLE std_ai_chat_image_links(owner_email text,request_id uuid,project_id uuid);
CREATE TABLE std_ai_chat_worker_owners(owner_email text,worker_id text,enabled boolean);
CREATE TABLE std_ai_chat_production_runs(owner_email text,state text);
CREATE TABLE std_ai_chat_workers(id text,heartbeat_at timestamptz,status text);`)
await db.exec(readFileSync('../supabase/migrations/20261222231314_chat_private_broadcast.sql','utf8'))
const owner='owner@example.invalid',other='other@example.invalid',id='11111111-1111-4111-8111-111111111111'
const topic=o=>'air-chat:v1:'+createHash('sha256').update(o).digest('hex')
await db.query(`INSERT INTO std_ai_chat_requests(id,owner_email,state,progress) VALUES($1,$2,'queued',$3)`,[id,owner,{result:'secret script '.repeat(10000)}])
let events=(await db.query('SELECT * FROM realtime.messages')).rows
assert.equal(events.length,1);assert.equal(events[0].topic,topic(owner));assert.equal(events[0].private,true)
assert.deepEqual(events[0].payload,{kind:'changed',request_id:id});assert(JSON.stringify(events[0]).length<300)
await db.exec('TRUNCATE realtime.messages')
await db.query('UPDATE std_ai_chat_requests SET lease_expires_at=now() WHERE id=$1',[id])
assert.equal((await db.query('SELECT count(*)::int n FROM realtime.messages')).rows[0].n,0)
await db.query(`UPDATE std_ai_chat_requests SET state='cancelled' WHERE id=$1`,[id])
await db.exec('BEGIN');await db.query(`INSERT INTO std_ai_chat_messages(owner_email,request_id,text) VALUES($1,$2,'rolled back')`,[owner,id]);await db.exec('ROLLBACK')
assert.equal((await db.query('SELECT count(*)::int n FROM realtime.messages')).rows[0].n,1)
await db.query(`INSERT INTO std_ai_chat_messages(owner_email,request_id,text) VALUES($1,$2,'same seq old')`,[owner,id])
await db.exec(`UPDATE std_ai_chat_messages SET text='same seq edited'`)
await db.query('INSERT INTO std_ai_chat_project_links VALUES($1,$2,$2)',[owner,id])
await db.query('INSERT INTO std_ai_chat_image_links VALUES($1,$2,$2)',[owner,id])
await db.query(`INSERT INTO std_ai_chat_worker_owners VALUES($1,'server-test',true)`,[owner])
await db.exec(`INSERT INTO std_ai_chat_workers VALUES('server-test',now(),'running')`)
await db.query(`INSERT INTO std_ai_chat_production_runs VALUES($1,'running')`,[owner])
assert.deepEqual((await db.query('SELECT payload FROM realtime.messages ORDER BY ctid DESC LIMIT 1')).rows[0].payload,{kind:'changed',request_id:null})
events=(await db.query('SELECT * FROM realtime.messages')).rows
assert(events.some(e=>e.payload.kind==='worker'&&e.payload.id==='server-test'))
assert(events.every(e=>e.topic===topic(owner)&&!JSON.stringify(e).includes('secret script')))
await db.query(`SELECT set_config('request.jwt.claims',$1,false),set_config('realtime.topic',$2,false)`,[JSON.stringify({purpose:'air_chat_realtime/v1',chat_topic:topic(owner)}),topic(owner)])
await db.exec('SET ROLE anon')
assert((await db.query('SELECT count(*)::int n FROM realtime.messages')).rows[0].n>0)
await assert.rejects(()=>db.exec(`INSERT INTO realtime.messages(topic) VALUES('forged')`),/row-level security/)
await db.query(`SELECT set_config('realtime.topic',$1,false)`,[topic(other)])
assert.equal((await db.query('SELECT count(*)::int n FROM realtime.messages')).rows[0].n,0)
await db.exec('RESET ROLE')
assert.equal((await db.query(`SELECT has_function_privilege('anon','air_internal.chat_broadcast_change()','EXECUTE') allowed`)).rows[0].allowed,false)
await db.query(`SELECT set_config('request.jwt.claims','{}',false),set_config('realtime.topic',$1,false)`,[topic(owner)])
await db.exec('SET ROLE anon');assert.equal((await db.query('SELECT count(*)::int n FROM realtime.messages')).rows[0].n,0);await db.exec('RESET ROLE')
await db.close();console.log('PASS private owner RLS, receive-only role, small payloads, lease silence, rollback, edited replies, cancellation, links and worker events')
