const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),crypto=require('crypto')
function toonAsset(id,role){return {id,project_id:'qa-project',asset_type:'other',status:'uploaded',metadata:{kind:'video_toon_library',role,character:'서연',width:640,height:720,has_transparency:role!=='background',sha256:'a'.repeat(64),gcs_bucket:'private',gcs_path:id+'.png',review:{sha256:'a'.repeat(64),passed:true,observations:'Technical fixture alpha and geometry inspected'}}}}
function fixture(mode='ae_only', alternativesEnabled=false) {
 const calls={models:0,voice:0,rpc:[],psds:new Map(),prepared:new Map()},exports={}
 const project={id:'qa-project',updated_at:'now',employee_email:'owner@test',project_payload:{render_settings:{motion:{version:1,enabled:true,aspect:'9:16',fps:24,scenes:{},automation:{mode,max_ai_clips:1,max_ai_seconds:5}}},subtitles:[{text:'Final voice',scene_number:1,start:0,end:20}]}}
 const audio={id:'voice',asset_type:'audio',status:'uploaded',metadata:{gcs_path:'voice.wav',subtitle_timeline:[{start:0,end:20}]}},image={id:'image',asset_type:'image',scene_number:1,status:'uploaded',created_at:'now',metadata:{gcs_path:'source.png'}}
 new Function('exports','require',ts.transpileModule(fs.readFileSync('lib/stdMotionAutomation.ts','utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText)(exports,name=>{
 if(name==='./stdFlowAllScenes')return require('./load-ts-module.cjs')('lib/stdFlowAllScenes.ts')
 if(name==='./stdVideoToon')return require('./load-ts-module.cjs')('lib/stdVideoToon.ts')
 if(name==='./stdVideoToonCards')return {materializeToonCards:async f=>({...f,cards:[{at:0,sha256:'c'.repeat(64),gcs_bucket:'test',gcs_path:'card.png'}]})}
  if(['./stdSceneEffectChoice','./stdWorkerTransitions','./stdSceneMotion','./stdSceneAeEditing','./stdScenePanelSource'].includes(name))return require('./load-ts-module.cjs')('lib/'+name.slice(2)+'.ts')
 if(name.includes('stdGeneratedSfx'))return {freezeGeneratedSfx:()=>[]}
 if(name.includes('stdWebtoonReviewPlan'))return require('./load-ts-module.cjs')('lib/stdWebtoonReviewPlan.ts')
 if(name.includes('stdAmbientLoop'))return require('./load-ts-module.cjs')('lib/stdAmbientLoop.ts');
 if(name.includes('stdWuxiaClips'))return require('./load-ts-module.cjs')('lib/stdWuxiaClips.ts');
 if(name.includes('stdWuxiaPresentation'))return require('./load-ts-module.cjs')('lib/stdWuxiaPresentation.ts');
 if(name.includes('stdWuxiaNative'))return require('./load-ts-module.cjs')('lib/stdWuxiaNative.ts');
 if(name.includes('stdWuxiaMouth'))return require('./load-ts-module.cjs')('lib/stdWuxiaMouth.ts');
 if(name.includes('stdProductionEnginePolicy'))return alternativesEnabled?{productionEngineError:()=>null}:require('./load-ts-module.cjs')('lib/stdProductionEnginePolicy.ts');
  if(name.includes('stdSavedSceneExecution'))return require('./load-ts-module.cjs')('lib/stdSavedSceneExecution.ts')
  if(name.includes('stdSubmittedVideoPostwork'))return require('./load-ts-module.cjs')('lib/stdSubmittedVideoPostwork.ts')
  if(name==='crypto')return crypto
  if(name.includes('stdMotionSourceReuse'))return {recordedMotionSourceReuse:()=>null}
  if(name.endsWith('.json'))return JSON.parse(fs.readFileSync('lib/'+name.slice(2),'utf8'))
  if(name.includes('stdWorkflowBoundary'))return {assertPreparationFinished:()=>{}}
  if(name.includes('stdSceneExecution'))return {directedScene:()=>false,bindSceneDirection:()=>null,firstPendingRecordedSceneDirection:()=>null}
  if(name.includes('supabaseAdmin'))return {supabaseAdmin:{rpc:async(name,args)=>{calls.rpc.push({name,args});return {data:{job_id:'queued'},error:null}}}}
  if(name.includes('stdMotionStudio'))return {...require('./load-ts-module.cjs')('lib/stdMotionStudio.ts'),motionForProject:p=>p.project_payload.render_settings.motion}
  if(name.includes('stdHorizontalWebtoon'))return {horizontalWebtoon:p=>p.project_payload.render_settings.motion.edit_mode==='horizontal_webtoon',webtoonInputs:()=>[{number:1,asset:image,start:0,end:20}],readyWebtoonPlan:()=>({source_sha256:'a'.repeat(64),plan:{version:1,shots:[{start:0,end:1,panels:[]}],evidence:['fixture']}})}
  if(name.includes('stdAeScenePreparation'))return {aeSceneSources:()=>calls.psds,preparedAeScenes:()=>calls.prepared}
  if(name.includes('stdContentIdentity'))return {selectNarrationAsset:()=>audio}
  if(name.includes('stdLipSync'))return {recordedSceneClockEnd:require('./load-ts-module.cjs')('lib/stdLipSync.ts').recordedSceneClockEnd,lipSyncPlan:()=>{calls.voice++},lipSyncSceneStarts:()=>[.005],reviewedLipSyncAssets:()=>new Map()}
  if(name.includes('stdSceneMedia'))return {storageSourceForAsset:a=>a.metadata.gcs_path}
  if(name.includes('stdAudioMix'))return {backgroundWindow:()=>({valid:true})}
  if(name.includes('stdSfxCues'))return {sfxNeedsReview:()=>false,resolveSfxCues:c=>c.map(x=>({...x,start:3}))}
  if(name.includes('stdTemplateOverlayPng'))return {persistTemplateOverlay:async(_,s)=>s,templateOverlayPng:async()=>null}
  if(name.includes('stdVideoModelStore'))return {selectedVideoModel:async()=>{calls.models++;return {config:{id:'model',provider:'fal'},fingerprint:'modelhash',secret:'never-copy-this'}}}
  throw Error(name)
 })
 const assets=[audio,image]
 return {calls,project,audio,image,assets,freeze:(scene)=>exports.freezeMotionCuts(project,[scene],assets,new Set([1])),
     run:(overrides={})=>exports.registerMotionAutomation(project,[{scene_number:1,scene_text:'Source scene',...overrides}],assets,'owner-id')}
}
test('review mode freezes the inspected source plan and voice without adding unrelated acting or duplicate subtitles',async()=>{
 const f=fixture();Object.assign(f.project.project_payload.render_settings,{webtoon_review:{contract:'webtoon_review/v1',run_id:'review-run',sources:{'1':['image']}},motion:{...f.project.project_payload.render_settings.motion,aspect:'16:9',edit_mode:'horizontal_webtoon'}});
 await f.run();const manifest=f.calls.rpc[0].args.p_manifest,snapshot=JSON.parse(manifest.automation.snapshot_json);
 assert.equal(f.calls.rpc[0].name,'register_std_horizontal_webtoon_pipeline');assert.equal(manifest.automation.required_worker_contract,'webtoon_review/v1');assert.equal(manifest.automation.webtoon_review_run_id,'review-run');
 assert.equal(snapshot.scenes[0].source.id,'image');assert.equal(snapshot.scenes[0].creative_reference,null);assert.equal(snapshot.settings.subtitles_enabled,false);assert.equal(snapshot.audio.id,'voice');assert.equal(snapshot.scenes[0].webtoon.plan.version,1);
});
test('scene and project AE freeze an explicitly panelled still ahead of an uploaded video and reject a replaced source', async()=>{
 const f=fixture(),{scenePanelSource}=require('./load-ts-module.cjs')('lib/stdScenePanelSource.ts')
 f.project.scene_ae_editing=true
 f.project.project_payload.render_settings.motion.aspect='16:9'
 f.image.metadata.gcs_bucket='images'
 f.assets.push({...f.image,id:'clip',asset_type:'video',metadata:{gcs_path:'clip.mp4'}})
 const source=scenePanelSource(f.project,{scene_number:1},f.assets)
 const rect={x:0,y:0,w:.5,h:.5}
 const composition={version:1,panels:[{id:'face',name:'얼굴',crop:rect,frame:rect,fit:'contain',start:.38}],caption:'손목은 왜 그래?',captionStart:.93}
 const scene={scene_number:1,metadata:{scene_panel_composition:composition,panel_source_asset_id:source.image.id,
  panel_source_fingerprint:source.fingerprint,panel_composition_revision:'rev-1',video_asset_id:'clip'}}
 const cut=(await f.freeze(scene)).ordered[0]
 assert.equal(cut.source.id,'image');assert.equal(cut.source_kind,'image');assert.equal(cut.panel_composition_revision,'rev-1')
 assert.deepEqual(cut.scene_panel_composition,composition);assert.equal(cut.wuxia_timeline,undefined)
 await f.run(scene); const automation=f.calls.rpc.at(-1).args.p_manifest.automation
 assert.equal(automation.required_worker_contract,'ae_scene_panels/v1')
 const full=JSON.parse(automation.snapshot_json).scenes[0]
 assert.deepEqual(full.scene_panel_composition,composition);assert.equal(full.source.id,'image')
 f.image.metadata.gcs_path='replacement.png'
 await assert.rejects(f.freeze(scene),/원화가 바뀌었습니다/)
})
test('fantasy project freezes a single native AE cut without setting a Wuxia package or changing the normal renderer', async()=>{
 const f=fixture()
 const {usesStandardSubtitles}=require('./load-ts-module.cjs')('lib/stdWuxiaPresentation.ts')
 f.project.scene_ae_editing=true
 f.project.project_payload.image_style='korean_webtoon'
 delete f.project.project_payload.render_settings.motion
 const scene={scene_number:1,metadata:{image_effect:'pan_left',motion_speed:2}}
 const frozen=await f.freeze(scene), cut=frozen.ordered[0]
 assert.equal(cut.source.id,f.image.id)
 assert.deepEqual(cut.editor_image_motion,{id:'pan_left',from:{x:12,y:0,scale:1.24},to:{x:-12,y:0,scale:1.24}})
 assert.equal(cut.wuxia_timeline,undefined);assert.equal(frozen.audio.id,f.audio.id)
 assert.equal(usesStandardSubtitles(f.project),true)
 assert.equal(f.project.project_payload.render_settings.motion,undefined)
 assert.equal(f.calls.rpc.length,0)
})
test('picker directions survive full submission together with the selected scene and source',async()=>{
 const f=fixture(),direction={kind:'direction',id:'glow',label:'글로우',note:'불꽃 끝',at:.1,x:.3,y:.6}
 await f.run({metadata:{scene_effect_directions:[direction]}})
 const s=JSON.parse(f.calls.rpc[0].args.p_manifest.automation.snapshot_json).scenes[0]
 assert.equal(s.number,1);assert.equal(s.source.id,'image')
 assert.deepEqual(s.editor_effect_directions,[direction]);assert.match(s.direction,/글로우.*10%.*30%, 60%.*불꽃 끝/)
})
test('AE-only submission freezes voice and original without reading a provider key',async()=>{
 const f=fixture();await f.run();assert.equal(f.calls.voice,1);assert.equal(f.calls.models,0)
 const args=f.calls.rpc[0].args,raw=args.p_manifest.automation.snapshot_json,s=JSON.parse(raw)
 assert.equal(s.scenes[0].start,0);assert.equal(s.audio.id,'voice');assert.equal(s.scenes[0].source.id,'image');assert.equal(s.model_ref,null)
 assert.equal(crypto.createHash('sha256').update(raw).digest('hex'),args.p_hash)
})
test('video-toon stage selects its registered background and freezes acting, voice and updated-worker requirement',async()=>{
 const f=fixture(),p=f.project.project_payload;p.subtitles[0].dialogue_speaker='서연';p.render_settings.video_toon={contract:'video_toon/v1',enabled:true,scenes:{1:{kind:'stage',title:'검증',background_asset_id:'toon-bg',actors:[{id:'actor',speaker:'서연',pose_asset_id:'toon-pose',rect:[.1,.1,.4,.7],cues:[]}],messages:[]}}};f.assets.push(toonAsset('toon-bg','background'),toonAsset('toon-pose','pose'))
 await f.run();const manifest=f.calls.rpc[0].args.p_manifest,s=JSON.parse(manifest.automation.snapshot_json)
 assert.equal(s.scenes[0].source.id,'toon-bg');assert.equal(s.scenes[0].video_toon.contract,'video_toon/v1');assert.equal(s.scenes[0].video_toon.lines[0].speaker,'서연');assert.equal(s.audio.id,'voice');assert.equal(manifest.automation.required_worker_contract,'video_toon/v1');assert.equal(f.calls.models,0)
})
test('video-toon submission waits for preparation and freezes end/delay cues with v2 acknowledgement',async()=>{
 const f=fixture(),p=f.project.project_payload;p.subtitles[0].dialogue_speaker='서연';p.render_settings.video_toon={contract:'video_toon/v1',enabled:true,scenes:{1:{kind:'stage',title:'검증',background_asset_id:'toon-bg',actors:[{id:'actor',speaker:'서연',pose_asset_id:'toon-pose',rect:[.1,.1,.4,.7],cues:[{subtitle_index:0,pose_asset_id:'toon-pose',phase:'end',offset_seconds:-.5}]}],messages:[]}}};f.assets.push(toonAsset('toon-bg','background'),toonAsset('toon-pose','pose'))
 const job={scene_number:1,metadata:{kind:'video_toon_preparation',enabled:true,state:'processing'}};f.assets.push(job)
 await assert.rejects(f.run(),/연기 원화를 준비/);assert.equal(f.calls.rpc.length,0)
 job.metadata.state='applied';await f.run();const manifest=f.calls.rpc[0].args.p_manifest,s=JSON.parse(manifest.automation.snapshot_json)
 assert.equal(manifest.automation.required_worker_contract,'video_toon/v2');assert.equal(s.scenes[0].video_toon.contract,'video_toon/v2');assert.equal(s.scenes[0].video_toon.scene.actors[0].cues[0].phase,'end');assert.equal(s.audio.id,'voice')
})
test('messenger-only scene can freeze generated cards without inventing a scene image or changing dialogue',async()=>{
 const f=fixture(),p=f.project.project_payload;p.subtitles[0].dialogue_speaker='서연';p.render_settings.video_toon={contract:'video_toon/v1',enabled:true,scenes:{1:{kind:'messenger',title:'검증',actors:[],messages:[{subtitle_index:0,speaker:'서연',text:'Final voice',side:'left'}]}}};f.assets.splice(f.assets.indexOf(f.image),1)
 await f.run();const s=JSON.parse(f.calls.rpc[0].args.p_manifest.automation.snapshot_json)
 assert.equal(s.scenes[0].source.id,'video-toon-card-'+'c'.repeat(64));assert.equal(s.scenes[0].video_toon.cards[0].gcs_path,'card.png');assert.equal(s.subtitles[0].text,'Final voice');assert.deepEqual(s.subtitles.map(r=>[r.start,r.end]),[[0,20]])
})
test('freezing explicit shake seconds checks the original anchor against the recorded cut clock',async()=>{
 const f=fixture()
 const shake={kind:'direction',id:'impact_shake',label:'충격 흔들림',note:'화면 전체 흔들림',x:.5,y:.5,at:.99,duration_seconds:.60}
 const metadata={scene_effect_directions:[shake]}
 await assert.rejects(f.run({metadata}),/1번 씬의 충격 흔들림/)
 assert.equal(f.calls.rpc.length,0)
 shake.at=.29
 await f.run({metadata})
 const snapshot=JSON.parse(f.calls.rpc[0].args.p_manifest.automation.snapshot_json)
 assert.deepEqual(snapshot.scenes[0].editor_effect_directions,[shake])
 assert.match(snapshot.scenes[0].direction,/지속시간 0\.6초/)
})
test('the picker and render validation agree on the largest explicit duration',()=>{
 const {effectDurationWindow,effectDurationFits}=require('./load-ts-module.cjs')('lib/stdEffectDuration.ts')
 for(const id of ['impact_shake','eye_blink','object_wipe']){
  for(const fps of [24,30])for(const duration of [.10,.2,1.95,2.586122449,3.5])for(const at of [0,.29,.5,.95,1]){
   const {maxSeconds}=effectDurationWindow(id,duration,fps,at)
   if(maxSeconds>=.1)assert.equal(effectDurationFits(id,maxSeconds,duration,fps,at),true)
   assert.equal(effectDurationFits(id,maxSeconds+.01,duration,fps,at),false)
  }
 }
 assert.equal(effectDurationFits('eye_blink',.5,1,30,.5),true)
 assert.equal(effectDurationFits('impact_shake',.5,1,30,.5),false)
 assert.equal(effectDurationFits('eye_blink',.5,1,30,.8),false)
 assert.deepEqual(effectDurationWindow('object_wipe',1,30,.8,.5),{startFrame:15,frameCount:30,availableFrames:30,maxSeconds:1.01})
 // A state timeline can contain the last fractional frame of a recorded cut.
 assert.equal(effectDurationFits('glow',.54,1.01,24,.5),false)
 assert.equal(effectDurationFits('glow',.54,1.01,24,.5,25),true)
 assert.equal(effectDurationWindow('object_wipe',1.01,24,.8,.5,25).startFrame,13)
 assert.equal(effectDurationFits('impact_shake',.5,1.01,24,.5,25),false)
})
test('explicit outgoing directions end at the cut while a timed layer effect keeps its selected start',async()=>{
 const f=fixture()
 const wipe={kind:'direction',id:'object_wipe',label:'오브젝트 와이프',note:'',x:.5,y:.5,at:1,duration_seconds:.6}
 const glow={...wipe,id:'glow',label:'글로우'}
 const metadata={scene_effect_directions:[wipe,glow]}
 await assert.rejects(f.run({metadata}),/1번 씬의 글로우/)
 assert.equal(f.calls.rpc.length,0)
 glow.at=.25
 await f.run({metadata})
 const scene=JSON.parse(f.calls.rpc[0].args.p_manifest.automation.snapshot_json).scenes[0]
 assert.deepEqual(scene.editor_effect_directions,[wipe,glow])
 assert.match(scene.direction,/오브젝트 와이프 · 씬 끝에 맞춰 전환.*지속시간 0\.6초/)
 assert.match(scene.direction,/글로우 · 씬 시작 기준 25%.*지속시간 0\.6초/)
})
test('wuxia submission without a state direction package freezes a reviewed original',async()=>{
 const f=fixture(),sha='a'.repeat(64)
 f.project.project_payload.structure={image_style:'wuxia_webtoon',scenes:[{scene_number:1,cut_id:'C001',image_use_status:'approved',source_image_sha256:sha,gcs_bucket:'bucket',gcs_path:'source.png',anatomy_review:{contract:'wuxia_anatomy_review/v1',verdict:'pass',source_sha256:sha,cut_id:'C001'}}]}
 f.image.metadata.gcs_bucket='bucket'
 await f.run()
 const snapshot=JSON.parse(f.calls.rpc[0].args.p_manifest.automation.snapshot_json)
 assert.equal(snapshot.scenes[0].source.id,'image')
 assert.equal(snapshot.scenes[0].source.metadata.sha256,sha)
 assert.equal(snapshot.scenes[0].wuxia_timeline,undefined)
})
test('wuxia submission never substitutes an unreviewed still when state direction is absent',async()=>{
 const f=fixture(),sha='a'.repeat(64)
 f.project.project_payload.structure={image_style:'wuxia_webtoon',scenes:[{scene_number:1,cut_id:'C001',image_use_status:'review_candidate',source_image_sha256:sha,gcs_bucket:'bucket',gcs_path:'source.png'}]}
 f.image.metadata.gcs_bucket='bucket'
 await f.run()
 const automation=f.calls.rpc[0].args.p_manifest.automation
 assert.equal(automation.required_worker_contract,'wuxia_ae_playbook/v1')
 assert.equal(JSON.parse(automation.snapshot_json).scenes[0].source.metadata.wuxia_anatomy_check.source_sha256,sha)
})
test('horizontal webtoon freezes the inspected plan and uses a queue older workers cannot claim',async()=>{
 const f=fixture();f.project.project_payload.render_settings.motion.edit_mode='horizontal_webtoon'
 f.project.project_payload.render_settings.motion.aspect='16:9'
 await f.run();const call=f.calls.rpc[0],s=JSON.parse(call.args.p_manifest.automation.snapshot_json)
 assert.equal(call.name,'register_std_horizontal_webtoon_pipeline');assert.deepEqual(s.renderer,{engine:'ae_horizontal_webtoon',version:1})
 assert.equal(s.scenes[0].source.id,'image');assert.equal(s.scenes[0].webtoon.source_sha256,'a'.repeat(64));assert.equal(f.calls.models,0)
 assert.equal(s.execution_policy.review_policy,'skip_scene_final_ai/v1');assert.equal(s.execution_policy.video_playback_policy,'original_speed_no_freeze_no_loop/v1')
})
test('hybrid freezes selected model configuration but excludes its secret',async()=>{
 const f=fixture('hybrid');await f.run();assert.equal(f.calls.models,1)
 const args=f.calls.rpc[0].args;assert.ok(!JSON.stringify(args).includes('never-copy-this'));assert.equal(JSON.parse(args.p_manifest.automation.snapshot_json).model_ref.id,'model')
})

test('EffectCraft freezes bounded post-submission supplementation while final voice and subtitle times remain exact',async()=>{
 const f=fixture('ae_only',true);f.project.project_payload.render_settings.motion.production_method='effectcraft'
 await f.run()
 const args=f.calls.rpc[0].args,s=JSON.parse(args.p_manifest.automation.snapshot_json)
 assert.equal(f.calls.rpc[0].name,'register_std_effectcraft_pipeline')
 assert.deepEqual(s.supplemental_assets,{contract:'ec_supplemental/v1',enabled:true,max_layers_per_scene:4,max_attempts:2})
 assert.equal(s.audio.id,f.audio.id);assert.equal(s.scenes[0].source.id,f.image.id)
 assert.deepEqual(s.subtitles.map(r=>[r.start,r.end]),[[0,20]])
 assert.equal(f.calls.models,0)
})
test('resolved sound cues and background audio survive automatic submission',async()=>{
 const f=fixture();f.project.project_payload.render_settings.sfx_cues=[{library_key:'wind.wav',word_boundary:0}]
 await f.run();assert.equal(JSON.parse(f.calls.rpc[0].args.p_manifest.automation.snapshot_json).sfx_cues[0].start,3)
})
test('uploaded scenes 1..18 retain their actual video even when a legacy still default exists',async()=>{
 const f=fixture();f.assets.push({...f.image,id:'manual-video',asset_type:'video',metadata:{gcs_path:'manual.mp4'}})
 await f.run();assert.equal(JSON.parse(f.calls.rpc.at(-1).args.p_manifest.automation.snapshot_json).scenes[0].source.id,'manual-video')
 f.project.project_payload.render_settings.comic={mode:'webtoon_video'};await f.run()
 assert.equal(JSON.parse(f.calls.rpc.at(-1).args.p_manifest.automation.snapshot_json).scenes[0].source.id,'manual-video')
})

test('EffectCraft freezes bounded post-submission supplementation while final voice and subtitle times remain exact',async()=>{
 const f=fixture('ae_only',true);f.project.project_payload.render_settings.motion.production_method='effectcraft'
 await f.run()
 const args=f.calls.rpc[0].args,s=JSON.parse(args.p_manifest.automation.snapshot_json)
 assert.equal(f.calls.rpc[0].name,'register_std_effectcraft_pipeline')
 assert.deepEqual(s.supplemental_assets,{contract:'ec_supplemental/v1',enabled:true,max_layers_per_scene:4,max_attempts:2})
 assert.equal(s.audio.id,f.audio.id);assert.equal(s.scenes[0].source.id,f.image.id)
 assert.deepEqual(s.subtitles.map(r=>[r.start,r.end]),[[0,20]])
 assert.equal(f.calls.models,0)
})

test('EC defaults to existing stored video despite stale image choice and freezes no-review policy',async()=>{
 const f=fixture('hybrid',true);f.project.project_payload.render_settings.motion.production_method='effectcraft';f.project.project_payload.render_settings.motion.scenes['1']={source:'image'};
 f.assets.push({...f.image,id:'stored-video',asset_type:'video',metadata:{gcs_path:'stored.mp4'}});
 await f.run();const s=JSON.parse(f.calls.rpc[0].args.p_manifest.automation.snapshot_json);
 assert.equal(s.scenes[0].source.id,'stored-video');assert.equal(s.scenes[0].source_kind,'video');assert.equal(s.scenes[0].source_reference_image.id,'image');
 assert.equal(s.execution_policy.review_policy,'skip_scene_final_ai/v1');assert.equal(s.motion.automation.mode,'ae_only');assert.equal(f.calls.models,0);assert.equal(s.model_ref,null);
 assert.deepEqual(s.subtitles.map(x=>[x.start,x.end]),[[0,20]]);
});
test('EC falls back to stored image when video has no storage',async()=>{
 const f=fixture('ae_only',true);f.project.project_payload.render_settings.motion.production_method='effectcraft';f.assets.push({...f.image,id:'missing-video',asset_type:'video',metadata:{}});
 await f.run();const s=JSON.parse(f.calls.rpc[0].args.p_manifest.automation.snapshot_json);assert.equal(s.scenes[0].source_kind,'image');
});

test('frozen derivatives are excluded in favor of original stored video',async()=>{
 const f=fixture('ae_only',true);f.project.project_payload.render_settings.motion.production_method='effectcraft';
 f.assets.push({...f.image,id:'original-video',asset_type:'video',metadata:{gcs_path:'original.mp4'}});
 f.assets.unshift({...f.image,id:'frozen-video',asset_type:'video',created_at:'zz',metadata:{gcs_path:'frozen.mp4',kind:'repaired_source_clip'}});
 await f.run();const s=JSON.parse(f.calls.rpc[0].args.p_manifest.automation.snapshot_json);
 assert.equal(s.scenes[0].source.id,'original-video');assert.equal(s.execution_policy.video_playback_policy,'original_speed_no_freeze_no_loop/v1');
});
test('only frozen video is reported instead of silently substituting image',async()=>{
 const f=fixture('ae_only',true);f.project.project_payload.render_settings.motion.production_method='effectcraft';f.assets.push({...f.image,id:'frozen-video',asset_type:'video',metadata:{gcs_path:'frozen.mp4',tail_policy:'hold_last_frame'}});
 await assert.rejects(f.run(),/원본 영상/);assert.equal(f.calls.rpc.length,0);
});

test('disabled alternatives cannot register a queue or read provider secrets',async()=>{for(const method of ['effectcraft','filmcraft','motion_studio']){const f=fixture();f.project.project_payload.render_settings.motion.production_method=method;await assert.rejects(f.run(),/비활성화/);assert.equal(f.calls.rpc.length,0);assert.equal(f.calls.models,0)}});

test('ordinary uploaded dialogue videos enter mandatory reviewed postwork even with automation disabled',async()=>{const f=fixture();f.project.project_payload.render_settings.motion.enabled=false;delete f.project.project_payload.render_settings.motion.automation;f.project.project_payload.subtitles[0].dialogue_kind='dialogue';f.project.project_payload.subtitles[0].dialogue_speaker='주인공';f.assets.push({...f.image,id:'submitted-clip',asset_type:'video',metadata:{gcs_path:'clip.mp4',video_tail_policy:'original_speed_no_freeze_no_loop/v1'}});await f.run();const s=JSON.parse(f.calls.rpc[0].args.p_manifest.automation.snapshot_json);assert.equal(s.submitted_video_postwork,'submitted_video_postwork/v1');assert.equal(s.scenes[0].source.id,'submitted-clip');assert.equal(s.scenes[0].postwork.mouth_required,true);assert.equal(s.scenes[0].postwork.dialogue[0].end,20);assert.equal(s.motion.automation.mode,'ae_only');assert.equal(s.execution_policy.review_policy,'skip_scene_final_ai/v1');assert.equal(f.calls.models,0);});

test('selective parallax with no PSD uses the existing visual and records the missing layers',async()=>{
 for(const kind of ['image','video']){
  const f=fixture()
  f.project.project_payload.structure={scenes:[{scene_number:1,parallax_plan:{enabled:true}}]}
  if(kind==='video')f.assets.push({...f.image,id:'clip',asset_type:'video',metadata:{gcs_path:'clip.mp4'}})
  await f.run()
  const scene=JSON.parse(f.calls.rpc[0].args.p_manifest.automation.snapshot_json).scenes[0]
  assert.equal(scene.source_kind,kind)
  assert.equal(scene.saved_direction_binding.pending_requirements[0].operation,'depth_parallax')
  assert.equal(scene.creative_reference,null)
  assert.deepEqual(scene.prepared_direction.keys.map(k=>k.scale),[1,1])
 }
});

test('all-scene parallax automatically registers prepared PSD with exact dialogue clock and no uploaded video',async()=>{
 const f=fixture();f.project.project_payload.render_settings.motion.enabled=false;
 f.project.project_payload.structure={parallax_mode:'all_scenes',scenes:[{scene_number:1,parallax_plan:{enabled:true},scene_direction_plan:{contract:'scene_direction_plan/v2',purpose_policy:{contract:'scene_purpose_direction/v1',role:'location',max_move_ratio:.025}}}]};
 f.project.project_payload.subtitles[0].dialogue_kind='dialogue';f.project.project_payload.subtitles[0].dialogue_speaker='hero';
 f.calls.psds.set(1,{id:'psd',scene_number:1,asset_type:'original',status:'uploaded',metadata:{gcs_path:'layers.psd'}});
 const approvedDepth={type:'depth_background_blur',target_layer:'background',blur_pixels:6,start:0,end:1,intensity:.2,reason:'Reviewed distant garden'};
 f.calls.prepared.set(1,{metadata:{state:'prepared',result:{plan:{effects:[approvedDepth],camera:[{t:0,x:.5,y:.5,scale:1,rotation:0},{t:1,x:.5,y:.5,scale:1,rotation:0}]}}}});
 await f.run();const s=JSON.parse(f.calls.rpc[0].args.p_manifest.automation.snapshot_json);
 assert.deepEqual(s.scenes[0].reviewed_depth_effects,[approvedDepth]);assert.equal(s.scenes[0].purpose_policy.role,'dialogue');assert.equal(s.scenes[0].purpose_policy.max_move_ratio,.006);
 assert.equal(s.all_scene_parallax,'all_scene_parallax/v1');assert.equal(s.scenes[0].source_kind,'psd');assert.equal(s.scenes[0].parallax_mouth.dialogue[0].start,0);assert.equal(s.scenes[0].parallax_mouth.dialogue[0].end,20);assert.equal(s.scenes[0].parallax_mouth.dialogue[0].speaker,'hero');assert.equal(s.execution_policy.review_policy,'skip_scene_final_ai/v1');assert.equal(f.calls.models,0);
});

test('script bubble choices freeze into the AE scene with mandatory output review',async()=>{
 const f=fixture();const plan={contract:'speech_bubble_presets/v1',cues:[{text:'Final voice',speaker:'A',style:'dialogue',reason:'ordinary speech'}]}
 f.project.project_payload.structure={scenes:[{scene_number:1,scene_direction_plan:{speech_bubble_plan:plan}}]}
 await f.run();const s=JSON.parse(f.calls.rpc[0].args.p_manifest.automation.snapshot_json)
 assert.deepEqual(s.scenes[0].speech_bubble_plan,plan)
 assert.equal(s.execution_policy.review_policy,'skip_scene_final_ai/v1')
 assert.equal(s.scenes[0].start,0);assert.equal(s.scenes[0].end,20)
})

test('script bubble-only still projects automatically enter native AE without motion editor opt-in',async()=>{
 const f=fixture();f.project.project_payload.render_settings.motion.enabled=false
 f.project.project_payload.structure={scenes:[{scene_number:1,scene_direction_plan:{speech_bubble_plan:{contract:'speech_bubble_presets/v1',cues:[{text:'Final voice',speaker:'A',style:'dialogue',reason:'spoken'}]}}}]}
 await f.run();const s=JSON.parse(f.calls.rpc[0].args.p_manifest.automation.snapshot_json)
 assert.equal(s.motion.enabled,true);assert.equal(s.motion.automation.mode,'ae_only')
 assert.equal(s.execution_policy.review_policy,'skip_scene_final_ai/v1')
})

test('saved numbered v1 direction reaches the frozen production snapshot',async()=>{const f=fixture();f.project.project_payload.structure={scenes:[{scene_number:1,ae_directorial_plan:{contract:'scene_direction_plan/v1',ae_operations:['camera_move'],effect_limits:{max_scale_delta:.04}}}]};await f.run();const s=JSON.parse(f.calls.rpc[0].args.p_manifest.automation.snapshot_json);assert.equal(s.scenes[0].saved_direction_binding.contract,'saved_scene_execution/v1');assert.equal(s.scenes[0].prepared_direction.keys.at(-1).scale,1.04);assert.deepEqual(s.scenes[0].saved_direction_binding.applied_operations,['camera_move']);});
test('wuxia ambient frames enter the integrated AE snapshot and retain immutable voice timing',async()=>{
 const f=fixture();f.project.project_payload.render_settings.motion.enabled=false;
 f.project.project_payload.render_settings.motion.aspect='16:9';f.image.metadata.gcs_bucket='bucket';

 const hash='a'.repeat(64);f.image.metadata.sha256=hash;
 const loop={contract:'ambient_loop/v1',enabled:true,width:1920,height:1080,source_sha256:hash,role:'background',region:[0,0,.2,.2],protected_regions:[[.4,.3,.7,.8]],start_ms:100,end_ms:1000,phase_ms:0,repeat:true,frames:[100,200].map((duration_ms,i)=>({media_url:`/api/std/frames/${i}`,sha256:String(i).repeat(64),duration_ms,gcs_bucket:'bucket',gcs_path:`frame-${i}.png`}))};
 f.project.project_payload.structure={wuxia_ae_package:{contract:'wuxia_still_ae_episode/v1',scenes:[{scene_id:'S001',states:[{asset_id:'state',sha256:hash,start:0,end:1,ambient_loops:[loop]}]}]}};
 await f.run();const s=JSON.parse(f.calls.rpc[0].args.p_manifest.automation.snapshot_json);
 assert.deepEqual(s.scenes[0].ambient_loops,[loop]);assert.equal(s.scenes[0].start,0);assert.equal(s.scenes[0].end,20);
 assert.equal(s.settings.subtitles_enabled,false);assert.equal(s.motion.production_method,'ae');assert.equal(f.calls.models,0);
});
for (const showSubtitles of [false, true]) test('wuxia freezes short impacts with standard subtitles ' + (showSubtitles ? 'enabled' : 'at their default'),async()=>{
 const f=fixture();f.project.project_payload.render_settings.motion.enabled=false;f.project.project_payload.render_settings.motion.aspect='16:9';const hash='a'.repeat(64);f.image.metadata={...f.image.metadata,gcs_bucket:'bucket',gcs_path:'source.png',sha256:hash};
 f.project.project_payload.subtitles[0].text='Final voice';
 if (showSubtitles) f.project.project_payload.render_settings.standard_subtitles_enabled=true;
 f.project.project_payload.structure={wuxia_ae_package:{contract:'wuxia_still_ae_episode/v1',scenes:[{scene_id:'S001',states:[{asset_id:'state',sha256:hash,start:0,end:1,face_exclusion_boxes:[[.1,.1,.2,.3]]}],effects:[{type:'impact_shake',asset_id:'state',center:[.7,.7],radius:.05,intensity:.3,duration_seconds:.24,voice_binding:{exact_anchor:'Final voice'}}]}]}};
 await f.run();const s=JSON.parse(f.calls.rpc[0].args.p_manifest.automation.snapshot_json),t=s.scenes[0].wuxia_timeline;
 assert.equal(t.contract,'wuxia_native_timeline/v3');assert.ok(t.samples.some(f=>f.effects.active?.length));assert.equal(t.samples.at(-1).effects.dx,undefined);assert.equal(s.settings.subtitles_enabled,showSubtitles);assert.equal(s.motion.production_method,'ae');assert.equal(f.calls.models,0);
 assert.equal(s.subtitles[0].text,'Final voice');
});
test('automatic wuxia scenes require a worker that acknowledges actual motion review, even when fixed',async()=>{
 const f=fixture();f.project.project_payload.render_settings.motion.enabled=false;f.project.project_payload.render_settings.motion.aspect='16:9';const hash='a'.repeat(64);f.image.metadata={...f.image.metadata,gcs_bucket:'bucket',gcs_path:'source.png',sha256:hash};
 f.project.project_payload.structure={wuxia_motion_policy:{contract:'wuxia_motion_auto/v1',enabled:true,actual_source_review_required:true,actual_output_review_required:true},scenes:[{scene_number:1,image_effect:'none',wuxia_motion_selection:{reason:'대사 가독성을 위한 고정'}}],wuxia_ae_package:{contract:'wuxia_still_ae_episode/v1',scenes:[{scene_id:'S001',states:[{asset_id:'state',sha256:hash,start:0,end:1,face_exclusion_boxes:[]}]}]}};
 await f.run();const m=f.calls.rpc[0].args.p_manifest.automation,t=JSON.parse(m.snapshot_json).scenes[0].wuxia_timeline;
 assert.equal(m.required_worker_contract,'wuxia_ae_playbook/v1');assert.equal(t.contract,'wuxia_native_timeline/v5');assert.equal(t.auto_motion_policy.actual_output_review_required,true);assert.equal(t.motion_selection.reason,'대사 가독성을 위한 고정');assert.ok(t.samples.every(s=>Object.keys(s.motion).length===0));assert.equal(f.calls.models,0);
});
test('state footage freezes its exact clock and requires an updated worker without reading video provider keys',async()=>{
 const f=fixture();f.project.project_payload.render_settings.motion.enabled=false;f.project.project_payload.render_settings.motion.aspect='16:9';const hash='a'.repeat(64);f.image.metadata={...f.image.metadata,gcs_bucket:'bucket',gcs_path:'source.png',sha256:hash};
 f.project.project_payload.structure={wuxia_ae_package:{contract:'wuxia_still_ae_episode/v1',scenes:[{scene_id:'S001',states:[{asset_id:'state',sha256:hash,start:0,end:1}]}]}};
 f.assets.push({id:'clip',asset_type:'other',status:'uploaded',created_at:'2026-11-16',metadata:{kind:'wuxia_state_clip',ready:true,enabled:true,clip:{contract:'wuxia_state_clip/v1',asset_id:'clip',state_asset_id:'state',source_state_sha256:hash,sha256:'b'.repeat(64),gcs_bucket:'bucket',gcs_path:'clip.mp4',width:1280,height:720,duration_seconds:5,source_in_seconds:1,play_seconds:2,start_offset_seconds:3}}});
 await f.run();const m=f.calls.rpc[0].args.p_manifest.automation,t=JSON.parse(m.snapshot_json).scenes[0].wuxia_timeline;
 assert.equal(m.required_worker_contract,'wuxia_ae_playbook/v1');assert.equal(t.states[0].clip.sha256,'b'.repeat(64));assert.equal(t.samples[72].video.source_seconds,1);assert.equal(t.samples.filter(s=>s.video).length,48);assert.equal(t.samples[120].video,undefined);assert.equal(f.calls.models,0);
});


test('all-scene Flow never freezes a still or footage shorter than the final scene clock',async()=>{
 const f=fixture();f.project.scene_ae_editing=true;f.project.project_payload.structure={production_mode:'flow_all_scenes',scenes:[{scene_number:1}]}
 await assert.rejects(f.freeze({scene_number:1}),/Flow/)
 const clip={...f.image,id:'flow-clip',asset_type:'video',metadata:{gcs_path:'clip.mp4',provider:'flow',duration_seconds:8}};f.assets.push(clip)
 await assert.rejects(f.freeze({scene_number:1}),/Flow 클립 길이/)
 clip.metadata.duration_seconds=20
 assert.equal((await f.freeze({scene_number:1})).ordered[0].source.id,'flow-clip')
})
