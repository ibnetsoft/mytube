const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript')
const lib=require('./load-ts-module.cjs')
const id='60271236-6c46-403d-8aaf-65b9aeca0f35', revision='6ee7ed14-4252-44bc-9803-ca97ee0226bf'
const url='https://example.test/api/std/projects/'+id+'/scene-panels?scene=18'
const rect={x:0,y:0,w:.5,h:.5}
const composition={version:1,panels:[{id:'eye',name:'눈',crop:rect,frame:rect,fit:'contain',start:0}],caption:'손목은 왜 그래?',captionStart:.93}
function fixture(){
    const state={owner:true,logged:true,saves:[],sqlError:null},scene={id:'row',scene_number:18,metadata:{},updated_at:'2026-01-01T00:00:00Z'}
    const project={id,scene_ae_editing:true,updated_at:scene.updated_at,project_payload:{}}
    const images=[{id:'asset',project_id:id,scene_number:18,asset_type:'image',status:'assigned',metadata:{gcs_bucket:'fixture',gcs_path:'test18.png'}}]
    const db={async rpc(name,args){
        if(name==='std_scene_ae_project')return {data:state.owner?project:null}
        assert.equal(name,'std_save_scene_panels'); state.saves.push(args)
        return {data:state.sqlError?{error:state.sqlError}:{success:true,revision,updated_at:project.updated_at}}
    },from(table){
        const chain={select(){return chain},eq(){return chain},in(){return chain},or(){return chain},order(){return chain},maybeSingle(){return Promise.resolve({data:scene})},
            then(resolve){return resolve({data:table==='std_project_assets'?images:[]})}}
        return chain
    }}
    const deps={'next/server':{NextResponse:Response},'@/lib/stdWeb':{requireStdUser:async()=>state.logged?{ok:true,requester:{email:'owner'}}:{response:Response.json({}, {status:401})}},'@/lib/supabaseAdmin':{supabaseAdmin:db}}
    const route={}
    new Function('exports','require',ts.transpileModule(fs.readFileSync('app/api/std/projects/[projectId]/scene-panels/route.ts','utf8'),{compilerOptions:{module:1,target:9}}).outputText)(route,key=>deps[key]||lib(key.replace('@/','')+'.ts'))
    return {state,project,scene,images,get:()=>route.GET(new Request(url),{params:{projectId:id}}),
        put:body=>route.PUT(new Request(url,{method:'PUT',body:JSON.stringify(body)}),{params:{projectId:id}})}
}
test('authenticated panel editor reads its bound original and saves BlackHan caption / coordinates atomically',async()=>{
    const f=fixture(),opened=await (await f.get()).json()
    assert.equal(opened.image_url,'/api/std/assets/gcs-file?bucket=fixture&path=test18.png')
    assert.equal(opened.revision,null);assert.equal(opened.source_asset_id,'asset')
    const body={scene:18,base:null,composition,source_asset_id:opened.source_asset_id,source_fingerprint:opened.source_fingerprint}
    assert.equal((await f.put(body)).status,200);assert.equal(f.state.saves.length,1)
    assert.deepEqual(f.state.saves[0].p_plan,composition);assert.equal(f.state.saves[0].p_source_id,'asset')
    f.state.sqlError='stale';assert.equal((await f.put(body)).status,409)
    f.state.sqlError=null
    assert.equal((await f.put({...body,composition:{...composition,caption:'😀'}})).status,400)
    assert.equal((await f.put({...body,source_asset_id:'another-cut'})).status,409)
    assert.equal((await f.put({...body,source_fingerprint:undefined})).status,409)
    assert.equal(f.state.saves.length,2)
    f.images[0].metadata.gcs_path='replaced.png'
    assert.equal((await f.put(body)).status,409);assert.equal(f.state.saves.length,2)
})
test('stale composition is hidden, a cleared tombstone survives source loss, and owner/scope are required',async()=>{
    const f=fixture(),initial=await(await f.get()).json()
    f.scene.metadata={scene_panel_composition:composition,panel_composition_revision:revision,panel_source_asset_id:'asset',panel_source_fingerprint:initial.source_fingerprint}
    assert.deepEqual((await(await f.get()).json()).composition,composition)
    f.images.length=0
    const stale=await(await f.get()).json()
    assert.equal(stale.image_url,null);assert.equal(stale.composition,null);assert.equal(stale.stale_source,true);assert.equal(stale.revision,revision)
    assert.equal((await f.put({base:revision,scene:18,composition:null})).status,200)
    f.project.scene_ae_editing=false;assert.equal((await f.get()).status,409)
    f.state.owner=false;assert.equal((await f.get()).status,404)
    f.state.logged=false;assert.equal((await f.get()).status,401);assert.equal(f.state.saves.length,1)
})
test('Thai automatic panel labels and verbatim user names survive validation and persistence',async()=>{
    const {stdUiText}=lib('lib/stdUiText.ts'),{panelDisplayName}=lib('lib/stdPanelComposition.ts')
    const f=fixture(),initial=await(await f.get()).json(),ui=(key,values)=>stdUiText('th',key,values)
    const base=composition.panels[0]
    const plan={...composition,panels:[{...base,id:'main',name:'기본 패널'},
        {...base,id:'panel-2',name:'패널 2',nameMode:'custom'},{...base,id:'panel-3',name:'직접 입력한 이름'}]}
    assert.equal((await f.put({scene:18,base:null,source_asset_id:initial.source_asset_id,source_fingerprint:initial.source_fingerprint,composition:plan})).status,200)
    const saved=f.state.saves[0].p_plan
    assert.deepEqual(saved,plan)
    assert.deepEqual(saved.panels.map(panel=>panelDisplayName(panel,ui)),['ช่องภาพหลัก','패널 2','직접 입력한 이름'])
    assert.equal(panelDisplayName({...base,id:'panel-2',name:'패널 2'},ui),'ช่องภาพ 2')
    assert.equal(saved.caption,'손목은 왜 그래?')
})
test('legacy Wuxia panel source honors actual review state and bound SHA in both read and freeze paths',()=>{
    const f=fixture(),{scenePanelSource}=lib('lib/stdScenePanelSource.ts')
    const sha='b'.repeat(64),cut={scene_number:18,cut_id:'CUT_018',source_image_sha256:sha,gcs_bucket:'fixture',gcs_path:'18.png'}
    f.project.project_payload={image_style:'wuxia_webtoon',structure:{scenes:[cut],excluded_image_cut_ids:[]}}
    assert.equal(scenePanelSource(f.project,f.scene,f.images),null)
    cut.anatomy_review={source_sha256:sha,verdict:'pass'}
    assert.equal(scenePanelSource(f.project,f.scene,f.images).image.metadata.sha256,sha)
    f.project.topic_queue_id=3445
    f.project.project_payload.strict_content_identity=true
    assert.equal(scenePanelSource(f.project,f.scene,[]).image.metadata.sha256,sha)
    cut.image_use_status='uncertain';assert.equal(scenePanelSource(f.project,f.scene,f.images),null)
})
test('partial or legacy panel output never supersedes native verified compositions',()=>{
    const {matchingPanelReceipt}=lib('lib/stdPanelRenderReceipt.ts')
    assert.equal(matchingPanelReceipt(null,null,{}),true)
    for(const result of [{},{panel_renderer:'ae_scene_panels/v1'},{panel_renderer:'ae_scene_panels/v1',panel_source_asset_id:'other',panel_composition_revision:revision}]){
        assert.equal(matchingPanelReceipt('source',revision,result),false)
    }
    assert.equal(matchingPanelReceipt('source',revision,{panel_renderer:'ae_scene_panels/v1',panel_source_asset_id:'source',panel_composition_revision:revision}),true)
})
