const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'),ts=require('typescript')
const load=require('./load-ts-module.cjs')
const {travelUrl,parseTravelPage,previewTravel}=load('lib/travelSource.ts')
const hotel='https://www.yeogi.com/domestic-accommodations/46558', trip='https://experiences.myrealtrip.com/products/6316335'
const ld=data=>'<script type="application/ld+json">'+JSON.stringify(data)+'</script>'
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
function setup(){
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
    deps['./stdShoppingProduction']=mod('stdShoppingProduction',deps)
    const {startTravel}=mod('travelProduction',deps)
    const target={account_id:'UC1',account_revision:1,settings_revision:2}
    const service={travelChannel:async()=>({target}),store:{get:async()=>({}),unpack:()=>({settings:load('lib/socialPublishing.ts').socialDefaults('youtube')})}}
    const input={url:hotel,id:uid,name:'제주 여행',description:'제주 시내',rights:true,confirmed:true,seconds:30,youtube:null,photos:[{uploaded:true,sha256:'a'.repeat(64),mime_type:'image/jpeg'}]}
    return {start:b=>startTravel('me',{...input,...b},service),target,runs:()=>starts,plan:()=>plan}
}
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
    assert.equal(s.product_url,hotel);assert.equal(s.video_scene_count,0)
    assert.equal(t.runs(),2)
    if(process.env.TRAVEL_TEST_PLAN)fs.writeFileSync(process.env.TRAVEL_TEST_PLAN,JSON.stringify(plan))
})
