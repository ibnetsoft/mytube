import {PGlite} from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const db=new PGlite()
await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE TABLE std_ai_chat_requests(id uuid PRIMARY KEY,owner_email text,progress jsonb,updated_at timestamptz); INSERT INTO std_ai_chat_requests VALUES(gen_random_uuid(),'owner','{}',now());`)
await db.exec(readFileSync('../supabase/migrations/20261222222727_chat_poll_revision.sql','utf8'))
const before=(await db.query('SELECT * FROM std_ai_chat_requests')).rows[0]
await db.exec(`UPDATE std_ai_chat_requests SET progress='{"changed":true}'`)
const after=(await db.query('SELECT * FROM std_ai_chat_requests')).rows[0]
assert.notEqual(before.poll_revision,after.poll_revision)
assert.equal(before.updated_at.getTime(),after.updated_at.getTime())
await db.exec(`BEGIN; UPDATE std_ai_chat_requests SET progress='{}'; ROLLBACK;`)
assert.equal((await db.query('SELECT poll_revision FROM std_ai_chat_requests')).rows[0].poll_revision,after.poll_revision)
assert.equal((await db.query(`SELECT has_function_privilege('anon','air_internal.chat_poll_revision()','EXECUTE') AS allowed`)).rows[0].allowed,false)
await db.close();console.log('PASS revision changes atomically on writes, timestamps preserved, rollback and function privileges verified')
