// Bridge integration with isolated DB/storage/provider fixtures: no paid generation.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{createHash}=require('node:crypto'),ts=require('typescript')
const sha=b=>createHash('sha256').update(b).digest('hex')
function load(deps){const out={},code=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../lib/stdForeignShortsMedia.ts'),'utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText;new Function('exports','require',code)(out,id=>id in deps?deps[id]:require(id));return out}
test('register, selected narration reuse and final storage preserve source, owner and web revisions',async()=>{
 const job={id:'job',owner_email:'fixture@example.invalid',state:'running',lease_token:'lease',lease_until:new Date(Date.now()+60000).toISOString(),settings:{language:'ja',target_seconds:30},sources:[{id:'abcdefghijk'}]}
 const audio=Buffer.from('selected recording fixture'),files=new Map([['audio.mp3',audio]]),assets=new Map(),calls=[]
 let item,project,scenes,generations=0
 const db={from(table){let filters=[];const b={then(resolve){let data=table.endsWith('_jobs')?job:table.endsWith('_items')?item:table==='std_projects'?project:table==='std_project_scenes'?scenes:assets.get(filters.find(f=>f[0]==='id')?.[1]);return Promise.resolve({data}).then(resolve)}};for(const name of ['select','order','limit','in'])b[name]=()=>b;b.eq=(...a)=>{filters.push(a);return b};b.single=b.maybeSingle=()=>b;return b},async rpc(name,args){calls.push({name,args});if(name.endsWith('_register')){const doc=args.p_document;item={project_id:'project',plan:doc,script_hash:sha(doc.script),source_hash:args.p_source_hash};project={id:'project',title:doc.title,user_id:'profile',employee_email:job.owner_email,status:'in_progress',updated_at:'revision1',project_payload:structuredClone(doc),progress_payload:{}};scenes=doc.structure.scenes.map(s=>({...s,metadata:s}));return {data:project.id}}
 assert(name.endsWith('_commit'));assert.equal(args.p_project_revision,project.updated_at);assert.equal(args.p_asset.metadata.audio_sha256,sha(audio));assert.equal(args.p_asset.metadata.source_sha256,item.source_hash);assets.set(args.p_asset.id,args.p_asset);item.final_asset_id=args.p_asset.id;return {data:true}}}
 const lib=load({'./supabaseAdmin':{supabaseAdmin:db},'./stdTtsGenerate':{async runTts(body,auth,p,finalize){generations++;assert.equal(auth.requester.email,job.owner_email);assert.equal(body.spoken_gap_seconds,.17);assert.equal(body.foreign_shorts_lease,'lease');assert.equal(finalize,true);assert.equal(body.speed,1);const asset={id:'audio',metadata:{sha256:sha(audio),gcs_path:'audio.mp3',gcs_bucket:'fixture',subtitle_timeline:item.plan.subtitles.map(s=>({text:s.text,start:0,end:3}))}};assets.set('audio',asset);project.progress_payload.tts_asset_id='audio';project.updated_at='revision2';return new Response(JSON.stringify({asset}))}},'./gcsStorage':{async downloadGcsObject(v){return files.get(v.objectPath)},async uploadGcsBuffer(v){files.set(v.objectPath,v.data);return {bucket:'fixture',path:v.objectPath}},async createGcsSignedReadUrl(){return 'https://storage.googleapis.com/fixture/audio.mp3'}},'./stdShoppingMedia':{shoppingMp4Info:()=>({duration_seconds:3})}})
 const base={job_id:'job',lease_token:'lease',video_id:'abcdefghijk'},sourceHash='b'.repeat(64)
 await lib.foreignShortsMedia({...base,action:'register',source_sha256:sourceHash,source_duration:8,plan:{title:'技術的な確認',quality_notes:[],scenes:[{source_start:0,source_end:8,text:'これは動作の確認です。',reason:'fixture',event:'fixture'}]}})
 assert.equal(project.project_payload.structure.output_format.aspect_ratio,'9:16')
 const voice=await lib.foreignShortsMedia({...base,action:'voice'});assert.equal(voice.audio_sha256,sha(audio));await lib.foreignShortsMedia({...base,action:'voice'});assert.equal(generations,1)
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'foreign-media-fixture-')),file=path.join(dir,'final.mp4'),bytes=Buffer.alloc(512,3);fs.writeFileSync(file,bytes)
 try{
  const receipt={file,sha256:sha(bytes),source_sha256:sourceHash,script_sha256:item.script_hash,audio_sha256:sha(audio),duration:3,full_decode_passed:true,audio_preserved:true,source_ranges:[],quality_notes:['fixture']}
  project.project_payload.render_settings.subtitle_pos_y=99
  await assert.rejects(()=>lib.foreignShortsMedia({...base,action:'finish',receipt}),/배치/)
  project.project_payload.render_settings=structuredClone(item.plan.render_settings)
  const result=await lib.foreignShortsMedia({...base,action:'finish',receipt});assert.equal(result.project_id,'project');assert.equal(result.quality_notes[0],'fixture');assert.equal(files.size,2)
  await lib.foreignShortsMedia({...base,action:'finish',receipt});assert.equal(calls.filter(c=>c.name.endsWith('_commit')).length,1)
  job.cancel_requested=true;await assert.rejects(()=>lib.foreignShortsMedia({...base,action:'voice'}),/취소/)
 }finally{fs.unlinkSync(file);fs.rmdirSync(dir)}
})
