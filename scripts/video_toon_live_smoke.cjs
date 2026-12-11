// Private owner-scoped integration fixture; synthetic art/audio, no publishing.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),http=require('node:http')
const rt=require('./std_web_runtime.cjs'),db=rt.load('supabaseAdmin').supabaseAdmin
const directory=path.join(rt.root,'output/video-toon-verification-v2'),privateFile=path.join(rt.root,'.codex-temp/video-toon-live.json'),base=process.env.STD_VIDEO_TOON_SMOKE_ORIGIN||'http://127.0.0.1:3221'
if(!['http://127.0.0.1:3221','https://studio.airing.work'].includes(base))throw Error('Unknown verification origin')
const check=async q=>{const r=await q;if(r.error)throw Error(r.error.message);return r.data}
async function setup(){
 const snap=JSON.parse(fs.readFileSync(path.join(directory,'frozen.json'),'utf8')),rows=snap.subtitles.map((r,i)=>({...r,id:crypto.randomUUID(),voice_id:'technical-signal',subtitle_index:i})),email=`video-toon-qa-${crypto.randomUUID()}@example.invalid`
 rows.at(-1).end=6 // Preserve the six-second technical recording, including its silent tail.
 const auth=await db.auth.admin.createUser({email,password:crypto.randomBytes(32).toString('hex'),email_confirm:true,user_metadata:{full_name:'영상툰 기술 검증'}});if(auth.error)throw auth.error
 const user=auth.data.user;await check(db.from('profiles').upsert({id:user.id,email,full_name:'영상툰 기술 검증'},{onConflict:'id'}))
 const projectId=crypto.randomUUID(),audioId=crypto.randomUUID();let project={id:projectId,user_id:user.id,employee_email:email,status:'in_progress',title:'[기술 검증 전용] 영상툰 연기·메신저',language:'ko',project_payload:{script:rows.map(r=>r.text).join('\n'),subtitles:rows,tts_speed:1,subtitle_source_audio_id:audioId,lipsync:{enabled:false},structure:{scenes:[{scene_number:1,scene_title:'기술 검증',scene_text:'합성 도형과 신호를 이용한 영상툰 기능 검증'}]},render_settings:{output_format:{version:1,mode:'longform',aspect_ratio:'16:9'},subtitles_enabled:true}},progress_payload:{tts_asset_id:audioId}}
 project=await check(db.from('std_projects').insert(project).select('*').single())
 await check(db.from('std_project_scenes').insert({project_id:projectId,scene_number:1,scene_title:'기술 검증',scene_text:'합성 도형·신호 검증',image_prompt:'Technical fixture only; not production artwork.',metadata:{cut_id:'qa-video-toon-1'}}))
 const bytes=fs.readFileSync(path.join(directory,'input/voice.wav')),sha256=crypto.createHash('sha256').update(bytes).digest('hex'),stored=await rt.load('gcsStorage').uploadGcsBuffer({objectPath:`std-projects/${projectId}/qa/voice.wav`,data:bytes,contentType:'audio/wav'})
 await check(db.from('std_project_assets').insert({id:audioId,project_id:projectId,asset_type:'audio',status:'uploaded',file_name:'technical-signal.wav',mime_type:'audio/wav',file_size:bytes.length,metadata:{test_only:true,audio_role:'narration',storage_provider:'gcs',gcs_bucket:stored.bucket,gcs_path:stored.path,sha256,tts_speed:1,duration_seconds:6,subtitle_timeline:rows,content_identity:rt.load('stdContentIdentity').assetContentIdentity(project,{type:'audio',timeline:rows})}}))
 const link=await db.auth.admin.generateLink({type:'magiclink',email});if(link.error)throw link.error
 // Keep the privileged fixture client separate from the owner's browser session.
 const {createClient}=require(path.join(rt.web,'node_modules/@supabase/supabase-js'))
 const sessionClient=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
 const verified=await sessionClient.auth.verifyOtp({token_hash:link.data.properties.hashed_token,type:'magiclink'});if(verified.error)throw verified.error
 const token=verified.data.session.access_token,headers={Authorization:'Bearer '+token},api=`/api/std/projects/${projectId}/video-toon`
 const request=async(body)=>{const r=await fetch(base+api+'?scene=1',{headers:{...headers,'Content-Type':'application/json'},...(body?{method:'POST',body:JSON.stringify(body)}:{})});const d=await r.json();if(!r.ok)throw Error(`${r.status}: ${d.error}`);return d}
 fs.mkdirSync(path.dirname(privateFile),{recursive:true});fs.writeFileSync(privateFile,JSON.stringify({projectId,userId:user.id,token,project},null,2))
 const denied=await fetch(base+api,{headers:{Authorization:'Bearer invalid'}});if(denied.status!==401)throw Error('Invalid session accepted')
 const ids={};const ordered=[...snap.scenes[0].video_toon.assets.filter(a=>['background','pose'].includes(a.role)),...snap.scenes[0].video_toon.assets.filter(a=>!['background','pose'].includes(a.role))]
 for(const a of ordered){const form=new FormData();for(const [k,v] of Object.entries({expected_updated_at:project.updated_at,role:a.role,character:a.character,expression:a.id==='happy'?'happy':'neutral',view:a.view,pose_asset_id:ids[a.pose_asset_id]||'',observations:'검증용 합성 도형 PNG의 실제 픽셀·투명 경계를 확인함. 작품 해부학 승인이 아님.',reviewed:'true',clean_underlay:String(a.clean_underlay===true),pivot_x:String(a.pivot?.[0]??.5),pivot_y:String(a.pivot?.[1]??.5)}))form.set(k,v);form.set('file',new File([fs.readFileSync(path.join(directory,'input',a.id+'.png'))],a.id+'.png',{type:'image/png'}));const r=await fetch(base+api,{method:'POST',headers,body:form}),d=await r.json();if(!r.ok)throw Error('Asset '+a.id+': '+d.error);ids[a.id]=d.asset.id}
 const scene=structuredClone(snap.scenes[0].video_toon.scene);scene.background_asset_id=ids[scene.background_asset_id];for(const a of scene.actors){a.pose_asset_id=ids[a.pose_asset_id];for(const c of a.cues){c.pose_asset_id=ids[c.pose_asset_id];if(c.gesture_asset_id)c.gesture_asset_id=ids[c.gesture_asset_id]}}
 const draft={contract:'video_toon/v1',enabled:true,scenes:{1:scene}},saved=await request({expected_updated_at:project.updated_at,draft}),readback=await request()
 require('node:assert/strict').deepEqual(readback.draft,draft)
 if(!readback.preview)throw Error('Recorded preview did not read back: '+readback.preview_error)
 const clash=await fetch(base+api,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({expected_updated_at:project.updated_at,draft})});if(clash.status!==409)throw Error('Stale save accepted')
 project=await check(db.from('std_projects').select('*').eq('id',projectId).single())
 fs.writeFileSync(privateFile,JSON.stringify({projectId,userId:user.id,token,project,ids},null,2))
 const report={test_only:true,project_id:projectId,assets:Object.keys(ids).length,authenticated_api:true,invalid_session_rejected:true,stale_version_rejected:true,db_readback:true,recorded_preview:readback.preview.contract,original_audio_sha256:sha256,updated_at:saved.updated_at}
 fs.writeFileSync(path.join(directory,'live-verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report))
}
async function serve(){
 const config=JSON.parse(fs.readFileSync(privateFile,'utf8')),esbuild=require(path.join(rt.web,'node_modules/esbuild'))
 const source=`import React,{useState} from 'react';import{createRoot}from'react-dom/client';import Studio from './components/StdVideoToonStudio';const c=window.__TOON_QA__;const headers={Authorization:'Bearer '+c.token};function App(){const[p,setP]=useState(c.project);return <main><h1>영상툰 기능 검증</h1><p>검증 전용 합성 도형·신호입니다. 사용자 작품은 변경하지 않습니다.</p><Studio project={p} headers={headers} onSaved={async()=>{const r=await fetch('/api/std/projects/'+p.id,{headers});if(r.ok)setP((await r.json()).project)}}/></main>}createRoot(document.getElementById('root')).render(<App/>);`
 const bundle=await esbuild.build({stdin:{contents:source,loader:'tsx',resolveDir:rt.web},bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',tsconfig:path.join(rt.web,'tsconfig.json')})
 const server=http.createServer((req,res)=>{res.setHeader('Cache-Control','no-store');if(req.url.startsWith('/api/')){const transport=base.startsWith('https:')?require('node:https'):http,proxy=transport.request(base+req.url,{method:req.method,headers:{...req.headers,host:new URL(base).host}},up=>{res.writeHead(up.statusCode,up.headers);up.pipe(res)});proxy.on('error',()=>{res.writeHead(502);res.end('API unavailable')});req.pipe(proxy);return}if(req.url==='/app.js'){res.setHeader('Content-Type','application/javascript');res.end(bundle.outputFiles[0].contents);return}res.setHeader('Content-Type','text/html;charset=utf-8');res.end(`<!doctype html><html lang="ko"><meta charset="utf-8"><title>영상툰 기능 검증</title><style>body{background:#101722;color:white;font:16px sans-serif;margin:30px}main{max-width:1100px;margin:auto}details,fieldset{padding:18px;border:1px solid #3a7690;margin:14px 0}button,select,input,textarea{padding:9px;margin:5px;background:#193049;color:white;border:1px solid #53718c}canvas{display:block;width:100%;max-height:480px;object-fit:contain}img{max-height:220px;max-width:100%}p{line-height:1.6}label{margin-right:12px}summary{cursor:pointer}</style><div id="root"></div><script>window.__TOON_QA__=${JSON.stringify({project:config.project,token:config.token})}</script><script src="/app.js"></script></html>`)})
 server.listen(3222,'127.0.0.1',()=>console.log('Private video-toon UI fixture: http://127.0.0.1:3222'))
}
async function verify(){
 const f=JSON.parse(fs.readFileSync(privateFile,'utf8')),headers={Authorization:'Bearer '+f.token},api=`/api/std/projects/${f.projectId}/video-toon?scene=1`,r=await fetch(base+api,{headers}),data=await r.json();if(!r.ok)throw Error(data.error)
 const project=await check(db.from('std_projects').select('*').eq('id',f.projectId).single())
 require('node:assert/strict').deepEqual(project.project_payload.render_settings.video_toon,data.draft)
 if(!data.preview||data.preview_error)throw Error(data.preview_error||'Missing recorded preview')
 const first=data.assets[0],blob=await fetch(base+`/api/std/projects/${f.projectId}/assets/file?assetId=${first.id}`,{headers});if(!blob.ok)throw Error('Authenticated file playback failed')
 const hash=crypto.createHash('sha256').update(Buffer.from(await blob.arrayBuffer())).digest('hex');if(hash!==first.metadata.sha256)throw Error('Stored artwork differs from uploaded bytes')
 const clash=await fetch(base+api,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({expected_updated_at:f.project.updated_at,draft:data.draft})});if(clash.status!==409)throw Error('Stale save accepted')
 fs.writeFileSync(privateFile,JSON.stringify({...f,project},null,2))
 const report={test_only:true,project_id:project.id,assets:data.assets.length,authenticated_api:true,stale_version_rejected:true,db_readback:true,authenticated_file_sha_verified:true,recorded_preview:data.preview.contract,updated_at:project.updated_at}
 fs.writeFileSync(path.join(directory,'live-verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report))
}
async function enqueue(){
 const f=JSON.parse(fs.readFileSync(privateFile,'utf8')),ctx=await rt.load('stdVideoToonServer').toonContext(f.projectId,f.project.employee_email)
 if(ctx.project.title!=='[기술 검증 전용] 영상툰 연기·메신저')throw Error('Not the scoped technical fixture')
 const rerender=process.argv.includes('--rerender'),prior=ctx.assets.find(a=>a.metadata?.kind==='motion_automation'&&['video_toon/v1','video_toon/v2'].includes(a.metadata?.required_worker_contract)&&(!rerender||['queued','processing'].includes(a.metadata.state)))
 if(prior){console.log(JSON.stringify({test_only:true,job_id:prior.id,state:prior.metadata.state,reused:true}));return}
 const result=await rt.load('stdMotionAutomation').registerMotionAutomation(ctx.project,ctx.scenes,ctx.assets,f.userId,rerender)
 fs.writeFileSync(privateFile,JSON.stringify({...f,queue:result},null,2));console.log(JSON.stringify({test_only:true,queue:result}))
}
async function status(){const f=JSON.parse(fs.readFileSync(privateFile,'utf8')),rows=await check(db.from('std_project_assets').select('id,metadata').eq('project_id',f.projectId).eq('metadata->>kind','motion_automation').order('created_at',{ascending:false}).limit(1));const row=rows[0],m=row?.metadata||{};console.log(JSON.stringify({job_id:row?.id,state:m.state,phase:m.phase,error:m.error,progress:m.progress,final:m.final?{asset_id:m.final.asset_id,sha256:m.final.sha256,gcs_path:m.final.gcs_path}:null,results:(m.results||[]).map(r=>({number:r.number,renderer:r.video_toon_renderer,review:r.review?.status||r.review?.passed}))}))}
async function delivery(){
 const f=JSON.parse(fs.readFileSync(privateFile,'utf8')),rows=await check(db.from('std_project_assets').select('id,metadata').eq('project_id',f.projectId).eq('metadata->>kind','motion_automation').order('created_at',{ascending:false}).limit(1)),job=rows[0]
 if(job?.metadata?.state!=='complete'||!job.metadata.final?.asset_id)throw Error('Scoped test render is not complete')
 const final=job.metadata.final,headers={Authorization:'Bearer '+f.token},response=await fetch(base+`/api/std/projects/${f.projectId}/assets/file?assetId=${final.asset_id}`,{headers});if(!response.ok)throw Error('Authenticated completed media request failed: '+response.status)
 const bytes=Buffer.from(await response.arrayBuffer()),sha256=crypto.createHash('sha256').update(bytes).digest('hex');if(sha256!==final.sha256)throw Error('Completed media SHA does not match registration')
 const page=await fetch(base+`/api/std/projects/${f.projectId}`,{headers});if(!page.ok)throw Error('User-facing project cannot be reopened');const payload=await page.json()
 const asset=(payload.assets||[]).find(a=>a.id===final.asset_id);if(!asset)throw Error('Completed media is absent from the user-facing project')
 fs.writeFileSync(path.join(directory,'live-final.mp4'),bytes);fs.writeFileSync(privateFile,JSON.stringify({...f,final_asset_id:final.asset_id},null,2))
 const report={test_only:true,job_id:job.id,state:'complete',final_asset_id:final.asset_id,sha256,authenticated_final_file:true,user_project_readback:true,renderers:job.metadata.results.map(r=>r.video_toon_renderer||null),quality_notes:job.metadata.quality_notes||[],review:job.metadata.review||null}
 fs.writeFileSync(path.join(directory,'delivery-verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({...report,review:undefined,quality_notes_count:report.quality_notes.length,quality_notes:report.quality_notes.slice(0,3)}))
}
(process.argv.includes('--serve')?serve():process.argv.includes('--verify')?verify():process.argv.includes('--enqueue')||process.argv.includes('--rerender')?enqueue():process.argv.includes('--status')?status():process.argv.includes('--delivery')?delivery():setup()).catch(e=>{console.error(e.message);process.exitCode=1})
