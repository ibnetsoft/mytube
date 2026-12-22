const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript')
const load=require('./load-ts-module.cjs'),settings=load('lib/stdShoppingSettings.ts'),assets=load('lib/shoppingAssetLibrary.ts')
const base=()=>({contract:settings.SHOPPING_AUTOMATION_CONTRACT,product_url:'https://shop.example.com/product/1',audience:'출근하는 30대',selling_points:'가벼운 구성',product_details:'',format:'auto',visual_style:'auto',look:'clean_studio',length_mode:'fixed',target_seconds:30,assets:assets.defaultAssetSelection(),paid_voice_review:false,music:'none'})

test('explicit save-only applies to original-video campaigns while omitted commerce publication policy is preserved',()=>{
    const value={...base(),source_strategy:'product_originals',source_video_policy:'auto'}
    assert.equal(settings.validatedShoppingSettings({...value,publication_scope:'save_only'}).publication_scope,'save_only')
    assert.equal(settings.validatedShoppingSettings(value).publication_scope,undefined)
    assert.throws(()=>settings.validatedShoppingSettings({...value,publication_scope:'publish_everywhere'}))
})
test('shopping settings validate scope, length and public URL without changing normal script rules',()=>{
    assert.equal(settings.validatedShoppingSettings(base()).target_seconds,30)
    assert.equal(settings.validatedShoppingSettings({...base(),length_mode:'auto',selling_points:'a\nb\nc\nd',target_seconds:120}).target_seconds,45)
    for(const url of ['file:///tmp/file','http://127.1','https://10.2.3.4/x','https://172.16.0.2','https://100.64.0.1','https://user:pw@shop.example.com','https://shop.example.com:8443'])assert.throws(()=>settings.validatedShoppingSettings({...base(),product_url:url}))
    for(const patch of [{target_seconds:9},{target_seconds:181},{paid_voice_review:true},{music:'auto'},{format:'fake'},{look:'fake'}])assert.throws(()=>settings.validatedShoppingSettings({...base(),...patch}))
    const script=load('lib/stdAiChatProduction.ts'),full=load('lib/stdAiChatFullProduction.ts')
    const old={...script.scriptDefaults(),title:'롱폼',category:'이야기'}
    assert.deepEqual(script.validatedScriptSettings(old),old)
    assert.throws(()=>script.validatedScriptSettings({...old,unknown:'x'}))
    const plan={script:{...old,shopping:base()},voice:{strategy:'shopping_automatic',notes:''},delivery:{target:'render',channel_id:null,visibility:'private'},allowed_stages:['script','images','voice','postproduction','render']}
    assert.equal(full.validatedFullProductionSettings(plan).script.shopping.target_seconds,30)
    assert.throws(()=>full.validatedFullProductionSettings({...plan,script:old}))
    assert.throws(()=>full.validatedFullProductionSettings({...plan,voice:{strategy:'audition_select',notes:''}}))
})

