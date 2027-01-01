const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),load=require('./load-ts-module.cjs')
function mod(file,mocks={}){const out={},code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText;new Function('exports','require',code)(out,id=>Object.hasOwn(mocks,id)?mocks[id]:id.startsWith('.')?load(path.join(path.dirname(file),id+'.ts')):require(id));return out}
process.env.SOCIAL_PUBLISH_ENCRYPTION_KEY='only-a-test-fixture-key-not-a-real-credential'
const model=load('lib/socialPublishing.ts'),encryption=mod('lib/stdYoutubeChannelOAuth.ts',{'./supabaseAdmin':{},'./googleDriveConfig':{}}),storeModule=mod('lib/socialPublishingStore.ts',{'./supabaseAdmin':{},'./stdYoutubeChannelOAuth':encryption}),{socialKey:key,socialHash:hash}=storeModule
const oauthModule=mod('lib/socialPublishingOAuth.ts',{'./socialPublishingStore':storeModule,'./socialGoogleApp':{socialGoogleApp:async()=>null}}),transportModule=mod('lib/socialPublishingTransport.ts',{'./socialPublishingOAuth':oauthModule}),{SocialTransport}=transportModule
const managedGoogle={socialGoogleApp:async()=>({client_id:'qa.apps.googleusercontent.com',client_secret:'qa-only-secret'})}
const recoveryModule=mod('lib/socialPublishingRecovery.ts',{'./socialPublishingStore':storeModule,'./socialGoogleApp':managedGoogle})
const serviceModule=mod('lib/socialPublishingService.ts',{'./supabaseAdmin':{},'./socialPublishingStore':storeModule,'./socialPublishingOAuth':oauthModule,'./socialPublishingSource':{},'./socialPublishingTransport':transportModule,'./socialPublishingRecovery':recoveryModule,'./socialGoogleApp':managedGoogle})
class MemoryStore extends storeModule.SocialStore {rows=new Map();counter=0;async get(k){return this.rows.get(k)||null}async insert(k,v){if(this.rows.has(k))return null;const r={key:k,value:this.pack(k,v),updated_at:String(++this.counter)};this.rows.set(k,r);return r}async cas(before,v){if(this.rows.get(before.key)?.updated_at!==before.updated_at)return null;const r={key:before.key,value:this.pack(before.key,v),updated_at:String(++this.counter)};this.rows.set(r.key,r);return r}async list(p,n=50,desc=false){return[...this.rows.values()].filter(r=>r.key.startsWith(p)).sort((a,b)=>(Number(a.updated_at)-Number(b.updated_at))*(desc?-1:1)).slice(0,n)}async remove(r){if(this.rows.get(r.key)?.updated_at===r.updated_at)this.rows.delete(r.key)}}
test('unreadable watch preserves its original and does not block healthy owners; discovery failures back off',async()=>{
 const store=new MemoryStore(),bad={key:'air_social_watch_v1:bad',value:'preserve-unreadable',updated_at:'0'};store.rows.set(bad.key,bad)
 await store.insert('air_social_watch_v1:good',{owner:'good',cursor:'now'});let calls=0,fail=true
 const service={store,discover:async()=>{calls++;if(fail)throw Error('temporary');return {at:'next',id:''}},cleanup:async()=>{}}
 await serviceModule.processSocialPublishingQueue(service);assert.equal(calls,1);assert.deepEqual(store.rows.get(bad.key),bad)
 await serviceModule.processSocialPublishingQueue(service);assert.equal(calls,1,'Not due yet')
 const r=await store.get('air_social_watch_v1:good');await store.cas(r,{...store.unpack(r),retry_after:0});fail=false
 await serviceModule.processSocialPublishingQueue(service);assert.equal(calls,2);assert.equal(store.unpack(await store.get(r.key)).last_error,null)
})
const owner='social-qa@example.invalid',principal={owner},project='11111111-1111-4111-8111-111111111111',asset='22222222-2222-4222-8222-222222222222'
test('unreadable owner connection exposes recovery without exposing credentials or losing other channels',async()=>{
 const f=fixture();for(const kind of ['apps','accounts','settings']){const k=key(owner,kind,'youtube');f.store.rows.set(k,{key:k,value:'unreadable-original-'+kind,updated_at:'1'})}
 const k=key(owner,'jobs','old');f.store.rows.set(k,{key:k,value:'unreadable-original-job',updated_at:'1'});
 const before=[...f.store.rows.values()].map(r=>({...r})),state=await f.service.state(principal);assert(state.channels.find(c=>c.id==='youtube').recovery.fingerprint);assert.equal(state.channels.find(c=>c.id==='youtube').settings.enabled,false);assert.equal(state.channels.length,7);assert.equal(state.preserved_history,1);assert.deepEqual([...f.store.rows.values()],before);assert(!JSON.stringify(state).includes('unreadable-original'))
})
test('reconnect archives exact unreadable originals, rejects stale/foreign snapshots, and requires fresh consent',async()=>{
 const store=new MemoryStore();for(const kind of ['apps','accounts','settings']){const k=key(owner,kind,'youtube');store.rows.set(k,{key:k,value:'unreadable-original-'+kind,updated_at:'1'})}
 const before=[...store.rows.values()].map(r=>({...r})),snapshot=await recoveryModule.youtubeRecoverySnapshot(owner,store),body={channel:'youtube',expected_fingerprint:snapshot.fingerprint};
 await assert.rejects(recoveryModule.prepareYoutubeReconnect(owner,{...body,expected_fingerprint:'stale'},store,managedGoogle.socialGoogleApp),e=>e.status===409);await assert.rejects(recoveryModule.prepareYoutubeReconnect('other@example.invalid',body,store,managedGoogle.socialGoogleApp),e=>e.status===409);assert.equal(store.rows.size,3);
 const result=await recoveryModule.prepareYoutubeReconnect(owner,body,store,managedGoogle.socialGoogleApp);assert.equal(result.archived,3);const archives=[...store.rows.values()].filter(r=>r.key.includes(':recoveryarchive:')).map(r=>store.unpack(r).original);assert.deepEqual(archives,before);const settings=store.unpack(await store.get(key(owner,'settings','youtube')));assert.equal(settings.settings.enabled,false);assert.equal(settings.settings.auto_after_render,false);assert.equal(settings.settings.privacy,'private');assert(store.unpack(await store.get(key(owner,'accounts','youtube'))).revoked);assert.equal(store.unpack(await store.get(key(owner,'apps','youtube'))).source,'air_managed');await assert.rejects(recoveryModule.prepareYoutubeReconnect(owner,body,store,managedGoogle.socialGoogleApp),e=>e.status===409)
})
function source(){return{project_id:project,asset_id:asset,sha256:hash('fixture-video'),title:'테스트 티셔츠',product_name:'검은 티셔츠',product_url:'https://example.invalid/product/1',width:1080,height:1920,duration:30,size:1000,bucket:'qa-only',path:'never-send.mp4',generation:'123',images:[{id:asset,url:'/api/owner-image'}]}}
const creator=()=>({creator_nickname:'QA Creator',privacy_level_options:['SELF_ONLY','PUBLIC_TO_EVERYONE'],max_video_post_duration_sec:60,comment_disabled:true,duet_disabled:false,stitch_disabled:false})
function fixture(channel='youtube'){
    const store=new MemoryStore(),account={id:'UC_fixture_account',name:'QA 채널',username:'qa',revision:1,app_revision:1,access_token:'test-only-token',expires_at:Date.now()+3600000},app={revision:1,client_id:'test-client',client_secret:'test-secret',public_access:true,domain_verified:true};let verifyError=false,revoked=false,sends=0
    const oauth={access:async()=>{if(revoked)throw new model.SocialError('연결 해제',409);return account},app:async()=>app,summary:async()=>({app:{configured:true,revision:1},account:revoked?null:{...account,app_current:true}}),identity:async()=>({id:account.id})}
    const reader={transmissionAllowed:async()=>true,resolve:async()=>source(),bytes:async()=>Buffer.from('fixture-video'),verify:async()=>{if(verifyError)throw new model.SocialError('최종 영상 변경',409)},capability:async()=> 'https://studio.airing.work/api/commerce/social/media/test-only',range:async()=>Buffer.alloc(1),completed:async()=>[]}
    const transport={creator:async()=>creator(),validateTik:(p,c,a)=>new SocialTransport().validateTik(p,c,a),step:async(p,a,app,url,save)=>{sends++;await save({post_id:'published_123',permalink:'https://www.youtube.com/watch?v=published_123'},'completed')}}
    const service=new serviceModule.SocialPublishingService(store,oauth,reader,transport)
    return{store,oauth,reader,transport,service,account,app,channel,failVerify:()=>verifyError=true,revoke:()=>revoked=true,sends:()=>sends}
}
async function configure(s,patch={}){return s.service.configure(principal,{...model.socialDefaults(s.channel),enabled:true,rights_confirmed:true,expected_revision:0,blog_id:'qa-blog',...patch})}
async function enqueue(s){await configure(s);const p=await s.service.preview(principal,{channel:s.channel,project_id:project});return(await s.service.start(principal,{preview_id:p.preview_id,confirmed:true})).job}
async function due(s,id){const r=await s.store.get(key(owner,'jobs',id)),v=s.store.unpack(r);await s.store.cas(r,{...v,due_at:0,next_tick_at:0,lease_until:0})}
test('seven channels describe actual capabilities and API-closed blogs never claim automatic publication',()=>{assert.equal(model.SOCIAL_CHANNELS.length,7);assert.equal(model.SOCIAL_CHANNELS.find(c=>c.id==='tiktok').mode,'confirmation');for(const id of ['naver_blog','tistory'])assert.equal(model.SOCIAL_CHANNELS.find(c=>c.id===id).mode,'manual');assert.throws(()=>model.socialProvider('naver_blog'))})
test('settings require rights, bounded delay, known templates and safe blog identity',()=>{const d=model.socialDefaults('youtube');for(const patch of [{enabled:true},{delay_minutes:-1},{delay_minutes:10081},{body_template:'{owner_secret}'},{blog_id:'x/../other'},{privacy:'everyone'}])assert.throws(()=>model.socialSettings({...d,...patch}));assert.equal(model.socialSettings({...d,enabled:true,rights_confirmed:true}).privacy,'private')})
test('caption limits include title/disclosure/tags and user edits replace the preview verbatim',()=>{const s=source(),d={...model.socialDefaults('threads'),body_template:'x'.repeat(490),disclosure:'광고 및 AI 제작 안내'};assert.throws(()=>model.socialContent(d,s),/500/);const c=model.socialContent(model.socialDefaults('youtube'),s,{title:'사용자 제목',body:'직접 쓴 본문'});assert.equal(c.body,'직접 쓴 본문');assert.equal(c.title,'사용자 제목')})
test('blog package escapes HTML and contains owner-authenticated attachments, never claims posted',()=>{const d={...model.socialDefaults('naver_blog'),blog_id:'qa'},s=source(),c={title:'<img src=x onerror=alert(1)>',body:'<script>bad</script>',caption:''},p=model.socialBlogPackage(d,s,c);assert.equal(p.state,'manual_ready');assert(!p.html.includes('<script>'));assert(!p.html.includes('<img '));assert(p.video_download.startsWith('/api/std/'));assert(p.editor_url.startsWith('https://blog.naver.com/qa'))})
test('credentials and media capabilities are encrypted at rest and bound to their exact record key',async()=>{const s=new MemoryStore(),r=await s.insert(key(owner,'accounts','youtube'),{access_token:'SECRET_QA_TOKEN',owner});assert(!r.value.includes('SECRET_QA_TOKEN'));assert(!r.value.includes(owner));assert.equal(s.unpack(r).access_token,'SECRET_QA_TOKEN');assert.throws(()=>s.unpack({...r,key:key('other@example.invalid','accounts','youtube')}))})
test('settings and jobs are strictly owner-scoped; external integration tokens cannot manage channels',async()=>{const s=fixture();await configure(s);assert.equal((await s.service.state({owner:'other@example.invalid'})).jobs.length,0);await assert.rejects(s.service.state({...principal,external:true}),/AIR 로그인/);const j=(await s.service.preview(principal,{channel:s.channel,project_id:project}));await assert.rejects(s.service.start({owner:'other@example.invalid'},{preview_id:j.preview_id,confirmed:true}),/만료/);assert.equal(s.sends(),0)})
test('double start and repeated cron processing reuse the same per-account final-file job',async()=>{const s=fixture(),j=await enqueue(s),p=await s.service.preview(principal,{channel:s.channel,project_id:project}),again=await s.service.start(principal,{preview_id:p.preview_id,confirmed:true});assert.equal(again.job.id,j.id);await due(s,j.id);await s.service.process(principal,{id:j.id});await s.service.process(principal,{id:j.id});assert.equal(s.sends(),1);const out=(await s.service.state(principal)).jobs[0];assert.equal(out.state,'completed');assert(!JSON.stringify(out).includes('test-only-token'));assert(!JSON.stringify(out).includes('qa-only'))})
test('changed settings or final media block a waiting upload before any provider write',async()=>{for(const change of ['media','settings']){const s=fixture(),j=await enqueue(s);if(change==='media')s.failVerify();else await configure(s,{expected_revision:1,enabled:false});await due(s,j.id);const r=await s.service.process(principal,{id:j.id});assert.equal(r.job.state,'failed');assert.equal(s.sends(),0)}})
test('new account revision and disconnected credentials block previously queued writes',async()=>{for(const kind of ['revision','revoke']){const s=fixture(),j=await enqueue(s);if(kind==='revision')s.account.revision++;else s.revoke();await due(s,j.id);await s.service.process(principal,{id:j.id});assert.equal(s.sends(),0)}})
test('stale previews cannot start after settings or account changes or missing explicit confirmation',async()=>{const s=fixture();await configure(s);const p=await s.service.preview(principal,{channel:s.channel,project_id:project});await assert.rejects(s.service.start(principal,{preview_id:p.preview_id}),/확인/);s.account.revision++;await assert.rejects(s.service.start(principal,{preview_id:p.preview_id,confirmed:true}),/계정/);await configure(s,{expected_revision:1});await assert.rejects(s.service.start(principal,{preview_id:p.preview_id,confirmed:true}),/설정/);assert.equal(s.sends(),0)})
test('cancel requires current revision and prevents publication; accepted posts are not called cancelled',async()=>{const s=fixture(),j=await enqueue(s);await assert.rejects(s.service.cancel(principal,{id:j.id,expected_revision:0}),/상태/);await s.service.cancel(principal,{id:j.id,expected_revision:j.revision});await due(s,j.id);await s.service.process(principal,{id:j.id});assert.equal(s.sends(),0);const row=await s.store.get(key(owner,'jobs',j.id)),v=s.store.unpack(row);await s.store.cas(row,{...v,state:'needs_reconcile',remote:{publish_id:'accepted_123'}});await assert.rejects(s.service.cancel(principal,{id:j.id,expected_revision:v.revision}),/접수/)})
test('ambiguous write retains the intent and a stable recovery job instead of enqueueing a second post',async()=>{const s=fixture(),j=await enqueue(s);s.transport.step=async(p,a,app,url,save)=>{await save({intent:'tiktok_init'},'publishing');throw new oauthModule.SocialRemoteError('provider_connection',true)};await due(s,j.id);const r=await s.service.process(principal,{id:j.id});assert.equal(r.job.state,'needs_reconcile');const row=await s.store.get(key(owner,'jobs',j.id));assert.equal(s.store.unpack(row).remote.intent,'tiktok_init');const p=await s.service.preview(principal,{channel:s.channel,project_id:project});assert.equal((await s.service.start(principal,{preview_id:p.preview_id,confirmed:true})).job.id,j.id)})
test('auto discovery queues only post-opt-in completions, reuses jobs, and TikTok never auto-sends',async()=>{for(const channel of ['youtube','tiktok','naver_blog']){const s=fixture(channel),conf=await configure(s,{auto_after_render:true});const t=Date.parse(conf.enabled_since);s.reader.completed=async()=>[{id:project,project_id:project,updated_at:new Date(t-1000).toISOString()}];await s.service.discover(owner,new Date(t-2000).toISOString());assert.equal((await s.service.state(principal)).jobs.length,0);s.reader.completed=async()=>[{id:project,project_id:project,updated_at:new Date(t+1000).toISOString()}];await s.service.discover(owner,conf.enabled_since);await s.service.discover(owner,conf.enabled_since);const jobs=(await s.service.state(principal)).jobs;assert.equal(jobs.length,1);assert.equal(jobs[0].state,channel==='youtube'?'queued':channel==='tiktok'?'awaiting_confirmation':'manual_ready');assert.equal(s.sends(),0)}})
test('API-closed blogs create packages without making OAuth or provider calls',async()=>{const s=fixture('tistory');s.oauth.access=async()=>{throw Error('must not connect')};const j=await enqueue(s);assert.equal(j.state,'manual_ready');assert(j.package);await s.service.process(principal,{id:j.id});assert.equal(s.sends(),0)})
test('TikTok requires per-post preview, upload/music consent, fresh creator limits and explicit privacy',async()=>{const s=fixture('tiktok');await configure(s);const p=await s.service.preview(principal,{channel:s.channel,project_id:project}),body={preview_id:p.preview_id,confirmed:true,tiktok:{privacy_level:'SELF_ONLY',confirmed:true,commercial_disclosure:false,disable_comment:true,disable_duet:true,disable_stitch:true,brand_content_toggle:false,brand_organic_toggle:false,is_aigc:true}};await assert.rejects(s.service.start(principal,body),/동의/);await assert.rejects(s.service.start(principal,{...body,upload_consent:true,music_consent:true,tiktok:{...body.tiktok,privacy_level:''}}),/공개 범위/);assert.equal((await s.service.start(principal,{...body,upload_consent:true,music_consent:true})).job.state,'queued')})
test('TikTok respects creator-disabled interactions, domain verification, audit and branded-content privacy',()=>{const t=new SocialTransport(),p={source:source(),content:{caption:'QA'},tiktok:{privacy_level:'SELF_ONLY',confirmed:true,commercial_disclosure:false,disable_comment:false,disable_duet:true,disable_stitch:true,brand_content_toggle:false,brand_organic_toggle:false,is_aigc:true}},app={domain_verified:true,public_access:true};assert.equal(t.validateTik(p,creator(),app).disable_comment,true);assert.throws(()=>t.validateTik(p,creator(),{...app,domain_verified:false}));assert.throws(()=>t.validateTik({...p,tiktok:{...p.tiktok,privacy_level:'PUBLIC_TO_EVERYONE'}},creator(),{...app,public_access:false}));assert.throws(()=>t.validateTik({...p,tiktok:{...p.tiktok,commercial_disclosure:true,brand_content_toggle:true}},creator(),app));assert.throws(()=>t.validateTik({...p,source:{...source(),duration:100}},creator(),app))})
test('provider request errors never echo access tokens/secret bodies and reject arbitrary hosts',async()=>{let called=0;await assert.rejects(oauthModule.socialRequest('https://other.invalid/x',{},async()=>{called++}));assert.equal(called,0);await assert.rejects(oauthModule.socialRequest('https://graph.threads.com/me',{},async()=>Response.json({error:{code:190,message:'SECRET_QA_TOKEN'}},{status:400})),e=>!e.message.includes('SECRET_QA_TOKEN')&&e.code==='provider_190')})
test('OAuth state is bound to browser, provider, origin and app revision, and is single use',async()=>{const store=new MemoryStore(),oauth=new oauthModule.SocialOAuth(store,async url=>url.includes('oauth2')?Response.json({access_token:'token-test',refresh_token:'refresh-test',scope:oauthModule.SOCIAL_SCOPES.youtube.join(' '),expires_in:3600}):Response.json({items:[{id:'UC_test_oauth',snippet:{title:'QA OAuth'}}]}));await oauth.configure(owner,{channel:'youtube',expected_revision:0,client_id:'test-client',client_secret:'test-secret'});const r=await oauth.start(owner,'youtube','https://studio.airing.work'),state=new URL(r.url).searchParams.get('state');await assert.rejects(oauth.finish('youtube',state,'wrong','test-code','https://studio.airing.work'));await assert.rejects(oauth.finish('threads',state,r.nonce,'test-code','https://studio.airing.work'));await assert.rejects(oauth.finish('youtube',state,r.nonce,'test-code','https://other.invalid'));await oauth.finish('youtube',state,r.nonce,'test-code','https://studio.airing.work');await assert.rejects(oauth.finish('youtube',state,r.nonce,'test-code','https://studio.airing.work'));const summary=await oauth.summary(owner,'youtube');assert.equal(summary.account.id,'UC_test_oauth');assert(!JSON.stringify(summary).includes('refresh-test'));assert(!JSON.stringify(summary).includes('test-secret'))})
test('Instagram Login exchanges the data-wrapped short token and verifies a professional identity',async()=>{const calls=[],store=new MemoryStore(),oauth=new oauthModule.SocialOAuth(store,async url=>{calls.push(url);return Response.json(url.includes('api.instagram.com')?{data:[{access_token:'short-test',permissions:'instagram_business_basic,instagram_business_content_publish'}]}:url.includes('/access_token')?{access_token:'long-test',expires_in:5184000}:{user_id:'12345678',username:'qa_instagram',account_type:'BUSINESS'})});await oauth.configure(owner,{channel:'instagram',expected_revision:0,client_id:'123456',client_secret:'test-secret'});const r=await oauth.start(owner,'instagram','https://studio.airing.work'),u=new URL(r.url);assert.equal(u.hostname,'www.instagram.com');assert(u.searchParams.get('scope').includes('instagram_business_content_publish'));await oauth.finish('instagram',u.searchParams.get('state'),r.nonce,'test-code','https://studio.airing.work');assert.equal((await oauth.summary(owner,'instagram')).account.id,'12345678');assert(!calls.some(u=>u.includes('graph.facebook.com')))})
test('Instagram/Threads persist container and post identifiers and only finish after actual readback',async()=>{for(const channel of ['instagram','threads']){const requests=[],a={id:'123456',username:'qa',access_token:'test'},p={channel,source:source(),settings:model.socialDefaults(channel),content:{caption:'상품 소개',title:'QA',body:''},remote:{}},t=new SocialTransport(async(url,init)=>{requests.push({url,init});return Response.json(url.includes('fields=')?(url.includes('/456789')?{id:'456789',username:'qa',permalink:channel==='instagram'?'https://www.instagram.com/reel/qa':'https://www.threads.net/@qa/post/qa'}:channel==='instagram'?{status_code:'FINISHED'}:{status:'FINISHED'}):url.includes('publish')?{id:'456789'}:{id:'234567'})}),states=[];const save=async(remote,state)=>{p.remote=remote;states.push(state)};for(let i=0;i<4;i++)await t.step(p,a,{},'https://studio.airing.work/media/qa',save,async()=>Buffer.alloc(0));assert.equal(states.at(-1),'completed');assert.equal(p.remote.post_id,'456789');assert.equal(requests.filter(r=>r.init.method==='POST').length,2);assert(!requests[0].url.includes('graph.facebook.com'))}})
test('lost container creation/publish responses are never blindly submitted again',async()=>{let calls=0;const t=new SocialTransport(async()=>{calls++;return Response.json({status_code:'FINISHED'})}),base={channel:'instagram',settings:model.socialDefaults('instagram'),source:source(),content:{caption:'QA'},remote:{intent:'create_container'}};await assert.rejects(t.step(base,{id:'123',access_token:'test'},{},'',async()=>{},async()=>Buffer.alloc(0)),e=>e.uncertain);assert.equal(calls,0);base.remote={container_id:'12345',intent:'publish_container'};await assert.rejects(t.step(base,{id:'123',access_token:'test'},{},'',async()=>{},async()=>Buffer.alloc(0)),e=>e.uncertain);assert.equal(calls,1)})
test('YouTube resumes an existing upload by querying offset, then verifies channel and privacy',async()=>{const calls=[],a={id:'UC_qa',access_token:'test'},p={channel:'youtube',settings:model.socialDefaults('youtube'),source:{...source(),size:1000},content:{title:'QA',body:'소개'},remote:{session_url:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=qa',intent:'youtube_chunk'}},t=new SocialTransport(async(url,init)=>{calls.push({url,init});if(init.headers['Content-Range']==='bytes */1000')return new Response(null,{status:308,headers:{Range:'bytes=0-499'}});if(init.method==='PUT')return Response.json({id:'qa_video_123'});return Response.json({items:[{id:'qa_video_123',snippet:{channelId:'UC_qa'},status:{uploadStatus:'processed',privacyStatus:'private'}}]})}),ranges=[];const save=async(remote,state)=>{p.remote=remote;p.state=state};await t.step(p,a,{},'',save,async(s,e)=>{ranges.push([s,e]);return Buffer.alloc(e-s+1)});assert.deepEqual(ranges,[[500,999]]);assert.equal(p.state,'processing');await t.step(p,a,{},'',save,async()=>Buffer.alloc(0));assert.equal(p.state,'completed');assert.equal(calls.filter(c=>c.init.method==='POST').length,0)})
test('YouTube never retries an ambiguous new upload session, follows arbitrary upload URL or silently changes privacy',async()=>{let called=0;const t=new SocialTransport(async()=>{called++;return Response.json({items:[{id:'qa_video',snippet:{channelId:'UC_qa'},status:{uploadStatus:'processed',privacyStatus:'public'}}]})}),p={channel:'youtube',settings:model.socialDefaults('youtube'),source:source(),content:{title:'QA',body:''},remote:{intent:'youtube_session'}},a={id:'UC_qa',access_token:'test'};await assert.rejects(t.step(p,a,{},'',async()=>{},async()=>Buffer.alloc(0)));assert.equal(called,0);p.remote={session_url:'https://other.invalid/upload'};await assert.rejects(t.step(p,a,{},'',async()=>{},async()=>Buffer.alloc(0)));assert.equal(called,0);p.remote={post_id:'qa_video'};await assert.rejects(t.step(p,a,{},'',async()=>{},async()=>Buffer.alloc(0)),e=>e.code==='youtube_privacy_mismatch')})
test('TikTok uses PULL_FROM_URL and publish status; init acceptance alone is not completion',async()=>{const calls=[],t=new SocialTransport(async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return Response.json({error:{code:'ok'},data:url.includes('creator_info')?creator():url.includes('video/init')?{publish_id:'qa_publish_123'}:{status:'PUBLISH_COMPLETE',publicaly_available_post_id:['123456789']}})}),p={channel:'tiktok',source:source(),settings:model.socialDefaults('tiktok'),content:{caption:'QA 상품 소개'},remote:{},tiktok:{privacy_level:'SELF_ONLY',confirmed:true,commercial_disclosure:false,disable_comment:true,disable_duet:true,disable_stitch:true,brand_content_toggle:false,brand_organic_toggle:false,is_aigc:true}},save=async(remote,state)=>{p.remote=remote;p.state=state};await t.step(p,{access_token:'test'},{domain_verified:true,public_access:true},'https://studio.airing.work/media/qa',save,async()=>Buffer.alloc(0));assert.equal(p.state,'processing');assert.equal(calls[1].body.source_info.source,'PULL_FROM_URL');await t.step(p,{access_token:'test'},{},'',save,async()=>Buffer.alloc(0));assert.equal(p.state,'completed')})
test('new authenticated namespace rejects external tokens and cross-origin changes before any publication code',async()=>{let called=0;function route(external){return mod('app/api/commerce/social/[[...path]]/route.ts',{'@/lib/stdCommerceIntegration':{commercePrincipal:async()=>({...principal,external}),commerceBody:r=>r.json()},'@/lib/commerceRequestOrigin':{commerceSameOrigin:r=>r.headers.get('origin')!=='https://other.invalid'},'@/lib/socialPublishingService':{SocialPublishingService:class{async state(){called++;return{}}}},'@/lib/socialPublishing':model,'@/lib/socialPublishingOAuth':oauthModule})}assert.equal((await route(true).GET(new Request('https://studio.airing.work/api/commerce/social/state'),{params:{path:['state']}})).status,403);assert.equal((await route(false).POST(new Request('https://studio.airing.work/api/commerce/social/start',{method:'POST',headers:{origin:'https://other.invalid'},body:'{}'}),{params:{path:['start']}})).status,403);assert.equal(called,0)})
test('social coordinator authenticates before touching queue records',async()=>{let called=0;const cron=mod('app/api/cron/social-publishing/route.ts',{'@/lib/stdCronQueues':{runSocialPublishing:async()=>{called++;return{processed:[]}}},'@/lib/socialPublishingEvents':{},'@/lib/socialPublishingStore':{SocialStore:class{async list(){return[]}}}});process.env.CRON_SECRET='test-cron';assert.equal((await cron.GET(new Request('https://studio.airing.work/api/cron/social-publishing'))).status,401);assert.equal(called,0);assert.equal((await cron.GET(new Request('https://studio.airing.work/api/cron/social-publishing',{headers:{authorization:'Bearer test-cron'}}))).status,200);assert.equal(called,1)})
test('explicit fresh preview can retry an unsent failed or cancelled job; auto discovery cannot silently revive it',async()=>{const s=fixture(),j=await enqueue(s);s.failVerify();await due(s,j.id);await s.service.process(principal,{id:j.id});assert.equal((await s.service.state(principal)).jobs[0].state,'failed');s.reader.verify=async()=>{};const p=await s.service.preview(principal,{channel:s.channel,project_id:project});assert.equal((await s.service.start(principal,{preview_id:p.preview_id,confirmed:true})).job.state,'queued');await due(s,j.id);await s.service.process(principal,{id:j.id});assert.equal(s.sends(),1)})

function sourceFixture(){
    const box=(name,body)=>{const h=Buffer.alloc(8);h.writeUInt32BE(8+body.length);h.write(name,4);return Buffer.concat([h,body])},track=(kind,w,h)=>{const tk=Buffer.alloc(84);tk.writeUInt32BE(w*65536,76);tk.writeUInt32BE(h*65536,80);const hd=Buffer.alloc(24);hd.write(kind,8);const md=Buffer.alloc(24);md.writeUInt32BE(1000,12);md.writeUInt32BE(30000,16);return box('trak',Buffer.concat([box('tkhd',tk),box('mdia',Buffer.concat([box('mdhd',md),box('hdlr',hd)]))]))},bytes=Buffer.concat([box('ftyp',Buffer.from('isom0000')),box('mdat',Buffer.alloc(32)),box('moov',Buffer.concat([track('vide',1080,1920),track('soun',0,0)]))])
    const s=source(),p={id:project,title:s.title,employee_email:owner,shopping_final:asset,format:{version:1,mode:'shorts',aspect_ratio:'9:16'}},a={id:asset,project_id:project,asset_type:'video',status:'uploaded',mime_type:'video/mp4',file_size:bytes.length,metadata:{kind:'motion_final',width:1080,height:1920,duration_seconds:30,gcs_bucket:'qa-only',gcs_path:'qa.mp4',sha256:hash(bytes)}}
    const renders=[],runs=[],plans=[],calls=[],db={from(table){let single=false,filters=[];const q={select:()=>q,eq:(k,v)=>{filters.push([k,v]);return q},in:()=>q,contains:()=>q,not:()=>q,order:()=>q,limit:()=>q,gt:()=>q,or:()=>q,maybeSingle:()=>{single=true;return q},abortSignal:async()=>{calls.push({table,filters});const rows=(table==='std_projects'?[p]:table==='std_project_assets'?[a]:table==='remote_render_queue'?renders:table==='std_ai_chat_production_runs'?runs:table==='std_ai_chat_production_plans'?plans:[]).filter(r=>filters.every(([k,v])=>r[k]===v));return{data:single?rows[0]||null:rows,error:null}}};return q}},ranges=[],store=new MemoryStore(),module=mod('lib/socialPublishingSource.ts',{'./supabaseAdmin':{supabaseAdmin:db},'./socialPublishingStore':storeModule,'./gcsStorage':{getGcsPublicationMetadata:async()=>({size:bytes.length,contentType:'video/mp4',generation:'123'}),readGcsPublicationRange:async r=>{ranges.push(r);return bytes.subarray(r.start,r.end+1)}}}),reader=new module.SocialSourceReader(db,store)
    return{reader,store,p,a,bytes,calls,ranges,renders,runs,plans}
}
test('source resolution is owner/project scoped, validates the actual MP4/hash and pins GCS generations',async()=>{const s=sourceFixture(),r=await s.reader.resolve(owner,project);assert.deepEqual(await s.reader.bytes(r),s.bytes);assert.equal(s.ranges[0].generation,'123');assert(s.calls.find(c=>c.table==='std_projects').filters.some(([k,v])=>k==='employee_email'&&v===owner));await assert.rejects(s.reader.resolve('other@example.invalid',project),/내 쇼츠/);await assert.rejects(s.reader.bytes({...r,sha256:'0'.repeat(64)}),/해시/);s.a.metadata.sha256='1'.repeat(64);await assert.rejects(s.reader.verify(owner,r),/버전/);assert(s.calls.every(c=>!c.table.includes('voice')))})
test('explicit longform mode, invalid portrait metadata and oversized/missing finals are refused',async()=>{const s=sourceFixture();s.p.format.mode='longform';await assert.rejects(s.reader.resolve(owner,project),/롱폼/);s.p.format.mode='shorts';s.a.metadata.width=1920;await assert.rejects(s.reader.resolve(owner,project),/1080/);s.a.metadata.width=1080;s.a.metadata.duration_seconds=181;await assert.rejects(s.reader.resolve(owner,project),/180/);s.a.metadata.duration_seconds=30;s.a.status='failed';await assert.rejects(s.reader.resolve(owner,project),/최종 MP4/)})
test('expiring media capabilities support actual GET/HEAD byte ranges and deny expired/cancelled access',async()=>{const s=sourceFixture(),r=await s.reader.resolve(owner,project),jobId='f'.repeat(64);await s.store.insert(key(owner,'jobs',jobId),{state:'processing',source:r});const url=await s.reader.capability(owner,jobId,r,'https://studio.airing.work'),token=url.split('/').at(-1);let out=await s.reader.media(new Request(url,{headers:{range:'bytes=10-29'}}),token);assert.equal(out.status,206);assert.equal(out.headers.get('content-range'),`bytes 10-29/${s.bytes.length}`);assert.deepEqual(Buffer.from(await out.arrayBuffer()),s.bytes.subarray(10,30));out=await s.reader.media(new Request(url,{method:'HEAD',headers:{range:'bytes=-20'}}),token);assert.equal(out.status,206);assert.equal(out.headers.get('content-length'),'20');assert.equal((await out.arrayBuffer()).byteLength,0);assert.equal((await s.reader.media(new Request(url,{headers:{range:'bytes=100000-'}}),token)).status,416);const j=await s.store.get(key(owner,'jobs',jobId));await s.store.cas(j,{state:'cancelled',source:r});assert.equal((await s.reader.media(new Request(url),token)).status,404)})
test('ordinary completed web renders resolve their exact stored final without needing a shopping run',async()=>{const s=sourceFixture();s.p.shopping_final=null;s.renders.push({id:'33333333-3333-4333-8333-333333333333',email:owner,status:'completed',updated_at:new Date().toISOString(),sha256:s.a.metadata.sha256,bucket:s.a.metadata.gcs_bucket,path:s.a.metadata.gcs_path});const r=await s.reader.resolve(owner,project);assert.equal(r.asset_id,asset);assert.equal(r.sha256,s.a.metadata.sha256)})
test('renderer completion before shopping adoption cannot prematurely publish the preceding final',async()=>{const s=sourceFixture();s.renders.push({id:'33333333-3333-4333-8333-333333333333',email:owner,status:'completed',shopping_run:'44444444-4444-4444-8444-444444444444'});await assert.rejects(s.reader.resolve(owner,project),e=>e.status===503)})
test('duplicate producer and renderer completion events create one job; auto caption errors remain visible',async()=>{const s=fixture('threads'),conf=await configure(s,{auto_after_render:true});s.reader.completed=async()=>[1,2].map((v)=>({id:project,project_id:project,updated_at:new Date(Date.parse(conf.enabled_since)+v*1000).toISOString()}));await s.service.discover(owner,conf.enabled_since);assert.equal((await s.service.state(principal)).jobs.length,1);const s2=fixture('threads'),c2=await configure(s2,{auto_after_render:true,body_template:'x'.repeat(499)});s2.reader.completed=async()=>[{id:project,project_id:project,updated_at:new Date(Date.parse(c2.enabled_since)+1000).toISOString()}];await s2.service.discover(owner,c2.enabled_since);const j=(await s2.service.state(principal)).jobs[0];assert.equal(j.state,'failed');assert(j.detail.includes('500'));assert.equal(s2.sends(),0)})
test('disabled/changed settings reconcile accepted work but cannot publish a prepared Meta container or send remaining YouTube bytes',async()=>{for(const channel of ['instagram','youtube']){const writes=[],t=new SocialTransport(async(url,init)=>{writes.push(init);return channel==='youtube'?new Response(null,{status:308}):Response.json({status_code:'FINISHED'})}),post={channel,read_only:true,settings:model.socialDefaults(channel),source:source(),content:{title:'QA',body:'',caption:'QA'},remote:channel==='youtube'?{session_url:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=qa'}:{container_id:'12345'}};let final;await t.step(post,{id:'12345',access_token:'test'},{},'',async(r,state)=>final=state,async()=>{throw Error('must not upload')});assert.equal(final,'cancelled');assert(writes.every(i=>i.method!=='POST'&&!i.body))}})
test('managed Google connection stores only an owner reference, asks fresh YouTube consent and uses the registered shared callback',async()=>{const store=new MemoryStore(),client={client_id:'test.apps.googleusercontent.com',client_secret:'managed-secret-test'},calls=[],oauth=new oauthModule.SocialOAuth(store,async(url,init)=>{calls.push({url,init});return Response.json(url.includes('oauth2.googleapis.com')?{access_token:'user-new-token',refresh_token:'user-new-refresh',expires_in:3600,scope:oauthModule.SOCIAL_SCOPES.youtube.join(' ')}:{items:[{id:'UC_fresh_user',snippet:{title:'QA Own Channel'}}]})},async()=>client);await oauth.useManaged(owner,{channel:'youtube',expected_revision:0});const row=await store.get(key(owner,'apps','youtube'));assert.equal(store.unpack(row).client_secret,'');assert(!JSON.stringify(await oauth.summary(owner,'youtube')).includes(client.client_secret));const request=await oauth.start(owner,'youtube','https://studio.airing.work'),u=new URL(request.url);assert.equal(u.searchParams.get('redirect_uri'),'https://studio.airing.work/api/admin/google-drive/oauth/callback');assert.equal(u.searchParams.get('prompt'),'consent');assert(u.searchParams.get('state').startsWith('social_yt.'));await oauth.finish('youtube',u.searchParams.get('state').slice('social_yt.'.length),request.nonce,'fresh-code','https://studio.airing.work');assert.equal(new URLSearchParams(calls[0].init.body).get('redirect_uri'),u.searchParams.get('redirect_uri'));assert.equal((await oauth.access(owner,'youtube')).refresh_token,'user-new-refresh');client.client_id='changed.apps.googleusercontent.com';await assert.rejects(oauth.access(owner,'youtube'),/변경/)})
test('managed Google app lookup never reads administrator grants and shared callback dispatch preserves other handlers',async()=>{let keys=[];const db={from:()=>{const q={select:()=>q,in:(c,v)=>{keys=v;return q},abortSignal:async()=>({data:[{key:'sys_api_google_drive_client_id',value:'test.apps.googleusercontent.com'},{key:'sys_api_google_drive_client_secret',value:'test-secret'}],error:null})};return q}},m=mod('lib/socialGoogleApp.ts',{'./supabaseAdmin':{supabaseAdmin:db}});assert.equal((await m.socialGoogleApp(db)).client_id,'test.apps.googleusercontent.com');assert(keys.every(k=>!k.includes('refresh_token')));const callback=fs.readFileSync('app/api/admin/google-drive/oauth/callback/route.ts','utf8');assert(callback.indexOf("receivedState.startsWith('social_yt.')")<callback.indexOf('await getGoogleDriveConfig()'));assert(callback.includes("receivedState.startsWith('yt_')"));const nonce='a'.repeat(43),request=new Request('https://studio.airing.work/api/admin/google-drive/oauth/callback',{headers:{cookie:'air_social_oauth_v2='+nonce}});assert.equal(oauthModule.socialNonce(request),nonce)})
test('real HTTP 308 resumable response with Location must neither follow a redirect nor become an uncertain upload',async()=>{const http=require('node:http'),events=require('node:events');let redirects=0,received=0,uploadedSession='';const server=http.createServer((req,res)=>{if(req.url==='/must-not-follow'){redirects++;res.writeHead(500).end();return}if(req.headers['content-range']==='bytes */1000'){res.writeHead(308,{Location:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=renewed'}).end();return}uploadedSession=req.url;req.on('data',b=>received+=b.length);req.on('end',()=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'qa_http_video'}))})});server.listen(0,'127.0.0.1');await events.once(server,'listening');try{const p={channel:'youtube',settings:model.socialDefaults('youtube'),source:{...source(),size:1000},content:{title:'QA',body:''},remote:{session_url:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=qa'}},t=new SocialTransport((url,init)=>fetch('http://127.0.0.1:'+server.address().port+'/upload'+new URL(url).search,init));await t.step(p,{access_token:'test-only'},{},'',async(r,state)=>{p.remote=r;p.state=state},async(s,e)=>Buffer.alloc(e-s+1));assert.equal(p.state,'processing');assert.equal(p.remote.post_id,'qa_http_video');assert.equal(p.remote.resume_status,308);assert.equal(p.remote.resume_location,true);assert.equal(redirects,0);assert.equal(received,1000);assert(uploadedSession.includes('upload_id=renewed'))}finally{server.closeAllConnections();await new Promise(r=>server.close(r))}})
test('verified YouTube readback exposes actual privacy/channel/time without disclosing upload session URLs',async()=>{const s=fixture(),j=await enqueue(s);s.transport=new SocialTransport(async()=>Response.json({items:[{id:'qa_video_123',snippet:{channelId:s.account.id},status:{uploadStatus:'processed',privacyStatus:'private'}}]}));s.service.transport.step=s.transport.step.bind(s.transport);const row=await s.store.get(key(owner,'jobs',j.id)),v=s.store.unpack(row);await s.store.cas(row,{...v,remote:{post_id:'qa_video_123'}});await due(s,j.id);const out=await s.service.process(principal,{id:j.id});assert.equal(out.job.state,'completed');assert.equal(out.job.remote.verified_privacy,'private');assert.equal(out.job.remote.verified_channel_id,s.account.id);assert(out.job.remote.verified_at);assert(!JSON.stringify(out.job).includes('session_url'))})
test('manual reconcile can query a known upload receipt during backoff, with lease/rate gates and no ambiguous-create retry',async()=>{for(const known of [true,false]){const s=fixture(),j=await enqueue(s),r=await s.store.get(key(owner,'jobs',j.id)),v=s.store.unpack(r);await s.store.cas(r,{...v,due_at:0,next_tick_at:Date.now()+3600000,remote:known?{session_url:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=qa'}:{intent:'youtube_session'}});await s.service.process(principal,{id:j.id});assert.equal(s.sends(),0);await s.service.process(principal,{id:j.id,reconcile_now:true});assert.equal(s.sends(),known?1:0);await s.service.process(principal,{id:j.id,reconcile_now:true});assert.equal(s.sends(),known?1:0)}})
test('resumable Location cannot send credentials to another host or unrelated Google endpoint',async()=>{for(const location of ['https://other.invalid/upload','https://www.googleapis.com/other-endpoint']){let calls=0;const t=new SocialTransport(async()=>{calls++;return new Response(null,{status:308,headers:{Location:location}})}),p={channel:'youtube',settings:model.socialDefaults('youtube'),source:source(),content:{title:'QA',body:''},remote:{session_url:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=qa'}};await assert.rejects(t.step(p,{access_token:'test-only'},{},'',async()=>{},async()=>{throw Error('must not read media')}),e=>e.code==='youtube_session_invalid');assert.equal(calls,1)}})

test('single publish validates policy revision and converges concurrent requests on one final-file job',async()=>{const s=fixture(),c=await configure(s),b={channel:'youtube',project_id:project,expected_revision:c.revision,confirmed:true};await assert.rejects(s.service.publish(principal,{...b,expected_revision:0}),/설정/);await assert.rejects(s.service.publish(principal,{...b,expected_asset_id:project}),/영상/);const results=await Promise.all([s.service.publish(principal,b),s.service.publish(principal,b)]);assert.equal(results[0].job.id,results[1].job.id);assert.equal((await s.service.state(principal)).jobs.length,1);await assert.rejects(s.service.publish({...principal,external:true},b),e=>e.status===403)})

test('committed final events respect opt-in time, exact adopted asset and source integrity',async()=>{const s=fixture(),c=await configure(s,{auto_after_render:true}),at=new Date(Date.parse(c.enabled_since)+1000).toISOString();assert((await s.service.finalCompleted(owner,project,asset,c.enabled_since)).skipped);assert((await s.service.finalCompleted(owner,project,project,at)).skipped);const a=await s.service.finalCompleted(owner,project,asset,at),b=await s.service.finalCompleted(owner,project,asset,at);assert.equal(a.job.id,b.job.id);s.reader.resolve=async()=>{throw new model.SocialError('롱폼 제외',400)};await assert.rejects(s.service.finalCompleted(owner,project,asset,at),/롱폼/);assert.equal(s.sends(),0)})

test('one worker continues session, chunk and verified readback without manual process calls; notices are idempotent and owner-bound',async()=>{const s=fixture(),j=await enqueue(s);let steps=0;s.transport.step=async(p,a,app,url,save)=>{steps++;if(steps===1)return save({session_url:'test-only',offset:0},'uploading');if(steps===2)return save({post_id:'real-test-id',offset:1000},'processing');return save({post_id:'real-test-id',verified_at:new Date().toISOString(),verified_channel_id:a.id,verified_privacy:'private',permalink:'https://www.youtube.com/watch?v=real-test-id'},'completed')};const done=await s.service.drain(principal,j.id);assert.equal(done.job.state,'completed');assert.equal(steps,3);await s.service.drain(principal,j.id);const notices=await s.service.notifications(principal);assert.equal(notices.items.length,1);assert.equal((await s.service.notifications({owner:'other@example.invalid'})).items.length,0);await assert.rejects(s.service.status({owner:'other@example.invalid'},j.id),e=>e.status===404);await s.service.acknowledge(principal,{id:notices.items[0].id});assert((await s.service.notifications(principal)).items[0].read_at)})

test('same-account workers serialize different final-file jobs',async()=>{const s=fixture(),j=await enqueue(s);let release,entered;const ready=new Promise(r=>entered=r),gate=new Promise(r=>release=r);s.transport.step=async(p,a,app,url,save)=>{entered();await gate;await save({post_id:'sent'},'processing')};const run=s.service.process(principal,{id:j.id});await ready;const row=await s.store.get(key(owner,'jobs',j.id)),v=s.store.unpack(row),other='9'.repeat(64);await s.store.insert(key(owner,'jobs',other),{...v,id:other,lease_until:0});assert((await s.service.process(principal,{id:other})).busy);release();await run})

test('single publish HTTP request returns 202/status URL and starts background work without process requests',async()=>{const s=fixture(),c=await configure(s);let task;const route=mod('app/api/commerce/social/[[...path]]/route.ts',{'@/lib/stdCommerceIntegration':{commercePrincipal:async()=>principal,commerceBody:r=>r.json()},'@/lib/commerceRequestOrigin':{commerceSameOrigin:()=>true},'@/lib/socialPublishingService':{SocialPublishingService:class{constructor(){return s.service}}},'@/lib/socialPublishing':model,'@/lib/socialPublishingOAuth':oauthModule,'@vercel/functions':{waitUntil:p=>task=p}});const r=await route.POST(new Request('https://studio.airing.work/api/commerce/social/publish',{method:'POST',body:JSON.stringify({channel:'youtube',project_id:project,expected_revision:c.revision,confirmed:true})}),{params:{path:['publish']}});assert.equal(r.status,202);const data=await r.json();assert(data.status_url.endsWith(data.job.id));await task;assert.equal(s.sends(),1)})

test('worker receipt queries authenticate first and derive owner/final from committed rows, ignoring caller-supplied owner',async()=>{
    let reads=0,wakes=0
    const db={from:table=>{const filters=[];const q={select:()=>q,eq:(k,v)=>{filters.push([k,v]);return q},limit:()=>q,abortSignal:()=>q,maybeSingle:async()=>{
        reads++
        return{data:table==='std_projects'?{employee_email:owner}:filters.some(([k])=>k==='project_id')?{id:asset,created_at:new Date().toISOString()}:{id:project,project_id:project,metadata:{state:'complete',final:{sha256:hash('fixture-video')}}},error:null}
    }};return q}}
    const post={id:'ours',channel:'youtube',source:{asset_id:asset}}
    class Service {
        async state(p){assert.equal(p.owner,owner);return{jobs:[post,{id:'other',source:{asset_id:project}}]}}
        async notifications(){return{items:[{job_id:'ours'},{job_id:'other'}]}}
    }
    const route=mod('app/api/worker/social-publishing/route.ts',{
        '@/lib/supabaseAdmin':{supabaseAdmin:db},
        '@/lib/socialPublishingEvents':{recordFinalPublication:async()=>wakes++},
        '@/lib/socialPublishingService':{SocialPublishingService:Service}
    })
    const previous=process.env.WEBTOON_REVIEW_WORKER_TOKEN;process.env.WEBTOON_REVIEW_WORKER_TOKEN='test-worker-only'
    try{
        assert.equal((await route.POST(new Request('https://studio.airing.work/api/worker/social-publishing',{method:'POST',body:'{}'}))).status,401);assert.equal(reads,0)
        const r=await route.POST(new Request('https://studio.airing.work/api/worker/social-publishing',{method:'POST',headers:{authorization:'Bearer test-worker-only'},body:JSON.stringify({job_id:project,action:'status',owner:'attacker@example.invalid'})}))
        assert.equal(r.status,200);const data=await r.json();assert.equal(data.job.id,'ours');assert.deepEqual(data.notifications,[{job_id:'ours'}]);assert.equal(wakes,0)
    }finally{if(previous===undefined)delete process.env.WEBTOON_REVIEW_WORKER_TOKEN;else process.env.WEBTOON_REVIEW_WORKER_TOKEN=previous}
})

test('uncertain create errors stop the immediate loop and preserve one receipt for recovery',async()=>{const s=fixture(),j=await enqueue(s);let calls=0;s.transport.step=async(p,a,app,url,save)=>{calls++;await save({intent:'youtube_session'},'uploading');throw new oauthModule.SocialRemoteError('provider_connection',true)};await s.service.drain(principal,j.id);assert.equal(calls,1);assert.equal((await s.service.status(principal,j.id)).job.state,'needs_reconcile');assert.equal((await s.service.notifications(principal)).items.length,1)})

test('final outbox is leased, retries temporary adoption failures and retires only after durable enqueue',async()=>{const s=fixture(),events=mod('lib/socialPublishingEvents.ts',{'@vercel/functions':{waitUntil:()=>{}},'./supabaseAdmin':{},'./socialPublishingService':serviceModule,'./socialPublishingStore':storeModule}),k='air_social_event_v1:'+hash('final');let calls=0;s.service.finalCompleted=async()=>{calls++;if(calls===1)throw new model.SocialError('adoption pending',503);return{skipped:true}};await s.store.insert(k,{owner,project_id:project,asset_id:asset,completed_at:new Date().toISOString()});await events.consumeFinalPublication(await s.store.get(k),s.service,false);const pending=s.store.unpack(await s.store.get(k));assert.equal(pending.attempts,1);assert(pending.due_at>Date.now());await events.consumeFinalPublication(await s.store.get(k),s.service,false);assert.equal(calls,1);const row=await s.store.get(k);await s.store.cas(row,{...pending,due_at:0});await events.consumeFinalPublication(await s.store.get(k),s.service,false);assert.equal(await s.store.get(k),null);assert.equal(calls,2)})


test('project cancellation stops remaining accepted upload bytes while preserving remote readback',async()=>{
 const s=fixture(),j=await enqueue(s),r=await s.store.get(key(owner,'jobs',j.id)),v=s.store.unpack(r)
 await s.store.cas(r,{...v,remote:{session_url:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=qa'},due_at:0})
 s.reader.transmissionAllowed=async()=>false
 s.transport.step=async(p,a,app,url,save)=>{assert.equal(p.read_only,true);await save(p.remote,'cancelled')}
 assert.equal((await s.service.drain(principal,j.id)).job.state,'cancelled')
 const f=sourceFixture();f.p.status='canceled';await assert.rejects(f.reader.resolve(owner,project),e=>e.status===409);assert.equal(await f.reader.transmissionAllowed(owner,project),false)
})

test('orchestrated finals cannot be auto-discovered or manually published before verified market release',async()=>{
 const s=fixture(),c=await configure(s,{auto_after_render:true}),workflow='77777777-7777-4777-8777-777777777777'
 s.reader.resolve=async()=>({...source(),publication_workflow_id:workflow,auto_publish_disabled:true})
 await assert.rejects(s.service.preview(principal,{channel:'youtube',project_id:project}),/구매 링크/)
 const event=await s.service.finalCompleted(owner,project,asset,new Date(Date.parse(c.enabled_since)+1000).toISOString());assert.equal(event.workflow_id,workflow);assert.equal((await s.service.state(principal)).jobs.length,0)
 s.reader.completed=async()=>[{project_id:project,id:project,updated_at:new Date(Date.parse(c.enabled_since)+1000).toISOString()}]
 await s.service.discover(owner,c.enabled_since);assert.equal((await s.service.state(principal)).jobs.length,0)
})

test('verified purchase links survive the per-post preview; revoking a commerce release stops queued uploads',async()=>{
 const s=fixture(),c=await configure(s),workflow='77777777-7777-4777-8777-777777777777',link='https://smartstore.naver.com/own-store/products/123'
 s.reader.resolve=async()=>({...source(),publication_workflow_id:workflow})
 const k=key(owner,'commercereleases',workflow);await s.store.insert(k,{project_id:project,asset_id:asset,sha256:source().sha256,channels:{youtube:c.revision},market_links:{naver:{url:link}},edit:{title:'상품 안내',body:'구매 링크 '+link}})
 const preview=await s.service.preview(principal,{channel:'youtube',project_id:project});assert(preview.content.body.includes(link));assert(!preview.content.body.includes(source().product_url))
 await assert.rejects(s.service.preview(principal,{channel:'youtube',project_id:project,edit:{title:'상품 안내',body:'다른 링크'}}),/구매 링크/)
 const j=(await s.service.start(principal,{preview_id:preview.preview_id,confirmed:true})).job
 const r=await s.store.get(k);await s.store.cas(r,{...s.store.unpack(r),revoked:true})
 s.transport.step=async(p,a,app,url,save)=>{assert.equal(p.read_only,true);await save({},'cancelled')}
 assert.equal((await s.service.drain(principal,j.id)).job.state,'cancelled');assert.equal(s.sends(),0)
 await assert.rejects(s.service.start(principal,{preview_id:preview.preview_id,confirmed:true}),/허용/)
})


test('save-only UGC finals never enter global auto upload or discovery while explicit publishing remains separate',async()=>{const s=fixture(),c=await configure(s,{auto_after_render:true}),resolve=s.reader.resolve;s.reader.resolve=async(...args)=>({...await resolve(...args),auto_publish_disabled:true});const at=new Date(Date.parse(c.enabled_since)+1000).toISOString();const result=await s.service.finalCompleted(owner,project,asset,at);assert(result.skipped);assert.equal(result.reason,'save_only');s.reader.completed=async()=>[{id:project,project_id:project,updated_at:at}];await s.service.discover(owner,c.enabled_since);assert.equal((await s.service.state(principal)).jobs.length,0);assert.equal(s.sends(),0)});

test('actual source reader preserves save-only on non-UGC original-video finals without changing normal finals',async()=>{
 const s=sourceFixture(),planId='33333333-3333-4333-8333-333333333333';
 s.runs.push({id:'44444444-4444-4444-8444-444444444444',owner_email:owner,project_id:project,state:'completed',plan_id:planId,final_asset_id:asset,final_sha256:hash(s.bytes),updated_at:new Date().toISOString()});
 s.plans.push({id:planId,owner_email:owner,shopping:{format:'feature_focus',source_strategy:'product_originals',publication_scope:'save_only'}});
 assert.equal((await s.reader.resolve(owner,project)).auto_publish_disabled,true);
 delete s.plans[0].shopping.publication_scope;
 assert.equal((await s.reader.resolve(owner,project)).auto_publish_disabled,undefined);
});
test('travel uploads bind both completion paths to the confirmed YouTube account and settings',async()=>{
    for(const scenario of ['ok','save_only','settings','reconnect','different_channel','other_provider']){
        const s=fixture(scenario==='other_provider'?'instagram':'youtube')
        const config=await configure(s,{auto_after_render:true})
        const completed=new Date(Date.parse(config.enabled_since)+2000).toISOString()
        const target={account_id:s.account.id,account_revision:s.account.revision,settings_revision:config.revision}
        if(scenario!=='other_provider')assert.deepEqual((await s.service.travelChannel(principal)).target,target)
        if(scenario==='settings')target.settings_revision++
        if(scenario==='reconnect')target.account_revision++
        if(scenario==='different_channel')target.account_id='another'
        s.reader.resolve=async()=>({...source(),travel_channel:target,auto_publish_disabled:scenario==='save_only'})
        s.reader.completed=async()=>[{id:project,project_id:project,updated_at:completed}]
        const result=await s.service.finalCompleted(owner,project,asset,completed)
        assert.equal(!!result.job,scenario==='ok')
        await s.service.discover(owner,config.enabled_since)
        const {jobs}=await s.service.state(principal)
        assert.equal(jobs.length,scenario==='ok'?1:0,scenario)
        assert.equal(s.sends(),0)
    }
})
test('travel channel is attached to the adopted asset only and cannot follow a replacement file',async()=>{
    const s=sourceFixture(),planId='33333333-3333-4333-8333-333333333333'
    const target={account_id:'UC1',account_revision:1,settings_revision:3}
    s.runs.push({id:'44444444-4444-4444-8444-444444444444',owner_email:owner,project_id:project,state:'completed',plan_id:planId,final_asset_id:asset,final_sha256:hash(s.bytes),updated_at:new Date().toISOString()})
    s.plans.push({id:planId,owner_email:owner,shopping:{product_url:'https://www.yeogi.com/domestic-accommodations/46558',travel:{youtube:target}}})
    const resolved=await s.reader.resolve(owner,project)
    assert.deepEqual(resolved.travel_channel,target)
    assert.equal(resolved.auto_publish_disabled,undefined)
    s.runs[0].final_sha256=hash('different')
    assert.equal((await s.reader.resolve(owner,project)).auto_publish_disabled,true)
    s.runs[0].final_sha256=hash(s.bytes)
    s.plans[0].shopping.travel.youtube=null
    assert.equal((await s.reader.resolve(owner,project)).auto_publish_disabled,true)
})

async function multiFixture(){
 const f=fixture(),{store,reader,transport}=f, sent=[],targets=[]
 const auth=new oauthModule.SocialOAuth(store)
 auth.identity=async(provider,token)=>({id:token.slice(6)})
 const service=new serviceModule.SocialPublishingService(store,auth,reader,transport)
 transport.step=async(post,a,app,url,save)=>{
    assert.equal(a.id,post.account.id);assert.equal(a.access_token,'token-'+a.id)
    sent.push([post.channel,a.id,post.content.title]);await save({post_id:'published_123'},'completed')
 }
 for(const [channel,id,extra,category] of [['youtube','video_1',false,'메인'],['instagram','reel_1',false,'메인'],['instagram','reel_2',true,'동물·힐링'],['threads','thread_1',false,'동물·힐링'],['tiktok','tik_1',false,'메인']]){
    await store.insert(key(owner,'apps',channel),f.app)
    await store.insert(key(owner,extra?'profiles':'accounts',extra?channel+':'+id:channel),{...f.account,provider:channel,id,name:id,access_token:'token-'+id})
    const t={channel,slot:extra?id:'',account_id:id,account_revision:1,settings_revision:1}
    await service.configure(principal,{...model.socialDefaults(channel),...t,expected_revision:0,rights_confirmed:true,enabled:true,category,auto_after_render:channel==='youtube'})
    targets.push(t)
 }
 const batch=(list=targets,mode='selected')=>service.previewBatch(principal,{project_id:project,targets:list,mode})
 const confirm=v=>({mode:v.mode,batch_id:v.batch_id,confirmed:true,targets:v.previews.map(r=>({preview_id:r.preview_id,confirmed:true}))})
 return {...f,service,targets,sent,batch,confirm}
}
test('extra Instagram OAuth sign-in is independent of primary, refresh and disconnect use the exact profile',async()=>{
 const s=await multiFixture(),provider='instagram',origin='https://studio.airing.work'
 let id='reel_3'
 const auth=new oauthModule.SocialOAuth(s.store,async url=>Response.json(url.includes('/me?')?{user_id:id,account_type:'BUSINESS',username:id}:{access_token:'verified-'+id,expires_in:3600}))
 async function connect(expected=''){
    const r=await auth.start(owner,provider,origin,undefined,true,expected)
    return auth.finish(provider,new URL(r.url).searchParams.get('state'),r.nonce,'mock-code',origin)
 }
 await connect()
 assert.equal((await auth.access(owner,provider)).id,'reel_1')
 const saved=await auth.access(owner,provider,undefined,id)
 assert.equal(saved.id,id)
 const profile=await s.store.get(key(owner,'profiles','instagram:'+id))
 await s.store.cas(profile,{...saved,expires_at:Date.now()+1000})
 assert.equal((await auth.access(owner,provider,undefined,id)).access_token,'verified-'+id)
 await assert.rejects(connect('reel_2'),/다른 계정/)
 await auth.disconnect(owner,provider,saved.revision,id,id)
 await assert.rejects(auth.access(owner,provider,undefined,id))
 assert.equal((await auth.access(owner,provider)).id,'reel_1')
 assert.equal((await auth.access(owner,provider,undefined,'reel_2')).id,'reel_2')
})
test('categories and edits are separate, Instagram only prevents cross-post and automatic discovery',async()=>{
 const s=await multiFixture(),state=await s.service.state(principal)
 assert.equal(state.additional.length,1)
 assert.equal(state.additional[0].settings.category,'동물·힐링')
 assert.equal(state.channels.find(c=>c.id==='instagram').settings.category,'메인')
 assert(!JSON.stringify(state).includes('token-reel_2'))
 await assert.rejects(s.batch(s.targets,'instagram'),/인스타/)
 await assert.rejects(s.batch([s.targets[2],s.targets[2]]),/중복/)
 await assert.rejects(s.batch([{...s.targets[2],slot:''}]),/계정/)
 await assert.rejects(s.service.previewBatch({owner:'other'},{project_id:project,targets:[s.targets[2]],mode:'selected'}))
 const v=await s.batch([s.targets[1],{...s.targets[2],edit:{title:'동물 이야기',body:'한 줄'}}],'instagram')
 const b=s.confirm(v)
 await assert.rejects(s.service.start(principal,b.targets[0]))
 await assert.rejects(s.service.startBatch(principal,{...b,mode:'selected'}))
 await assert.rejects(s.service.startBatch(principal,{...b,targets:b.targets.slice(0,1)}))
 await assert.rejects(s.service.startBatch({owner:'other'},b))
 const a=await s.service.startBatch(principal,b)
 assert.equal(a.results.length,2)
 assert.deepEqual((await s.service.startBatch(principal,b)).results.map(r=>r.job.id),a.results.map(r=>r.job.id))
 const at=new Date(Date.now()+60000).toISOString()
 assert((await s.service.finalCompleted(owner,project,asset,at)).skipped)
 s.reader.completed=async()=>[{id:project,project_id:project,updated_at:at}]
 await s.service.discover(owner,'')
 for(const r of a.results)await s.service.drain(principal,r.job.id)
 assert.deepEqual(s.sent,[['instagram','reel_1',source().title],['instagram','reel_2','동물 이야기']])
 assert.equal((await s.service.state(principal)).jobs.length,2)
})
test('all four platforms check per-account TikTok consent before any queued job; repeated requests converge',async()=>{
 const s=await multiFixture(),v=await s.batch([s.targets[0],...s.targets.slice(2)]),b=s.confirm(v)
 await assert.rejects(s.service.startBatch(principal,b),/동의/)
 assert.equal((await s.service.state(principal)).jobs.length,0)
 Object.assign(b.targets[3],{music_consent:true,upload_consent:true,tiktok:{privacy_level:'SELF_ONLY',confirmed:true,commercial_disclosure:false,disable_comment:true,disable_duet:true,disable_stitch:true,brand_content_toggle:false,brand_organic_toggle:false,is_aigc:true}})
 const [first,second]=await Promise.all([s.service.startBatch(principal,b),s.service.startBatch(principal,b)])
 assert.deepEqual(first.results.map(r=>r.job.id),second.results.map(r=>r.job.id))
 for(const r of first.results)await s.service.drain(principal,r.job.id)
 assert.deepEqual(s.sent.map(r=>r[0]),['youtube','instagram','threads','tiktok'])
})
test('stale account, changes to category, and changed video all stop batch before enqueue',async()=>{
 const s=await multiFixture(),v=await s.batch(s.targets.slice(0,3)),b=s.confirm(v)
 s.failVerify()
 await assert.rejects(s.service.startBatch(principal,b),/영상/)
 s.reader.verify=async()=>{}
 await s.service.configure(principal,{...model.socialDefaults('instagram'),...s.targets[2],category:'수정',expected_revision:1})
 await assert.rejects(s.service.startBatch(principal,b),/설정/)
 await s.service.oauth.disconnect(owner,'instagram',1,'reel_2','reel_2')
 await assert.rejects(s.batch([{...s.targets[2],settings_revision:2}]))
 assert.equal((await s.service.state(principal)).jobs.length,0)
})
test('an automatic job still waiting locally is superseded by an explicit Instagram selection',async()=>{
 const s=await multiFixture(),auto=await s.service.finalCompleted(owner,project,asset,new Date(Date.now()+60000).toISOString())
 const b=s.confirm(await s.batch([s.targets[2]],'instagram'))
 await s.service.startBatch(principal,b)
 assert.equal((await s.service.drain(principal,auto.job.id)).job.state,'cancelled')
 assert.deepEqual(s.sent,[])
})

test('per-project manual mode applies before render and neither retroactively releases nor blocks explicit posts',async()=>{
 const s=await multiFixture(),b={project_id:project,manual:true,expected_revision:0}
 const at=new Date(Date.now()+60000).toISOString()
 assert.equal((await s.service.projectMode(principal,b)).manual,true)
 await assert.rejects(s.service.projectMode(principal,b),e=>e.status===409)
 assert.equal((await s.service.projectMode(principal,{project_id:project})).manual,true)
 assert((await s.service.finalCompleted(owner,project,asset,at)).skipped)
 s.reader.completed=async()=>[{id:project,project_id:project,updated_at:at}]
 await s.service.discover(owner,'')
 assert.equal((await s.service.state(principal)).jobs.length,0)
 const preview=await s.batch([s.targets[2]],'instagram')
 const reset=await s.service.projectMode(principal,{...b,manual:false,expected_revision:1})
 assert((await s.service.finalCompleted(owner,project,asset,reset.updated_at)).skipped)
 const result=await s.service.startBatch(principal,s.confirm(preview))
 assert.equal(result.results[0].job.account.id,'reel_2')
 s.reader.transmissionAllowed=async()=>false
 await assert.rejects(s.service.projectMode(principal,b),/내 쇼츠/)
})
test('authenticated batch API queues every reviewed account, supports partial receipts and background work',async()=>{
 const s=await multiFixture(),tasks=[]
 const route=mod('app/api/commerce/social/[[...path]]/route.ts',{
   '@/lib/stdCommerceIntegration':{commercePrincipal:async()=>principal,commerceBody:r=>r.json()},
   '@/lib/commerceRequestOrigin':{commerceSameOrigin:()=>true},
   '@/lib/socialPublishingService':{SocialPublishingService:class{constructor(){return s.service}}},
   '@/lib/socialPublishing':model,'@/lib/socialPublishingOAuth':oauthModule,'@vercel/functions':{waitUntil:p=>tasks.push(p)}
 })
 const call=(path,data)=>route.POST(new Request('https://studio.airing.work/api/commerce/social/'+path,{method:'POST',body:JSON.stringify(data)}),{params:{path:path.split('/')}})
 const preview=await call('batch/preview',{project_id:project,mode:'selected',targets:s.targets.slice(0,4)})
 assert.equal(preview.status,200)
 const b=s.confirm(await preview.json())
 const insert=s.store.insert.bind(s.store)
 s.store.insert=async(k,v)=>{
   if(k.includes(':jobs:')&&v.account.id==='reel_1')throw Error('simulated write error')
   return insert(k,v)
 }
 const response=await call('batch/start',b)
 assert.equal(response.status,202)
 const {results}=await response.json()
 assert.equal(results.length,4)
 assert(results[1].error)
 assert(!JSON.stringify(results).includes('token-'))
 await Promise.all(tasks)
 assert.deepEqual(s.sent.map(v=>v[1]).sort(),['reel_2','thread_1','video_1'])
})

test('Meta schedules validate Korea time and reject contradictory settings',()=>{
 const base={...model.socialDefaults('threads'),enabled:true,rights_confirmed:true,auto_after_render:true,daily_time:'00:00'}
 for(const v of [{daily_time:'24:00'},{daily_time:'9:30'},{delay_minutes:1},{channel:'youtube'},{channel:'instagram',threads_text_only:true}])
    assert.throws(()=>model.socialSettings({...base,...v}))
 assert.equal(model.metaSlotToday('00:00',Date.parse('2026-01-31T15:00:00Z')).day,'2026-02-01')
 assert.equal(model.socialSettings(base).daily_time,'00:00')
 assert.throws(()=>model.socialContent(model.socialDefaults('facebook'),{...source(),duration:91}),/90/)
})
async function dailyFixture(channel='threads'){
 const f=fixture(channel)
 await f.store.insert(key(owner,'accounts',channel),f.account)
 const config=await configure(f,{account_id:f.account.id,account_revision:1,auto_after_render:true,daily_time:'09:00'})
 const first=model.metaSlotToday('09:00',Date.parse(config.enabled_since)+86400000).at
 const runs=[1,2,3].map((n,i)=>({id:String(n),updated_at:new Date(first-3000+i*1000).toISOString(),project_id:'item'+n}))
 f.reader.completed=async(o,at,id)=>runs.filter(r=>r.updated_at>at||r.updated_at===at&&r.id>id)
 f.reader.resolve=async(o,id)=>({...source(),project_id:id,sha256:hash(id)})
 return {...f,runs,first,tick:(now=first)=>f.service.discover(owner,config.enabled_since,'',now),
    jobs:async()=>(await f.service.state(principal)).jobs}
}
test('daily Meta skips late arrivals until tomorrow, one job per KST date even across concurrent discovery',async()=>{
 for(const channel of ['threads','instagram','facebook']){
    const f=await dailyFixture(channel)
    f.runs[1].updated_at=new Date(f.first+1).toISOString()
    f.runs.length=2
    await f.tick(f.first-1)
    assert.equal((await f.jobs()).length,0)
    await Promise.all([f.tick(),f.tick()])
    await f.tick(f.first+1)
    const [j]=await f.jobs()
    assert.equal((await f.jobs()).length,1)
    assert.equal(j.source.project_id,'item1')
    await f.service.process(principal,{id:j.id})
    assert.equal(f.sends(),1)
    await f.tick(f.first+86400000)
    await f.tick(f.first+86400000*2)
    assert.deepEqual((await f.jobs()).map(j=>j.source.project_id).sort(),['item1','item2'])
 }
})
test('daily cursor excludes save-only, wrong final and manual routes, and never backfills an empty day',async()=>{
 const f=await dailyFixture()
 f.runs[1].final_sha256='another'
 await f.store.insert(key(owner,'projectmode','item3'),{manual:true})
 const resolve=f.reader.resolve
 f.reader.resolve=async(o,id)=>({...await resolve(o,id),auto_publish_disabled:id==='item1'})
 await f.tick()
 assert.equal((await f.jobs()).length,0)
 f.runs.push({id:'4',updated_at:new Date(f.first+2500).toISOString(),project_id:'item4'})
 await f.tick(f.first+3000)
 assert.equal((await f.jobs()).length,0)
 await f.tick(f.first+86400000)
 assert.equal((await f.jobs())[0].source.project_id,'item4')
})
test('a lost queue write replays only its reserved job and a changed account cannot send',async()=>{
 const f=await dailyFixture(),insert=f.store.insert.bind(f.store)
 let fail=true
 f.store.insert=async(k,v)=>{if(fail&&k.includes(':jobs:')){fail=false;throw Error('offline')}return insert(k,v)}
 await assert.rejects(f.tick())
 await f.tick()
 const jobs=await f.jobs()
 assert.equal(jobs.length,1)
 assert.equal(jobs[0].source.project_id,'item1')
 f.account.revision++
 await f.service.process(principal,{id:jobs[0].id})
 assert.equal(f.sends(),0)
})
test('Threads TEXT creates no video attachment and uses current Graph host',async()=>{
 let req
 const t=new SocialTransport(async(url,init)=>{req={url,init};return Response.json({id:'12345'})})
 await t.step({channel:'threads',remote:{},settings:{threads_text_only:true},content:{caption:'오늘의 글'}},
    {id:'12345',access_token:'test'}, {},'https://example.invalid/video',async()=>{})
 assert.equal(new URL(req.url).host,'graph.threads.com')
 assert.deepEqual(Object.fromEntries(req.init.body),{media_type:'TEXT',text:'오늘의 글'})
})
test('Facebook OAuth requires the specified Page, all permissions and a matching Page identity',async()=>{
 for(const scenario of ['ok','wrong page','missing grant']){
    const store=new MemoryStore(),origin='https://studio.airing.work'
    const oauth=new oauthModule.SocialOAuth(store,async(url,init)=>{
        const u=new URL(url)
        assert.equal(u.hostname,'graph.facebook.com')
        if(u.pathname.endsWith('/oauth/access_token'))return Response.json({access_token:u.searchParams.has('code')?'short':'long'})
        if(u.pathname.endsWith('/me/permissions'))return Response.json({data:oauthModule.SOCIAL_SCOPES.facebook.map(permission=>({permission,status:scenario==='missing grant'?'declined':'granted'}))})
        if(u.pathname.endsWith('/12345')){
            assert.equal(init.headers.Authorization,'Bearer long')
            return Response.json({access_token:'page-only',id:'12345'})
        }
        assert.equal(init.headers.Authorization,'Bearer page-only')
        return Response.json({id:scenario==='wrong page'?'99999':'12345',name:'테스트 페이지'})
    })
    await oauth.configure(owner,{channel:'facebook',expected_revision:0,client_id:'123456',client_secret:'test-secret'})
    await assert.rejects(oauth.start(owner,'facebook',origin))
    const r=await oauth.start(owner,'facebook',origin,undefined,false,'12345'),u=new URL(r.url)
    assert.equal(u.hostname,'www.facebook.com')
    const finish=oauth.finish('facebook',u.searchParams.get('state'),r.nonce,'test-code',origin)
    if(scenario!=='ok'){await assert.rejects(finish);continue}
    await finish
    assert.equal((await oauth.access(owner,'facebook')).access_token,'page-only')
    assert(!JSON.stringify(await oauth.summary(owner,'facebook')).includes('page-only'))
 }
})
test('Facebook Reel persists phases, uses Page credentials, and reconciles a lost finish response without republishing',async()=>{
 for(const lost of [false,true]){
    const a={id:'12345',access_token:'test'},post={channel:'facebook',source:source(),content:{title:'QA',caption:'소개'},remote:{}}
    let finish=0,ready=false,state
    const t=new SocialTransport(async(url,init)=>{
        if(url.includes('rupload.facebook.com')){
            assert.equal(init.headers.Authorization,'OAuth test')
            assert.equal(init.headers.file_url,'https://studio.airing.work/video')
            return Response.json({success:true})
        }
        if(init.body?.get('upload_phase')==='start')return Response.json({video_id:'45678'})
        if(init.body?.get('upload_phase')==='finish'){
            finish++;assert.equal(init.body.get('video_state'),'PUBLISHED')
            if(lost)throw Error('timeout')
            return Response.json({success:true})
        }
        return Response.json({id:'45678',status:{publishing_phase:ready?{status:'completed',publish_status:'published'}:{status:'in_progress'}}})
    })
    const step=()=>t.step(post,a,{},'https://studio.airing.work/video',async(r,s)=>{post.remote=r;state=s})
    await step();await step()
    if(lost)await assert.rejects(step());else await step()
    await step();assert.equal(state,'processing')
    ready=true;await step()
    assert.equal(finish,1)
    assert.equal(state,'completed')
    assert.equal(post.remote.permalink,'https://www.facebook.com/reel/45678')
 }
})

test('shopping ops binds the reviewed final to the selected account, blocks generic reuse and schedules private upload',async()=>{
 const f=fixture(),s={...source(),auto_publish_disabled:true}
 f.reader.resolve=async()=>s
 await configure(f)
 const preview=await f.service.shoppingPreview(principal,project,asset,s.sha256,f.account.id,{title:'정리함',body:'제휴 고지'})
 await assert.rejects(f.service.start(principal,{confirmed:true,preview_id:preview.preview_id}))
 await assert.rejects(f.service.shoppingPreview(principal,project,asset,'wrong',f.account.id,{}))
 await assert.rejects(f.service.shoppingPreview(principal,project,asset,s.sha256,'wrong',{}))
 await assert.rejects(f.service.shoppingStart(principal,preview,'ops-id',new Date().toISOString()))
 const at=new Date(Date.now()+7200000).toISOString()
 const post=await f.service.shoppingStart(principal,preview,'ops-id',at)
 const saved=f.store.unpack(await f.store.get(key(owner,'jobs',post.id)))
 assert.equal(saved.settings.privacy,'private')
 assert.equal(saved.publishAt,at)
 assert.equal(saved.due_at,Date.parse(at)-3600000)
 assert.equal(f.sends(),0)
 const guard=mod('lib/shoppingOpsGuard.ts',{'./socialPublishingStore':storeModule})
 assert.equal(await guard.shoppingTransferAllowed(f.store,owner,saved),false)
 const product={id:'1',name:'QA',model:'QA',url:'https://example.org',rights:'receipt',expires:'2099-01-01',stock:'in_stock',checked:Date.now(),link:'https://example.org/1',facts:'QA'}
 const board={channels:[{id:'qa',active:true,account:f.account.id}],products:[product],jobs:[{product,id:'ops-id',state:'publishing',post:post.id,approved:Date.now(),sha:s.sha256,channel:{id:'qa',account:f.account.id},at}]}
 const row=await f.store.insert(key(owner,'shoppingops'),{board})
 assert.equal(await guard.shoppingTransferAllowed(f.store,owner,saved),true)
 await f.store.cas(row,{board:{...board,paused:true}})
 assert.equal(await guard.shoppingTransferAllowed(f.store,owner,saved),false)
})

test('shopping schedule sends publishAt only with the approved private upload and rejects mismatched readback',async()=>{
 const at=new Date(Date.now()+7200000).toISOString(),a={id:'UC_fixture_account',access_token:'test'}
 const p={channel:'youtube',settings:model.socialDefaults('youtube'),source:source(),content:{title:'검수본',body:'제휴 고지'},remote:{},publishAt:at}
 let status,observed=at
 const transport=new SocialTransport(async(url,req)=>{
  if(req.method==='POST'){
   status=JSON.parse(req.body).status
   return new Response(null,{headers:{location:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=fixture'}})
  }
  if(req.headers['Content-Range']==='bytes */1000')return new Response(null,{status:308})
  if(req.method==='PUT')return Response.json({id:'fixtureVideo'})
  return Response.json({items:[{id:'fixtureVideo',snippet:{channelId:a.id},status:{uploadStatus:'processed',privacyStatus:'private',publishAt:observed}}]})
 })
 const step=()=>transport.step(p,a,{},'',async(remote,state)=>Object.assign(p,{remote,state}),async(s,e)=>Buffer.alloc(e-s+1))
 await step()
 assert.equal(status.privacyStatus,'private')
 assert.equal(status.publishAt,at)
 await step()
 observed=new Date(Date.now()+86400000).toISOString()
 await assert.rejects(step(),e=>e.code==='youtube_schedule_mismatch')
 observed=at
 await step()
 assert.equal(p.state,'completed')
})
