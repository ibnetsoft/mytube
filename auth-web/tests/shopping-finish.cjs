// Durable shopping happy path/recovery with fake queues/storage and actual PNG/MP4
// byte decoding. No provider, production DB or user media is changed.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),sharp=require('sharp')
const load=require('./load-ts-module.cjs'),media=load('lib/stdShoppingMedia.ts')
test('shopping finish advances without paid/human review and adopts only source-bound actual MP4 bytes',async()=>{
    const mp4=fs.readFileSync('tests/fixtures/shopping-container.mp4')
    assert.equal(media.shoppingMp4Info(mp4).width,1080)
    let revision=1,voiceStatus='queued',flowPending=true,renderCount=0,boundaries=[]
    const wav=Buffer.alloc(1000,1),png=await sharp({create:{width:720,height:1280,channels:3,background:'#303847'}}).png().toBuffer()
    const run={id:'fixture-run',project_id:'fixture-project',owner_email:'fixture@example.invalid',stage:'voice',lease_token:'fixture',voice_phase:'prepare',plan:{settings:{script:{shopping:{contract:'shopping_video_settings/v1'}}}}}
    const project={id:run.project_id,title:'검은 티셔츠의 선택 포인트',status:'in_progress',employee_email:run.owner_email,user_id:'fixture-user',updated_at:'r1',project_payload:{script:'확인된 상품 설명',voice_id:'preset',subtitles:[{text:'확인된 상품 설명',voice_id:'preset'}],structure:{scenes:[{screen_text:['핏을 확인하는 세 가지']}]}},progress_payload:{}}
    const audio={id:'audio',asset_type:'audio',metadata:{sha256:media.shoppingHash(wav),subtitle_timeline:[{start:0,end:1}]}},image={id:'image',asset_type:'image',metadata:{}}
    const assets=[image],scenes=[{id:'scene',scene_number:1,updated_at:'s1'}],storage=new Map([['audio',wav],['image',png]])
    const queue=()=>({id:media.shoppingId(run.id,'render-task'),status:'completed',metadata:{std_web_project_id:project.id,ae_mouth_job_id:run.render_job_id,gcs_bucket:'fixture',gcs_path:`std-renders/${media.shoppingId(run.id,'render-task')}/final.mp4`}})
    const db={from(table){return{select(){return this},eq(){return this},order(){return this},limit(){return Promise.resolve({data:scenes})},single(){return Promise.resolve({data:table==='std_projects'?project:{status:voiceStatus,result:{asset_id:'audio'}}})},maybeSingle(){return Promise.resolve({data:renderCount?queue():null})}}},async rpc(name,args){
        if(name==='std_ai_chat_enqueue_voice'){run.voice_job_id='tts-job';return{data:'tts-job'}}
        if(name==='std_shopping_submit_render'){run.render_job_id=args.p_job.id;assets.push(args.p_job);project.submitted_at='fixture-submitted';project.status='review_requested';project.progress_payload.shopping_submission_run_id=run.id;project.updated_at='r'+(++revision);return{data:true}}
        if(name==='std_shopping_adopt_final'){assets.push(args.p_final);return{data:true}}
        assert.equal(name,'std_shopping_production_boundary');boundaries.push(args)
        assert.equal(args.p_project_revision,project.updated_at)
        for(const a of args.p_assets)assets.push({...a,status:'uploaded'})
        Object.assign(run,args.p_run_patch)
        Object.assign(project.project_payload,args.p_payload);Object.assign(project.progress_payload,args.p_progress)
        if(Object.keys(args.p_payload).length||Object.keys(args.p_progress).length)project.updated_at='r'+(++revision)
        return{data:true}
    }}
    const overrides={
        './supabaseAdmin':{supabaseAdmin:db},'./stdAiChatProductionPlans':{ProductionPlanError:class extends Error{constructor(s,status){super(s);this.status=status}}},
        './stdShoppingSettings':{isShoppingAutomation:()=>true},'./stdProjectAssets':{loadStdProjectAssets:async()=>({data:assets})},
        './stdContentIdentity':{selectNarrationAsset:()=>assets.find(a=>a.id===project.progress_payload.tts_asset_id),assetMatchesContentRevision:()=>true,projectContentIdentity:()=>({project_id:project.id})},
        './stdAiChatVoicePlan':{voiceSpeechHash:()=>media.shoppingHash(project.project_payload.script)},'./stdTtsJobs':{ttsJobFingerprint:media.shoppingHash,ttsSourceHash:media.shoppingHash},
        './gcsStorage':{gcsBucketName:()=> 'fixture',uploadGcsBuffer:async({objectPath,buffer})=>storage.set(objectPath,buffer),downloadGcsObject:async({objectPath})=>objectPath.endsWith('/final.mp4')?mp4:storage.get(objectPath)},
        './stdOutputFormat':{outputSubtitleDefaults:()=>({})},'./stdFlowProduction':{advanceFlowClips:async()=>flowPending?'선택 영상 생성 중':null},
        './stdScenePanelSource':{scenePanelSource:()=>({image})},'./stdSceneMedia':{storageSourceForAsset:a=>({gcsBucket:'fixture',gcsPath:a.metadata.gcs_path||a.id})},
        './stdRenderQueue':{enqueueStdProjectRender:async()=>{renderCount++}},'./stdShoppingMedia':media,
        './stdShoppingRenderRecovery':load('lib/stdShoppingRenderRecovery.ts'),
        './shoppingProductVisuals':load('lib/shoppingProductVisuals.ts'),
        './shoppingUgc':load('lib/shoppingUgc.ts'),
    }
    const out={},code=ts.transpileModule(fs.readFileSync('lib/stdShoppingFinish.ts','utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText
    new Function('exports','require',code)(out,id=>overrides[id]||require(id))
    const checkpoint=async patch=>Object.assign(run,patch)
    await out.advanceShoppingFinish(run,checkpoint);assert.equal(run.voice_phase,'synthesize')
    await out.advanceShoppingFinish(run,checkpoint);assert.equal(run.stage,'voice');assert.equal(boundaries.length,0)
    voiceStatus='completed';project.progress_payload.tts_asset_id=audio.id;assets.push(audio)
    await out.advanceShoppingFinish(run,checkpoint);assert.equal(run.stage,'postproduction')
    assert.equal(run.voice_review.paid_voice_review,false);assert.equal(run.voice_review.perceptual_review,'not_performed')
    await out.advanceShoppingFinish(run,checkpoint);assert.match(run.detail,/영상/);assert.equal(renderCount,0)
    flowPending=false
    await out.advanceShoppingFinish(run,checkpoint)
    const cover=project.project_payload.shorts_cover_design;assert.equal(cover.width,1080);assert.equal(cover.height,1920)
    assert.notEqual(cover.background_asset_id,cover.final_asset_id)
    for(const id of [cover.background_asset_id,cover.final_asset_id]){const asset=assets.find(a=>a.id===id),bytes=storage.get(asset.metadata.gcs_path);const decoded=await sharp(bytes).metadata();assert.equal(decoded.width,1080);assert.equal(decoded.height,1920);assert.equal(media.shoppingHash(bytes),asset.metadata.sha256)}
    await out.advanceShoppingFinish(run,checkpoint);assert(run.render_job_id);assert.equal(renderCount,0)
    await out.advanceShoppingFinish(run,checkpoint);assert.equal(run.stage,'render');assert.equal(renderCount,1)
    const original=project.project_payload.script;project.project_payload.script+='변경'
    await assert.rejects(()=>out.advanceShoppingFinish(run,checkpoint),/변경/);assert.notEqual(run.state,'completed')
    project.project_payload.script=original
    await out.advanceShoppingFinish(run,checkpoint)
    assert.equal(run.state,'completed');assert.equal(run.final_sha256,media.shoppingHash(mp4))
    const final=assets.find(a=>a.id===run.final_asset_id);assert.equal(final.metadata.review.final_voice_sha256,audio.metadata.sha256)
    assert.equal(final.metadata.review.perceptual_voice_review,'not_performed');assert.equal(final.mime_type,'video/mp4')
})
