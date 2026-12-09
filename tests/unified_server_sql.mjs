// Actual PL/pgSQL against an isolated embedded Postgres, no remote connection.
import {PGlite} from '../.qa-runtime/node_modules/@electric-sql/pglite/dist/index.js'
import {readFileSync} from 'node:fs'
const db=new PGlite()
try{
 await db.exec('create role anon;create role authenticated;create role service_role bypassrls;')
 // Only queue contracts are exercised; scene rows are a trigger dependency.
 await db.exec('create table public.std_project_scenes(id uuid primary key, project_id uuid,scene_number integer,metadata jsonb);')
 for(const file of ['20261206131837_std_ai_chat_cloud_queue.sql','20261206145044_std_ai_chat_script_worker.sql','20261209220757_unified_execution_server.sql'])
  await db.exec(readFileSync(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'))
 await db.exec(readFileSync(new URL('./unified_server.sql',import.meta.url),'utf8'))
 console.log('PASS: isolated SQL owner/lease/attempt/capacity/cancellation/privilege tests')
}catch(e){console.error(JSON.stringify({error:e.message,code:e.code,detail:e.detail,where:e.where}));process.exitCode=1}
finally{await db.close()}