function studio(){
    const slots=[],requests=[];let cursor=0,tree,fail=true
    const react={useState(v){const i=cursor++;if(!(i in slots))slots[i]=v;return[slots[i],x=>slots[i]=typeof x==='function'?x(slots[i]):x]},useRef(v){const i=cursor++;if(!(i in slots))slots[i]={current:v};return slots[i]},useCallback:fn=>fn,useEffect(){}}
    const out={},code=ts.transpileModule(fs.readFileSync('components/ShoppingShortsStudio.tsx','utf8'),{compilerOptions:{module:1,target:9,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText
    const transport=async(url,options={})=>{if(options.method==='POST'){requests.push(JSON.parse(options.body));return{ok:!fail,json:async()=>fail?{error:'fixture interruption'}:{id:'fixture'}}}return{ok:true,json:async()=>({items:[]})}}
    new Function('exports','require','fetch','FormData',code)(out,id=>{if(id==='react')return react;if(id==='react/jsx-runtime')return require(id);if(id.startsWith('@/lib/'))return load('lib/'+id.split('/').at(-1)+'.ts');return{__esModule:true,default:()=>null}},transport,class{constructor(form){this.get=k=>form.fields[k]??null}})
    const descendants=n=>!n||typeof n!=='object'?[]:[n,...[n.props?.children].flat(Infinity).flatMap(descendants)]
    const render=()=>{cursor=0;tree=out.default({headers:{Authorization:'fixture'}});return descendants(tree)}
    render();return{render,requests,succeed(){fail=false},change(label,value){render().find(n=>n.props?.['aria-label']===label).props.onChange({target:{value}})},submit:()=>render().find(n=>n.type==='form').props.onSubmit({preventDefault(){},currentTarget:{fields:{shopping_title:'의류 테스트'}}})}
}
test('studio explicit start is idempotent, sends all creative settings and does not require another stage approval',async()=>{
    const ui=studio();ui.change('상품 페이지 URL','https://shop.example.com/product/1')
    const nodes=ui.render();assert(nodes.some(n=>n.props?.['aria-label']==='최종 제작 설정'))
    await Promise.all([ui.submit(),ui.submit()]);assert.equal(ui.requests.length,1)
    const first=ui.requests[0];assert.equal(first.confirmed,true);assert.equal(first.settings.paid_voice_review,false);assert.equal(first.settings.publication_scope,'save_only');assert.equal(first.settings.product_url,'https://shop.example.com/product/1');assert.equal(first.settings.target_seconds,30)
    await ui.submit();assert.equal(ui.requests[1].id,first.id)
    ui.succeed();await ui.submit();assert.equal(ui.requests[2].id,first.id)
    ui.change('상품 페이지 URL','https://shop.example.com/product/2');await ui.submit();assert.notEqual(ui.requests[3].id,first.id)
})

test('MP4 validation refuses absent audio, wrong aspect and truncated containers',()=>{
    const {shoppingMp4Info}=load('lib/stdShoppingMedia.ts')
    assert.throws(()=>shoppingMp4Info(Buffer.from('not a video')))
    const box=(name,body)=>{const head=Buffer.alloc(8);head.writeUInt32BE(8+body.length);head.write(name,4);return Buffer.concat([head,body])}
    const track=(kind,w,h)=>{const tk=Buffer.alloc(84);tk.writeUInt32BE(w*65536,76);tk.writeUInt32BE(h*65536,80);const hd=Buffer.alloc(24);hd.write(kind,8);const md=Buffer.alloc(24);md.writeUInt32BE(1000,12);md.writeUInt32BE(30000,16);return box('trak',Buffer.concat([box('tkhd',tk),box('mdia',Buffer.concat([box('mdhd',md),box('hdlr',hd)]))]))}
    const movie=(w,h,audio=true)=>Buffer.concat([box('ftyp',Buffer.from('isom0000')),box('mdat',Buffer.alloc(32)),box('moov',Buffer.concat([track('vide',w,h),...(audio?[track('soun',0,0)]:[])]))])
    assert.equal(shoppingMp4Info(movie(1080,1920)).duration_seconds,30)
    assert.throws(()=>shoppingMp4Info(movie(1920,1080)));assert.throws(()=>shoppingMp4Info(movie(1080,1920,false)));assert.throws(()=>shoppingMp4Info(movie(1080,1920).subarray(0,-2)))
})

test('shopping start rejects an unregistered profile before saving or generating',async()=>{
    let profile=null,saved=0,started=0,lookedUp
    class PlanError extends Error{constructor(message,status){super(message);this.status=status}}
    const mocks={'./stdAiChatProduction':load('lib/stdAiChatProduction.ts'),'./stdAiChatFullProduction':{FULL_PRODUCTION_CONTRACT:'ai_chat_full_production_settings/v1'},
        './stdShoppingSettings':settings,'./stdAiChatProductionPlans':{ProductionPlanError:PlanError,saveProductionPlan:async()=>{saved++;return{plan:{id:'fixture',settings_sha256:'a'.repeat(64)}}}},
        './supabaseAdmin':{supabaseAdmin:{from(table){assert.equal(table,'profiles');return{select(){return this},eq(key,value){assert.equal(key,'email');lookedUp=value;return this},maybeSingle:async()=>({data:profile})}},rpc:async(name)=>{assert.equal(name,'std_shopping_production_start');started++;return{data:{id:'fixture-run'}}}}}}
    const out={},code=ts.transpileModule(fs.readFileSync('lib/stdShoppingProduction.ts','utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText
    new Function('exports','require',code)(out,id=>mocks[id]||require(id))
    await assert.rejects(()=>out.startShoppingProduction('fixture@example.invalid',{confirmed:true,settings:base()}),e=>e.status===403)
    assert.equal(saved,0);assert.equal(started,0);assert.equal(lookedUp,'fixture@example.invalid')
    profile={id:'registered-fixture'}
    assert.equal((await out.startShoppingProduction('fixture@example.invalid',{confirmed:true,settings:base()})).started,true)
    assert.equal(saved,1);assert.equal(started,1)
})
