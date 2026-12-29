const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'),ts=require('typescript')
const load=require('./load-ts-module.cjs')
const {travelUrl,parseTravelPage,previewTravel}=load('lib/travelSource.ts')
const hotel='https://www.yeogi.com/domestic-accommodations/46558', trip='https://experiences.myrealtrip.com/products/6316335'
const ld=data=>'<script type="application/ld+json">'+JSON.stringify(data)+'</script>'
const ratings=(score=9,count=30,points=[8,10],scale=10)=>({
    aggregateRating:{ratingValue:score,bestRating:scale,reviewCount:count},
    review:points.map(ratingValue=>({reviewRating:{ratingValue,bestRating:scale}}))
})
const listing=(data,url=hotel)=>Buffer.from(ld({'@type':'Hotel',name:'제주 여행',url,image:'/main.jpg',...data}))
test('travel requires overall and public review averages of 90% and 30 written reviews',()=>{
    const passes=data=>parseTravelPage(listing(data),hotel).reviews.eligible
    assert.ok(passes(ratings()))
    assert.ok(passes(ratings('4.5','30',[4,5],5)))
    for(const bad of [ratings(8.99),ratings(10,29),ratings(10,30,[8.99]),ratings(9,569,[7.3,7.7,2.7,9.3,10]),
        ratings(9,30,[]),ratings(9,30,[10,null]),ratings(11),ratings(5,30,[5],6),ratings(9,30.5),
        {starRating:{ratingValue:5},review:ratings().review},
        {...ratings(),review:[{reviewRating:{ratingValue:10}},{}]},
        {...ratings(),aggregateRating:{ratingValue:10,bestRating:10,ratingCount:100}},
        {...ratings(),aggregateRating:{ratingValue:5,reviewCount:100}}])assert.equal(passes(bad),false)
})
test('a rejected listing never downloads photos or borrows a different product rating',async()=>{
    const raw=Buffer.concat([listing(ratings(9,30,[])),listing(ratings(),hotel+'1')])
    let calls=0
    const r=await previewTravel(hotel,async()=>{calls++;return {raw,source:{final_url:hotel}}})
    assert.equal(r.reviews.eligible,false)
    assert.equal(calls,1);assert.deepEqual(r.photos,[])
})
test('only the matching MyRealTrip tour can supply the individual score',()=>{
    const check=(productNos,score)=>{
        const travelerReview={statistic:{productNos},representReview:{score,comment:'private sample'}}
        const partitions=[{key:'REVIEW',partitionData:{travelerReview}}]
        const queries=[{queryKey:['experienceProduct','item',6316335],state:{data:{data:{partitions}}}}]
        const raw=listing(ratings(4.7,130,[],5),trip)+'<script id="__NEXT_DATA__">'+JSON.stringify({props:{pageProps:{dehydratedState:{queries}}}})+'</script>'
        const product=parseTravelPage(Buffer.from(raw),trip)
        assert.doesNotMatch(JSON.stringify(product),/private sample/)
        return product.reviews.eligible
    }
    assert.ok(check(['6316335'],5))
    assert.equal(check(['6316335'],4),false)
    assert.equal(check(['1'],5),false)
    assert.equal(check(['6316335','2'],5),false)
})
test('only individual HTTPS travel products, no search, credentials, share parameters or untrusted redirects',async()=>{
    assert.equal(travelUrl(hotel+'/?checkin=2026-05-02&track=123#info').url,hotel)
    assert.equal(travelUrl('https://accommodation.myrealtrip.com/union/products/1283367').kind,'숙소')
    for (const bad of [hotel.replace('www.yeogi.com','www.yeogi.com.evil.example'),hotel.replace('https:','http:'),hotel.replace('www','user:pass@www'),trip.replace('6316335',''),trip+'/offers','https://127.0.0.1/products/4'])
        assert.throws(()=>travelUrl(bad))
    await assert.rejects(previewTravel(hotel,async()=>({source:{final_url:trip}})),/다른 상품/)
})
test('hotel facts and photo identity exclude reviews, offers and unrelated products',()=>{
    const body=ld({'@type':'Hotel',url:hotel,name:'제주 호텔',image:['/main.jpg','/main.jpg?v=2'],review:'좋아요',offers:{price:12345},address:{streetAddress:'제주시'},amenityFeature:[{name:'수영장',value:true},{name:'온천',value:false}]})+
        ld({'@type':'Hotel',url:hotel+'1',name:'다른 호텔',image:'/other.jpg'})
    const r=parseTravelPage(Buffer.from(body),hotel)
    assert.equal(r.name,'제주 호텔')
    assert.deepEqual(r.images,['https://www.yeogi.com/main.jpg'])
    assert.match(r.description,/제주시/);assert.match(r.description,/수영장/);assert.doesNotMatch(r.description,/12345|온천|좋아요/)
    assert.throws(()=>parseTravelPage(Buffer.from(body),hotel+'2'))
    assert.throws(()=>parseTravelPage(Buffer.from('<title>Cloudflare</title>'),trip))
})
test('MyRealTrip tours select the correct itinerary and non-review pictures',()=>{
    const query=(id,type,data)=>({queryKey:['experienceProduct',type,id],state:{data:{data}}})
    const queries=[query(6316335,'header',{images:[{type:'NON_REVIEW',url:'/main.jpg'},{type:'REVIEW',url:'/private.jpg'}]}),
        query(6316335,'item',{partitions:[{key:'ITINERARIES',partitionData:{itineraries:[{slots:[{title:'공항 픽업'},{title:'해변 산책'}]}]}}]}),
        query(1,'header',{images:[{type:'NON_REVIEW',url:'/other.jpg'}]})]
    const body=ld({'@type':'Product',name:'제주 투어',url:trip})+'<script id="__NEXT_DATA__">'+JSON.stringify({props:{pageProps:{dehydratedState:{queries}}}})+'</script>'
    const r=parseTravelPage(Buffer.from(body),trip)
    assert.match(r.description,/공항 픽업 → 해변 산책/);assert.deepEqual(r.images,['https://experiences.myrealtrip.com/main.jpg'])
})
function mod(name,mocks){
    const out={},code=ts.transpileModule(fs.readFileSync('lib/'+name+'.ts','utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText
    new Function('exports','require',code)(out,id=>mocks[id]??(id.startsWith('.')?load('lib/'+id+'.ts'):require(id)))
    return out
}
const uid='01234567-1234-4321-8765-123456789012'
function setup(reviewData=ratings()){
    let product,plan,starts=0
    class ProductionPlanError extends Error {}
    const full=load('lib/stdAiChatFullProduction.ts')
    const deps={'./stdAiChatProductionPlans':{ProductionPlanError,saveProductionPlan:async(owner,p)=>{
        plan=full.validatedFullProductionSettings(p.settings)
        return {plan:{...p,settings_sha256:'fake'}}
    }},'./supabaseAdmin':{supabaseAdmin:{
        from(){return this},select(){return this},eq(){return this},maybeSingle:async()=>({data:{id:uid}}),
        rpc:async(name,args)=>{assert.equal(name,'std_shopping_production_start');assert.equal(args.p_owner,'me');starts++;return {data:{id:uid}}}
    }},'./stdCommerceIntegration':{
        commerceConnections:async()=>({items:[{external_store_id:'air-travel-shorts-v1',id:uid,expires_at:'2099-01-01'}]}),
        saveCommerceProduct:async(p,b)=>{assert.equal(p.owner,'me');product=b.product;return{id:uid,revision:1}},
        commerceProduct:async()=>({product,revision:1,connection_id:uid})},
        './socialPublishingService':{},'./socialPublishingStore':{socialKey:()=>''},
        './gcsStorage':{getGcsObjectMetadata:async()=>({size:50000,contentType:'image/jpeg'}),getGcsConfig:async()=>({bucketName:'unit-test'})}}
    deps['./travelSource']={travelUrl,readTravelProduct:async url=>parseTravelPage(listing(reviewData,url),url)}
    deps['./stdShoppingProduction']=mod('stdShoppingProduction',deps)
    const {startTravel}=mod('travelProduction',deps)
    const target={account_id:'UC1',account_revision:1,settings_revision:2}
    const service={travelChannel:async()=>({target}),store:{get:async()=>({}),unpack:()=>({settings:load('lib/socialPublishing.ts').socialDefaults('youtube')})}}
    const input={url:hotel,id:uid,name:'제주 여행',description:'제주 시내',rights:true,confirmed:true,seconds:30,youtube:null,photos:[{uploaded:true,sha256:'a'.repeat(64),mime_type:'image/jpeg'}]}
    return {start:b=>startTravel('me',{...input,...b},service),target,runs:()=>starts,plan:()=>plan}
}
test('server rechecks eligibility even with uploaded assets and forged client scores',async()=>{
    for(const bad of [ratings(8),ratings(9,29),ratings(9,30,[]),ratings(9,50,[7,8])]){
        const t=setup(bad)
        await assert.rejects(t.start({reviews:{eligible:true},...ratings()}),/후기/)
        assert.equal(t.runs(),0);assert.equal(t.plan(),undefined)
    }
})
test('approved asset and Korean script settings reach actual shopping contract, render and separate YouTube scope',async()=>{
    const t=setup()
    for(const b of [{confirmed:false},{rights:false},{photos:[]},{seconds:0},{youtube:{...t.target,account_revision:3}}])await assert.rejects(t.start(b))
    assert.equal(t.runs(),0)
    await t.start({})
    assert.equal(t.plan().script.shopping.publication_scope,'save_only')
    await t.start({youtube:t.target})
    const plan=t.plan(),s=plan.script.shopping
    assert.equal(plan.script.category,'여행 쇼츠');assert.equal(plan.delivery.target,'render')
    assert.equal(s.publication_scope,undefined);assert.deepEqual(s.travel.youtube,t.target)
    assert.equal(s.product_source.product.assets[0].id,'upload-'+'a'.repeat(64))
    assert.equal(s.product_url,hotel);assert.equal(s.video_scene_count,5)
    assert.equal(s.image_count,5);assert.equal(s.travel.profile,'travel_vlog/v1')
    assert.equal(s.music,'travel_original')
    assert.equal(t.runs(),2)
    if(process.env.TRAVEL_TEST_PLAN)fs.writeFileSync(process.env.TRAVEL_TEST_PLAN,JSON.stringify(plan))
})


test('travel duration drives only reviewed Flow cuts, without changing old shopping defaults',async()=>{
    const t=setup(),{validatedShoppingSettings}=load('lib/stdShoppingSettings.ts')
    for(const [seconds,count] of [[15,3],[30,5],[45,8]]){
        await t.start({seconds,url:trip})
        const s=t.plan().script.shopping
        assert.equal(s.travel.platform,'마이리얼트립')
        assert.equal(s.image_count,count);assert.equal(s.video_scene_count,count)
        assert.throws(()=>validatedShoppingSettings({...s,video_scene_count:0}))
        assert.throws(()=>validatedShoppingSettings({...s,travel:undefined}))
        const old=validatedShoppingSettings({...s,travel:{platform:s.travel.platform,youtube:null},music:'none',video_scene_count:0})
        assert.equal(old.music,'none')
    }
})

test('travel project binds the approved instrumental and expressive Korean v3 cues to this run only',async()=>{
    const t=setup();await t.start({})
    const run={id:uid,plan:{settings:t.plan()},stage:'voice'}
    const project={id:uid,status:'in_progress',project_payload:{subtitles:[{text:'이게 뭘까요?'},{text:'창가를 봐요.'}]}}
    let bytes,asset,body
    const db={from(){return this},select(){return this},eq(){return this},async single(){return {data:project}},
        async rpc(name,args){
            if(name==='std_ai_chat_enqueue_voice')body=args.p_body
            else {assert.equal(name,'std_shopping_production_boundary');Object.assign(project.project_payload,args.p_payload);asset=args.p_assets[0]}
            return {data:true}
        }}
    const deps={'./supabaseAdmin':{supabaseAdmin:db},'./stdAiChatProductionPlans':{},'./stdProjectAssets':{loadStdProjectAssets:async()=>({data:[]})},
        './stdContentIdentity':{},'./stdAiChatVoicePlan':{},'./stdTtsJobs':{ttsJobFingerprint:()=>'',ttsSourceHash:()=>''},
        './gcsStorage':{gcsBucketName:()=> 'test',uploadGcsBuffer:async b=>{bytes=b.buffer},downloadGcsObject:async()=>bytes},
        './stdFlowProduction':{},'./stdScenePanelSource':{},'./stdSceneMedia':{},'./stdRenderQueue':{}}
    const m=mod('stdShoppingFinish',deps)
    await m.prepareShoppingProject(run,uid)
    assert.equal(asset.metadata.production_run_id,uid)
    assert.equal(load('lib/stdAudioMix.ts').audioAssetRole(asset),'bgm')
    assert.equal(project.project_payload.render_settings.bgm_asset_id,asset.id)
    assert.ok(bytes.length>100000)
    await m.advanceShoppingFinish(run,()=>{})
    assert.equal(body.voice_id,'n2fbxG88jqAoaVPUy3IG')
    assert.equal(body.model_id,'eleven_v3');assert.equal(body.stability,.5);assert.equal(body.similarity_boost,.8)
    const segment=body.voice_segments[0]
    assert.equal(segment.text,'이게 뭘까요?')
    const {performanceTextForChunk}=load('lib/stdVoicePerformance.ts')
    assert.equal(performanceTextForChunk(segment.text,segment.text,0,segment.performance),'[curious] 이게 뭘까요?')
})

test('travel runs validate the full recorded clock before submitting any portrait generation',async()=>{
    const t=setup();await t.start({})
    const scenes=Array.from({length:5},(_,i)=>({scene_number:i+1}))
    let end=33,body
    const db={from(table){this.table=table;return this},select(){return this},eq(){return this},order(){return this},in(){return this},
        async limit(){return {data:this.table==='std_project_scenes'?scenes:[]}}}
    const m=mod('stdFlowProduction',{'./supabaseAdmin':{supabaseAdmin:db},
        './stdScenePanelSource':{scenePanelSource:()=>({url:'fixture'})},
        './stdSceneVideoRequests':{generationMimeFor:()=>'',submitPromptRequest:async req=>{body=await req.json();return Response.json({job:{batch_id:uid}})}},
        './stdRecordedSceneClock':{lipSyncSceneStarts:()=>[0,4.7,11,17,24],recordedSceneClockEnd:()=>end},
        './stdContentIdentity':{},'./stdFlowAllScenes':{}})
    const run={id:uid,plan:{settings:t.plan()},scene_count:5}
    const shots=scenes.map(s=>({...s,source_sha256:'b'.repeat(64),camera:{kind:'push_in'},source_evidence:'fixture',
        travel_profile:'travel_vlog/v1',ai_video:true,video_prompt:'approach the entrance'}))
    const project={id:uid,project_payload:{render_settings:{output_format:{version:1,mode:'shorts',aspect_ratio:'9:16'}},
        structure:{shopping_product_visual_plan:{contract:'shopping_product_visual_plan/v1',shots}}}}
    await assert.rejects(m.advanceFlowClips(run,project,{}),/8초/)
    assert.equal(body,undefined)
    end=30
    await m.advanceFlowClips(run,project,{})
    assert.equal(body.duration,5);assert.equal(body.camera,'follow');assert.equal(body.aspect,'9:16')
    assert.equal(body.existing_prompt,'approach the entrance')
})
