const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),load=require('./load-ts-module.cjs')
function moduleWith(file,dependencies){const out={},code=ts.transpileModule(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText;new Function('exports','require',code)(out,id=>{if(id in dependencies)return dependencies[id];return require(id)});return out}
const settings={contract:'foreign_shorts/v1',source_url:'https://youtu.be/abcdefghijk',language:'ja',target_seconds:45,video_count:1,framing:'contain',original_audio:'mute',publish:'save_only'}
test('owner-scoped start, duplicate recovery, listing and control use the separate store',async()=>{
 const queries=[],responses=[{data:{id:'profile'}},{data:{id:'6fcc0f62-cc2d-4bee-a0fd-539fa9b889b4'}},{data:[]},{data:[]},{data:true}]
 const db={from(table){const q={table};queries.push(q);const builder={then(resolve){return Promise.resolve(responses.shift()).then(resolve)}};for(const method of ['select','insert','eq','order','limit','abortSignal','or'])builder[method]=(...args)=>{(q[method]??=[]).push(args);return builder};builder.single=builder.maybeSingle=async()=>responses.shift();return builder},rpc(name,args){queries.push({rpc:name,args});return Promise.resolve(responses.shift())}}
 const lib=moduleWith('lib/stdForeignShorts.ts',{'./supabaseAdmin':{supabaseAdmin:db},'./foreignShorts':load('lib/foreignShorts.ts')})
 await lib.foreignShortsAction('owner@example.invalid',{id:'6fcc0f62-cc2d-4bee-a0fd-539fa9b889b4',confirmed:true,settings})
 assert.equal(queries[1].table,'std_foreign_shorts_jobs');assert.equal(queries[1].insert[0][0].owner_email,'owner@example.invalid');assert.equal(queries[1].insert[0][0].settings.source_kind,'video')
 await lib.foreignShortsJobs('owner@example.invalid');assert(queries[2].eq.some(a=>a[0]==='owner_email'&&a[1]==='owner@example.invalid'))
 await lib.foreignShortsAction('owner@example.invalid',{id:'6fcc0f62-cc2d-4bee-a0fd-539fa9b889b4',action:'cancel',expected_revision:1});assert.equal(queries[4].args.p_owner,'owner@example.invalid')
 await assert.rejects(()=>lib.foreignShortsAction('owner@example.invalid',{id:'6fcc0f62-cc2d-4bee-a0fd-539fa9b889b4',settings}))
 assert(!queries.some(q=>/shopping/.test(q.table||q.rpc)))
})
test('HTTP authentication runs before body processing; chunked oversize bodies never start work',async()=>{
 let signedIn=false,calls=0
 const route=moduleWith('app/api/std/foreign-shorts/route.ts',{'next/server':{NextResponse:{json:(value,init)=>new Response(JSON.stringify(value),init)}},'@/lib/stdWeb':{requireStdUser:async()=>signedIn?{ok:true,requester:{email:'OWNER@EXAMPLE.INVALID'}}:{ok:false,response:new Response('',{status:401})}},'@/lib/stdForeignShorts':{foreignShortsJobs:async owner=>{assert.equal(owner,'owner@example.invalid');calls++;return {items:[]}},foreignShortsAction:async()=>{calls++;return {id:'x'}}}})
 assert.equal((await route.POST(new Request('https://fixture/api/std/foreign-shorts',{method:'POST',body:'{}'}))).status,401);assert.equal(calls,0)
 signedIn=true
 assert.equal((await route.GET(new Request('https://fixture/api/std/foreign-shorts'))).status,200)
 const oversized=new Request('https://fixture/api/std/foreign-shorts',{method:'POST',body:new ReadableStream({start(c){c.enqueue(new Uint8Array(8193));c.close()}}),duplex:'half'})
 assert.equal((await route.POST(oversized)).status,400);assert.equal(calls,1)
})
test('foreign voice synthesis checks lease, cancellation, owner and project on each call',async()=>{
 let job={state:'running',cancel_requested:false,lease_token:'lease',lease_until:new Date(Date.now()+60000).toISOString()},item={project_id:'project'},calls=[]
 const db={from(table){const q={table,filters:[]};calls.push(q);const b={select:()=>b,eq:(...a)=>{q.filters.push(a);return b},maybeSingle:async()=>({data:table.endsWith('_jobs')?job:item})};return b}}
 const guard=moduleWith('lib/stdAiChatTtsGuard.ts',{'./supabaseAdmin':{supabaseAdmin:db}})
 await guard.assertChatTtsActive({},'owner','project');assert.equal(calls.length,0)
 const body={foreign_shorts_job:'job',foreign_shorts_lease:'lease'}
 await guard.assertChatTtsActive(body,'owner','project');assert(calls[0].filters.some(a=>a[0]==='owner_email'&&a[1]==='owner'));assert(calls[1].filters.some(a=>a[0]==='project_id'&&a[1]==='project'))
 job={...job,cancel_requested:true};await assert.rejects(()=>guard.assertChatTtsActive(body,'owner','project'))
 job={...job,cancel_requested:false,lease_token:'replaced'};await assert.rejects(()=>guard.assertChatTtsActive(body,'owner','project'))
})
test('preview signing and channel lookup preserve ownership and hide storage fields in job history',async()=>{
 const id='6fcc0f62-cc2d-4bee-a0fd-539fa9b889b4',checksum='a'.repeat(64),channel='UCabcdefghijklmnopqrstuv',queries=[]
 const artifact={sha256:checksum,gcs_path:'private/object.mp4',gcs_bucket:'private',duration:3,width:1080,height:1080}
 const db={from(table){const q={table,filters:[]};queries.push(q);const b={select:()=>b,eq:(...a)=>{q.filters.push(a);return b},order:()=>b,limit:()=>b,abortSignal:()=>b,in:(...a)=>{q.in=a;return b},maybeSingle:async()=>({data:q.filters.some(f=>f[0]==='owner_email'&&f[1]==='owner')?{artifacts:[artifact]}:null}),then(resolve){return Promise.resolve({data:table.endsWith('_jobs')?[{id,artifacts:[artifact],recommendation:{channel_id:channel}}]:q.in?[{channel_id:channel,language:'ja',style:{template_id:'scenic'}}]:[]}).then(resolve)}};return b}}
 const lib=moduleWith('lib/stdForeignShorts.ts',{'./supabaseAdmin':{supabaseAdmin:db},'./foreignShorts':load('lib/foreignShorts.ts'),'./gcsStorage':{createGcsSignedReadUrl:async v=>{assert.equal(v.objectPath,'private/object.mp4');return 'https://storage.googleapis.com/fixture/signed'}}})
 assert.equal(await lib.foreignPreviewUrl('owner',id,checksum),'https://storage.googleapis.com/fixture/signed')
 await assert.rejects(()=>lib.foreignPreviewUrl('other',id,checksum));await assert.rejects(()=>lib.foreignPreviewUrl('owner',id,'bad'))
 const history=await lib.foreignShortsJobs('owner');assert(!JSON.stringify(history.items).includes('private/object.mp4'));assert(!JSON.stringify(history.items).includes('gcs_bucket'));assert.equal(history.channel_styles[0].channel_id,channel)
 assert(queries.every(q=>q.filters.some(f=>f[0]==='owner_email')))
})
test('analysis starts without generating a script; preview requires the same owned completed snapshot',async()=>{
 const source=load('lib/foreignShorts.ts'),id='6fcc0f62-cc2d-4bee-a0fd-539fa9b889b4',queries=[];let parent=null
 const db={from(table){const q={table,filters:[]};queries.push(q);const b={select:()=>b,eq:(...a)=>{q.filters.push(a);return b},insert:v=>{q.value=v;return b},single:async()=>({data:{id}}),maybeSingle:async()=>({data:table==='profiles'?{id:'profile'}:parent})};return b}}
 const lib=moduleWith('lib/stdForeignShorts.ts',{'./supabaseAdmin':{supabaseAdmin:db},'./foreignShorts':source})
 await lib.foreignShortsAction('owner',{id,action:'analyze',settings:{...settings}})
 const queued=queries.find(q=>q.value);assert.equal(queued.value.phase,'analysis');assert.equal(queued.value.settings.source_snapshot_id,null)
 const previewSettings={...settings,...source.templateStyle('asmr_process'),contract:'foreign_shorts/v2',source_snapshot_id:id}
 await assert.rejects(()=>lib.foreignShortsAction('owner',{id,action:'preview',confirmed:true,settings:previewSettings}),/분석/)
 parent={phase:'analysis',state:'completed',settings:source.foreignShortsSettings(queued.value.settings)}
 await lib.foreignShortsAction('owner',{id,action:'preview',confirmed:true,settings:previewSettings})
 assert.equal(queries.filter(q=>q.value).at(-1).value.phase,'preview');assert(queries.some(q=>q.table==='std_foreign_shorts_jobs'&&q.filters.some(f=>f[0]==='owner_email'&&f[1]==='owner')))
 await assert.rejects(()=>lib.foreignShortsAction('owner',{id,action:'preview',confirmed:true,settings:{...previewSettings,language:'ko'}}),/분석/)
})
