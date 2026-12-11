// Explicit local integration fixture: actual authentication, GCS, DB and queue.
// No publishing; private fixture credentials are written only under .codex-temp.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),http=require('node:http'),{spawnSync}=require('node:child_process');
const rt=require('./std_web_runtime.cjs'),db=rt.load('supabaseAdmin').supabaseAdmin;
const out=path.join(rt.root,'output/codex-local-console/webtoon-review-live'),privateFile=path.join(rt.root,'.codex-temp/webtoon-review-live.json'),base=process.env.STD_WEBTOON_REVIEW_SMOKE_ORIGIN||'http://127.0.0.1:3188';
if(!['http://127.0.0.1:3188','https://studio.airing.work'].includes(base))throw Error('Unknown smoke-test origin');
const check=async q=>{const r=await q;if(r.error)throw Error(r.error.message);return r.data};
async function setup(){
 const python=`from pathlib import Path
import wave,json,numpy as np
d=Path(${JSON.stringify(out.replaceAll('\\','/'))})
texts=['같이 갈래?','잠깐, 이건 뭐야?'];parts=[];rows=[];cursor=0;rate=None
for i in range(2):
 with wave.open(str(d/('voice-%d.wav'%i))) as f:
  assert f.getsampwidth()==2
  r=f.getframerate();a=np.frombuffer(f.readframes(f.getnframes()),dtype=np.int16).reshape(-1,f.getnchannels()).mean(axis=1).astype(np.int16)
  rate=r if rate is None else rate;assert rate==r
  active=np.flatnonzero(np.abs(a.astype(np.int32))>200);a=a[max(0,active[0]-int(.015*r)):min(len(a),active[-1]+int(.03*r))]
  # Keep .17 seconds from actual spoken end to onset, including retained .030/.015 margins.
  if i:parts.append(np.zeros(round((.17-.030-.015)*r),dtype=np.int16));cursor+=round((.17-.030-.015)*r)/r
  start=cursor;parts.append(a);cursor+=len(a)/r;rows.append({'text':texts[i],'start':start,'end':cursor,'scene_number':1,'voice_id':'diagnostic-heami'})
audio=np.concatenate(parts)
with wave.open(str(d/'voice.wav'),'wb') as f:f.setnchannels(1);f.setsampwidth(2);f.setframerate(rate);f.writeframes(audio.tobytes())
(d/'voice-timeline.json').write_text(json.dumps({'duration':len(audio)/rate,'subtitles':rows},ensure_ascii=False),encoding='utf-8')
`;
 const prepared=spawnSync('python',['-X','utf8','-c',python],{encoding:'utf8'});if(prepared.status!==0)throw Error(prepared.stderr);
 const suffix=crypto.randomUUID(),email=`webtoon-review-qa-${suffix}@example.invalid`;
 const auth=await db.auth.admin.createUser({email,password:crypto.randomBytes(32).toString('hex'),email_confirm:true,user_metadata:{full_name:'웹툰 리뷰 통합 검증'}});
 if(auth.error)throw auth.error;const user=auth.data.user;
 await check(db.from('profiles').upsert({id:user.id,email,full_name:'웹툰 리뷰 통합 검증'},{onConflict:'id'}));
 const projectId=crypto.randomUUID(),voiceId=crypto.randomUUID(),clock=JSON.parse(fs.readFileSync(path.join(out,'voice-timeline.json'),'utf8'));
 const subtitles=clock.subtitles.map((s,i)=>({...s,id:crypto.randomUUID(),dialogue_kind:'narration',subtitle_index:i}));
 let project={id:projectId,user_id:user.id,employee_email:email,title:'[검증 전용] 웹툰 리뷰 자동 제작',status:'in_progress',language:'ko',
  project_payload:{script:subtitles.map(s=>s.text).join('\n'),subtitles,tts_speed:1,subtitle_source_audio_id:voiceId,lipsync:{enabled:false},structure:{scenes:[{scene_number:1,scene_title:'초대와 발견',scene_text:subtitles.map(s=>s.text).join(' ')}]},render_settings:{output_format:{version:1,mode:'longform',aspect_ratio:'16:9'},subtitles_enabled:false}},progress_payload:{tts_asset_id:voiceId}};
 project=await check(db.from('std_projects').insert(project).select('*').single());
 await check(db.from('std_project_scenes').insert({project_id:projectId,scene_number:1,scene_title:'초대와 발견',scene_text:subtitles.map(s=>s.text).join(' '),image_prompt:'Technical original drawing fixture, not production artwork.',metadata:{cut_id:'qa-review-1'}}));
 const bytes=fs.readFileSync(path.join(out,'voice.wav')),sha=crypto.createHash('sha256').update(bytes).digest('hex');
 const stored=await rt.load('gcsStorage').uploadGcsBuffer({objectPath:`std-projects/${projectId}/qa/voice.wav`,buffer:bytes,contentType:'audio/wav'});
 await check(db.from('std_project_assets').insert({id:voiceId,project_id:projectId,asset_type:'audio',status:'uploaded',file_name:'diagnostic-heami.wav',mime_type:'audio/wav',file_size:bytes.length,metadata:{audio_role:'narration',storage_provider:'gcs',gcs_bucket:stored.bucket,gcs_path:stored.path,sha256:sha,tts_speed:1,duration_seconds:clock.duration,subtitle_timeline:subtitles,content_identity:rt.load('stdContentIdentity').assetContentIdentity(project,{type:'audio',timeline:subtitles}),test_only:true}}));
 // Exercise the same verified GoTrue session accepted by the production web, without sending email.
 const link=await db.auth.admin.generateLink({type:'magiclink',email});if(link.error)throw link.error;
 const verified=await db.auth.verifyOtp({token_hash:link.data.properties.hashed_token,type:'magiclink'});if(verified.error)throw verified.error;
 const token=verified.data.session.access_token,headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
 const request=async(route,body)=>{const response=await fetch(base+route,{headers,...(body?{method:'POST',body:JSON.stringify(body)}:{})});const result=await response.json();if(!response.ok)throw Error(`${response.status}: ${result.error}`);return result};
 const bad=await fetch(base+`/api/std/projects/${projectId}/webtoon-review`,{headers:{Authorization:'Bearer invalid'}});if(bad.status!==401)throw Error('Unauthorized review request was not rejected');
 const ids=[];
 for(const name of ['art-a.png','art-b.png']){
  const file=fs.readFileSync(path.join(rt.root,'output/webtoon-review-verification-v2',name)),route=`/api/std/projects/${projectId}/webtoon-review/sources`;
  const init=await request(route,{action:'init',scene_number:1,file_name:name,file_size:file.length});
  const put=await fetch(init.storage_upload_url,{method:'PUT',headers:{'Content-Type':init.mime_type},body:file});if(!put.ok)throw Error('Actual GCS source upload failed');
  const done=await request(route,{action:'complete',claim_id:init.claim_id});ids.push(done.asset.id);
 }
 const status=await request(`/api/std/projects/${projectId}/webtoon-review`);if(!ids.every(id=>status.sources.some(s=>s.id===id)))throw Error('Multiple source registration replaced an earlier original');
 fs.mkdirSync(path.dirname(privateFile),{recursive:true});fs.writeFileSync(privateFile,JSON.stringify({projectId,email,userId:user.id,token,sourceIds:ids,base,createdAt:new Date().toISOString()},null,2));
 console.log(JSON.stringify({test_only:true,projectId,sources:ids.length,voiceDuration:clock.duration,privateFixture:privateFile}));
}
async function serve(){
 const fixture=JSON.parse(fs.readFileSync(privateFile,'utf8')),esbuild=require('../auth-web/node_modules/esbuild');
 const source=`import React from 'react';import{createRoot}from'react-dom/client';import Review from './components/StdWebtoonReview';const c=window.__REVIEW_QA__;createRoot(document.getElementById('root')).render(<main><h1>웹툰 리뷰 자동 제작 · 통합 검증</h1><p>실제 인증·DB·작업 큐를 사용하는 비공개 테스트 프로젝트입니다.</p><Review projectId={c.projectId} headers={{Authorization:'Bearer '+c.token}} disabled={false}/></main>);`;
 const bundle=await esbuild.build({stdin:{contents:source,loader:'tsx',resolveDir:rt.web},bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',tsconfig:path.join(rt.web,'tsconfig.json')});
 const server=http.createServer((req,res)=>{
  if(req.url.startsWith('/api/')){const transport=base.startsWith('https:')?require('node:https'):http;const proxy=transport.request(base+req.url,{method:req.method,headers:{...req.headers,host:new URL(base).host}},up=>{res.writeHead(up.statusCode,up.headers);up.pipe(res)});proxy.on('error',()=>{res.writeHead(502);res.end('API unavailable')});req.pipe(proxy);return}
  if(req.url==='/app.js'){res.setHeader('Content-Type','application/javascript');res.end(bundle.outputFiles[0].contents);return}
  res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(`<!doctype html><html lang="ko"><meta charset="utf-8"><title>웹툰 리뷰 통합 검증</title><style>body{background:#101827;color:#fff;font:16px sans-serif;margin:40px}main{max-width:1000px;margin:auto}details,fieldset{padding:18px;border:1px solid #916b22;margin:12px 0}button{padding:12px;margin:10px;background:#b77815;color:white;cursor:pointer}label{display:inline-block;padding:12px}p{line-height:1.6}li{margin:12px}</style><div id="root"></div><script>window.__REVIEW_QA__=${JSON.stringify({projectId:fixture.projectId,token:fixture.token})}</script><script src="/app.js"></script></html>`);
 });server.listen(3190,'127.0.0.1',()=>console.log('Review integration fixture: http://127.0.0.1:3190'));
}
async function status(){const f=JSON.parse(fs.readFileSync(privateFile,'utf8'));const assets=await check(db.from('std_project_assets').select('id,scene_number,metadata').eq('project_id',f.projectId).in('metadata->>kind',['webtoon_review_run','motion_preview','horizontal_webtoon_automation']));console.log(JSON.stringify(assets.map(a=>({id:a.id,kind:a.metadata.kind,state:a.metadata.state,phase:a.metadata.phase,error:a.metadata.error,connection_error:a.metadata.connection_error,job_id:a.metadata.pipeline?.job_id,shots:a.metadata.suggestion?.webtoon?.shots?.length,final:a.metadata.final?{asset_id:a.metadata.final.asset_id,sha256:a.metadata.final.sha256}:null}))));}
(process.argv.includes('--serve')?serve():process.argv.includes('--status')?status():setup()).catch(error=>{console.error(error.message);process.exitCode=1});
