const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const lib=load('lib/stdVideoToon.ts'),graphics=load('lib/stdVideoToonGraphics.ts')
test('silent contact and return survive editing and share the AE frame clock without adding a speech row',()=>{
 const f=fixture(),actor=f.scene.actors[0]
 const cue=(pose_asset_id,offset_seconds)=>({subtitle_index:null,phase:'scene_start',offset_seconds,pose_asset_id})
 actor.cues=[cue('happy',1.25),cue('base',1.75)]
 assert.deepEqual(lib.autoToonCues(f.scene,1,[],f.assets).actors[0].cues,actor.cues)
 const freeze=()=>lib.freezeToonScene(f.project,1,f.assets,[],37,44)
 const snap=freeze()
 assert.equal(snap.contract,lib.VIDEO_TOON_ACTING)
 assert.deepEqual(snap.lines,[])
 assert(snap.assets.some(a=>a.id==='happy'))
 const at=frame=>lib.toonActorAt(snap.scene.actors[0],snap,frame/24)
 assert.deepEqual([29,30,41,42].map(frame=>at(frame).poseId),['base','happy','happy','base'])
 assert.equal(at(30).speaking,false)
 actor.cues=[{...cue('base',0),hidden:true},cue('happy',1.25),{...cue('happy',1.75),hidden:true}]
 const visibility=freeze()
 assert.deepEqual(lib.autoToonCues(f.scene,1,f.rows,f.assets).actors[0].cues,actor.cues)
 assert.deepEqual([0,29,30,41,42,43].map(frame=>lib.toonActorAt(visibility.scene.actors[0],visibility,frame/24).hidden),[true,true,false,false,true,true])
 for(const invalid of [{hidden:'true'},{hidden:true,gesture_asset_id:'part'}]){
   actor.cues=[{...cue('base',1),...invalid}];assert.throws(freeze)
 }
 for(const bad of [cue('base',-.001),cue('base',6.99),{...cue('base',1),subtitle_index:0},{...cue('base',2),phase:'end'}]){
  actor.cues=[bad];assert.throws(freeze)
 }
 actor.cues=[cue('base',1.25),cue('happy',1.26)];assert.throws(freeze)
 actor.cues=[cue('happy',1.25)]
 f.assets.find(a=>a.id==='happy').metadata.character='이담'
 assert.throws(freeze,/다른 캐릭터/)
})
test('a scene cue and a dialogue cue cannot silently replace one another on the same frame',()=>{
 const f=fixture()
 f.scene.actors[0].cues=[{subtitle_index:0,pose_asset_id:'happy',phase:'end'},{subtitle_index:null,phase:'scene_start',offset_seconds:1.01,pose_asset_id:'base'}]
 assert.throws(()=>lib.freezeToonScene(f.project,1,f.assets,f.rows,0,3),/겹칩니다/)
})
function asset(id,role,character='서연',extra={}){return {id,project_id:'p',status:'uploaded',asset_type:'other',metadata:{kind:'video_toon_library',role,character,expression:'neutral',view:'front',width:640,height:720,has_transparency:role!=='background',gcs_bucket:'b',gcs_path:id+'.png',sha256:'a'.repeat(64),review:{sha256:'a'.repeat(64),passed:true,observations:'실제 검토한 투명 경계와 포즈'},...extra}}}
function fixture(){const assets=[asset('bg','background'),asset('base','pose'),asset('happy','pose','서연',{expression:'happy'}),asset('listener','pose','서연',{expression:'listening'}),...['mouth_closed','mouth_half','mouth_open','blink'].map(r=>asset(r,r,'서연',{pose_asset_id:'base'}))],rows=[{scene_number:1,text:'반가워.',dialogue_speaker:'서연',dialogue_kind:'dialogue',direction:'기쁘게',start:0,end:1},{scene_number:1,text:'무슨 일이야?',dialogue_speaker:'민준',dialogue_kind:'dialogue',start:1.17,end:3}],scene={kind:'stage',title:'대화',background_asset_id:'bg',actors:[{id:'a',speaker:'서연',pose_asset_id:'base',rect:[.04,.08,.42,.78],cues:[]}],messages:[]},project={id:'p',project_payload:{subtitles:rows,render_settings:{video_toon:{contract:lib.VIDEO_TOON,enabled:true,scenes:{1:scene}}}}};return {assets,rows,scene,project}}
test('actual character and same-view existing expressions bind to dialogue, listeners keep the shared shot',()=>{const f=fixture(),s=lib.autoToonCues(f.scene,1,f.rows,f.assets);assert.deepEqual(s.actors[0].cues,[{subtitle_index:0,pose_asset_id:'happy'},{subtitle_index:1,pose_asset_id:'listener'}]);assert.deepEqual(s.actors[0].rect,f.scene.actors[0].rect)})
test('manual text-bound speaker metadata takes precedence and never stringifies speaker objects',()=>{assert.equal(lib.toonSpeaker({text:'hi',dialogue_speaker:'old',editor_speaker:{text:'hi',name:'수정 화자'},speaker:{name:'obj'}}),'수정 화자');assert.equal(lib.toonSpeaker({speaker:{name:'민준'}}),'민준')})
test('stale subtitle and BGM forms cannot erase or replace the active source-bound video-toon plan',()=>{const stored={video_toon:{contract:'video_toon/v1',enabled:true,scenes:{1:{kind:'messenger'}}},video_toon_previous_motion:null};const out=lib.preserveVideoToonSettings(stored,{bgm_volume:.2,video_toon:{enabled:false}});assert.equal(out.video_toon,stored.video_toon);assert.equal(out.video_toon_previous_motion,null);assert.equal(out.bgm_volume,.2);assert.equal(lib.preserveVideoToonSettings({}, {video_toon:{enabled:true}}).video_toon,undefined)})
test('freeze rejects foreign/unreviewed artwork and speech references from another scene',()=>{const f=fixture();f.assets[0].project_id='foreign';assert.throws(()=>lib.freezeToonScene(f.project,1,f.assets,f.rows,0,3),/검토된 자산/);f.assets[0].project_id='p';f.assets[0].metadata.review.sha256='b'.repeat(64);assert.throws(()=>lib.freezeToonScene(f.project,1,f.assets,f.rows,0,3));f.assets[0].metadata.review.sha256='a'.repeat(64);f.scene.actors[0].cues=[{subtitle_index:2,pose_asset_id:'base'}];assert.throws(()=>lib.freezeToonScene(f.project,1,f.assets,f.rows,0,3),/다른 씬/)})
test('mouth is tied to the actual speaker and silence, thoughts stay closed',()=>{const f=fixture(),frozen=lib.freezeToonScene(f.project,1,f.assets,f.rows,0,3);assert.equal(lib.toonActorAt(f.scene.actors[0],frozen,.3).speaking,true);assert.equal(lib.toonActorAt(f.scene.actors[0],frozen,1.1).speaking,false);assert.equal(lib.toonActorAt(f.scene.actors[0],frozen,2).speaking,false);frozen.lines[0].kind='thought';assert.equal(lib.toonActorAt(f.scene.actors[0],frozen,.3).speaking,false);assert.equal(lib.toonMouthLevel(new Float32Array(1600),16000,.05),0);assert.equal(lib.toonMouthLevel(new Float32Array(1600).fill(.1),16000,.05),2)})
test('moving part must belong to the current pose with a reviewed clean underlay',()=>{const f=fixture();f.assets.push(asset('hand','part','서연',{pose_asset_id:'base',pivot:[.5,.4],clean_underlay:false}));f.scene.actors[0].cues=[{subtitle_index:0,pose_asset_id:'base',gesture_asset_id:'hand'}];assert.throws(()=>lib.freezeToonScene(f.project,1,f.assets,f.rows,0,3),/복원된 포즈/);f.assets.at(-1).metadata.clean_underlay=true;const frozen=lib.freezeToonScene(f.project,1,f.assets,f.rows,0,3);assert.equal(lib.toonActorAt(f.scene.actors[0],frozen,.24).angle,4);assert.equal(lib.toonActorAt(f.scene.actors[0],frozen,.5).angle,0)})
test('messenger preserves exact words, speaker and .17 second gap without voice changes',()=>{const f=fixture();let s=lib.autoToonCues({kind:'messenger',title:'친구',actors:[],messages:[]},1,f.rows,f.assets);lib.validateToonScene(s,'p',1,f.assets,f.rows);f.project.project_payload.render_settings.video_toon.scenes[1]=s;const frozen=lib.freezeToonScene(f.project,1,f.assets,f.rows,0,3),cards=graphics.toonMessageGraphics(frozen);assert.deepEqual(cards.map(c=>c.at),[0,1.17]);assert.ok(cards[0].svg.includes('반가워.'));assert.ok(!cards[0].svg.includes('무슨 일이야?'));assert.ok(cards[1].svg.includes('무슨 일이야?'));s.messages[0].text='바뀐 대사';assert.throws(()=>lib.validateToonScene(s,'p',1,f.assets,f.rows),/원본과 다릅니다/)})
test('messenger rendering escapes embedded markup instead of interpreting source text',()=>{const f=fixture();f.rows[0].text='<script>&';const s=lib.autoToonCues({kind:'messenger',title:'대화',actors:[],messages:[]},1,f.rows,f.assets);f.project.project_payload.render_settings.video_toon.scenes[1]=s;const fz=lib.freezeToonScene(f.project,1,f.assets,f.rows,0,3);assert.ok(graphics.toonMessageGraphics(fz)[0].svg.includes('&lt;script&gt;&amp;'));assert.ok(!graphics.toonMessageGraphics(fz)[0].svg.includes('<script>'))})
module.exports={fixture,asset}
test('reaction after another speaker ends binds to the same 30fps clock and requires updated worker',()=>{
 const f=fixture();f.project.project_payload.render_settings.motion={fps:30};f.scene.actors[0].cues=[{subtitle_index:0,pose_asset_id:'happy',phase:'end',offset_seconds:.17,reason:'상대 말 뒤 반응'},{subtitle_index:1,pose_asset_id:'base',phase:'start',offset_seconds:.5}]
 const frozen=lib.freezeToonScene(f.project,1,f.assets,f.rows,0,3);assert.equal(frozen.contract,'video_toon/v2');assert.equal(frozen.fps,30)
 assert.equal(lib.toonActorAt(f.scene.actors[0],frozen,1.16).poseId,'base');assert.equal(lib.toonActorAt(f.scene.actors[0],frozen,1.2).poseId,'happy');assert.equal(lib.toonActorAt(f.scene.actors[0],frozen,1.7).poseId,'base')
 const bad=structuredClone(f.project.project_payload.render_settings.video_toon);bad.scenes[1].actors[0].cues[0].offset_seconds=Infinity;assert.throws(()=>lib.normalizeVideoToon(bad))
})
test('multiple changes in one dialogue are preserved, out-of-range and same-frame cues are rejected',()=>{
 const f=fixture();f.scene.actors[0].cues=[{subtitle_index:0,pose_asset_id:'happy',phase:'start'},{subtitle_index:0,pose_asset_id:'base',phase:'end',offset_seconds:.17}]
 assert.equal(lib.normalizeVideoToon(f.project.project_payload.render_settings.video_toon).scenes[1].actors[0].cues.length,2)
 f.scene.actors[0].cues.push({subtitle_index:1,pose_asset_id:'base',phase:'start'});assert.throws(()=>lib.freezeToonScene(f.project,1,f.assets,f.rows,0,3),/같은 프레임/)
 f.scene.actors[0].cues=[{subtitle_index:1,pose_asset_id:'base',phase:'end',offset_seconds:.1}];assert.throws(()=>lib.freezeToonScene(f.project,1,f.assets,f.rows,0,3),/씬 밖/)
})
test('dialogue relinking retains prepared states and delayed reactions instead of erasing their event clock',()=>{
 const f=fixture(),prepared={subtitle_index:0,pose_asset_id:'listener',phase:'end',offset_seconds:.17,reason:'Prepared listening reaction'},returned={subtitle_index:1,pose_asset_id:'happy',phase:'start',offset_seconds:0,reason:'Prepared return'};f.scene.actors[0].cues=[prepared,returned]
 const linked=lib.autoToonCues(f.scene,1,f.rows,f.assets).actors[0].cues
 assert.ok(linked.includes(prepared));assert.ok(linked.includes(returned));assert.equal(linked.filter(c=>c.subtitle_index===1).length,1)
})

