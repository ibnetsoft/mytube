// One-time, idempotent migration. Retains the local archive unchanged.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict')
const runtime=require('./std_web_runtime.cjs'),db=runtime.load('supabaseAdmin').supabaseAdmin
const archive=process.argv[2];if(!archive)throw Error('Pass the existing local conversation.json path')
const old=JSON.parse(fs.readFileSync(archive,'utf8').replace(/^\uFEFF/,''))
const publicData=v=>Array.isArray(v)?v.map(publicData):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([k])=>!k.startsWith('_')).map(([k,x])=>[k,publicData(x)])):v
const uuid=text=>{const h=crypto.createHash('sha256').update(text).digest('hex');return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32)}
const iso=seconds=>new Date((seconds||Date.now()/1000)*1000).toISOString()
async function ck(q){const r=await q.abortSignal(AbortSignal.timeout(20000));if(r.error)throw Error(r.error.message);return r.data}
;(async()=>{
 const projectIds=[...new Set(Object.values(old.tasks||{}).map(t=>t.context?.project_id).filter(Boolean))]
 assert(projectIds.length>0&&projectIds.length<=50,'A bounded, scene-bound ownership source is required')
 const projects=await ck(db.from('std_projects').select('id,employee_email').in('id',projectIds))
 const owners=[...new Set(projects.map(p=>p.employee_email.toLowerCase()))]
 assert.equal(owners.length,1,'Mixed-owner archives require separate per-owner migration')
 const owner=owners[0],known=new Set(projects.map(p=>p.id))
 await ck(db.from('std_ai_chat_threads').upsert({owner_email:owner},{onConflict:'owner_email',ignoreDuplicates:true}))
 const thread=await ck(db.from('std_ai_chat_threads').select('id').eq('owner_email',owner).single())
 const groups=new Map(),messages=[];let current=null
 for(const [index,m] of (old.messages||[]).entries()){
  let id=m.request_id&&/^[a-f0-9-]{36}$/i.test(m.request_id)?m.request_id:null
  if(m.role==='user')current=id||uuid('local-chat-archive-user-'+index+'-'+m.text)
  id=id||current;if(!id)continue
  if(!groups.has(id))groups.set(id,{id,messages:[],context:known.has(m.context?.project_id)?m.context:null})
  const group=groups.get(id);group.messages.push(m)
  messages.push({m,id,index})
 }
 for(const task of Object.values(old.tasks||{})){
  assert(known.has(task.context?.project_id),'Unverified project ownership in archive')
  if(!groups.has(task.id))groups.set(task.id,{id:task.id,messages:[],context:task.context})
 }
 let imported=0
 for(const [id,group] of groups){
  const original=old.tasks?.[id],user=group.messages.find(m=>m.role==='user'),reply=group.messages.filter(m=>m.role==='assistant').at(-1)
  const task=original?structuredClone(original):{id,context:group.context,message:user?.text||'',mode:'chat',attempt:1,state:reply?'completed':'interrupted',detail:'이전 로컬 대화 기록',created_at:user?.at||reply?.at,updated_at:reply?.at||user?.at,reply:reply?.text||'',timeline:[],_execution_stopped:true}
  if(['queued','checking','working','reviewing','awaiting_result','cancelling'].includes(task.state))throw Error('Stop or settle active local work before migration')
  task.mode=original?'scene_edit':'chat'
  const row={id,thread_id:thread.id,owner_email:owner,mode:task.mode,message:task.message||user?.text||'',context:task.context||null,receipt:task.receipt||null,state:task.state==='history'?'interrupted':task.state,
   attempt:task.attempt||1,runtime:{thread_id:null,tasks:{[id]:task},messages:[],state:'idle',error:'',_console_root:path.resolve(path.dirname(archive),'..')},progress:publicData(task),created_at:iso(task.created_at),updated_at:iso(task.updated_at)}
  const prior=await ck(db.from('std_ai_chat_requests').select('id,owner_email').eq('id',id).maybeSingle())
  if(prior){assert.equal(prior.owner_email,owner);continue}
  await ck(db.from('std_ai_chat_requests').insert(row));imported++
 }
 let messageCount=0
 for(const {m,id} of messages){
  const attempt=m.role==='user'?1:m.attempt||1
  const prior=await ck(db.from('std_ai_chat_messages').select('seq').eq('request_id',id).eq('role',m.role).eq('attempt',attempt).maybeSingle())
  if(!prior){await ck(db.from('std_ai_chat_messages').insert({thread_id:thread.id,owner_email:owner,request_id:id,role:m.role,text:m.text,attempt,created_at:iso(m.at)}));messageCount++}
 }
 console.log(JSON.stringify({migrated_requests:imported,migrated_messages:messageCount,thread_id:thread.id,local_archive_preserved:true}))
})().catch(e=>{console.error(e.message);process.exitCode=1})