test('canvas matches AE with two-state speech, a listening hold and optional half-open drawing',()=>{
 const {drawVideoToon}=load('lib/stdVideoToonCanvas.ts')
 const f=fixture(),frozen=lib.freezeToonScene(f.project,1,f.assets,f.rows,0,3)
 const images=new Map(frozen.assets.map(a=>[a.id,{id:a.id,width:640,height:720}]))
 let visible=[]
 const ctx={canvas:{width:1280,height:720},save(){},restore(){},translate(){},rotate(){},fillRect(){},drawImage(i){visible.push(i.id)}}
 const sample=(t,volume,half)=>{
   visible=[]
   drawVideoToon(ctx,{...frozen,assets:frozen.assets.filter(a=>half||a.role!=='mouth_half')},images,t,new Float32Array(48000).fill(volume))
   return visible.filter(id=>id.startsWith('mouth_'))
 }
 assert.deepEqual(sample(.3,.03,false),['mouth_open'])
 assert.deepEqual(sample(.3,.03,true),['mouth_half'])
 assert.deepEqual(sample(.3,.16,true),['mouth_open'])
 assert.deepEqual(sample(.3,0,false),['mouth_closed'])
 assert.deepEqual(sample(1.5,.16,false),['mouth_closed'])
})

test('a silent stage hand insert holds, accents both actors, and returns without moving actors',()=>{
 const f=fixture(),scene=structuredClone(f.scene)
 const action='손끝으로 매듭을 조인다.'
 for(const [fps,left,right] of [[24,.15,.36],[30,.02,.62]]){
   scene.actors=[left,right].map(x=>({rect:[x,.2,.3,.8],cues:[]}))
   const frozen={scene,duration:7,lines:[]},before=structuredClone(frozen)
   const {keys}=lib.silentHandCamera(frozen,action,fps)
   assert.deepEqual(frozen,before)
   assert.equal(keys[0].t,0);assert.equal(keys.at(-1).t,1)
   assert.equal(keys[0].scale,1);assert.equal(keys.at(-1).scale,1)
   assert(keys[2].scale>1&&keys[2].scale===keys[3].scale)
   for(const [i,k] of keys.entries()){
     assert(!i||k.t>keys[i-1].t)
     assert(Math.min(k.x,k.y,1-k.x,1-k.y)*k.scale>=.5)
   }
   assert.equal(lib.silentHandCamera({...frozen,lines:[{}]},action,fps),undefined)
   assert.equal(lib.silentHandCamera(frozen,'바다가 고요하다.',fps),undefined)
 }
})
