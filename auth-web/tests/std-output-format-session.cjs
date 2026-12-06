const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript')
const source=fs.readFileSync('app/std/page.tsx','utf8'),file=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
let action
function visit(node){
    if(ts.isJsxSelfClosingElement(node)&&node.tagName.getText(file)==='StdOutputFormatControl'){
        const prop=node.attributes.properties.find(p=>p.name?.getText(file)==='onSave')
        action=prop.initializer.expression.getText(file)
    }
    ts.forEachChild(node,visit)
}
visit(file);assert(action,'Find the actual page save callback')
const format={version:1,mode:'shorts',aspect_ratio:'9:16'}
const settings={output_format:format,subtitle_pos_y:20,std_image_template_enabled:true,std_template_text_layers:[{text:'keep'}]}
const gate=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}}
function fixture(needsSave=false){
    const response=gate(),saveGate=gate(),state={fetches:0,localWrites:0,subtitleWrites:[],positionWrites:[]}
    const context={
        selectedProject:{project:{id:'original',project_payload:{}}},mediaScopeRef:{current:{session:'session'}},subtitleActiveProjectRef:{current:'original'},
        outputFormatForProject:()=>({version:1,mode:'longform',aspect_ratio:'16:9'}),navigationConfigRef:{current:{needsSave:()=>needsSave}},handleSaveSubtitles:()=>saveGate.promise,
        fetch:async()=>{state.fetches++;return response.promise},authedJsonHeaders:{},
        setSelectedProject:()=>{state.localWrites++},rememberProjectState:()=>{},setSubPosY:n=>state.positionWrites.push(n),
        templateOverlaySettings:async s=>s,speechSubtitlesRef:{current:[{text:'original voice',voice_id:'approved'}]},
        persistVrewVoiceSubtitles:async rows=>state.subtitleWrites.push(structuredClone(rows)),
    }
    const fn=new Function(...Object.keys(context),ts.transpileModule(`const save=${action}; return save`,{compilerOptions:{target:9,module:1}}).outputText)(...Object.values(context))
    return {context,state,response,saveGate,run:()=>fn(format),complete:()=>response.resolve({ok:true,json:async()=>({render_settings:settings,updated_at:'now'})})}
}

test('an output response for the previous project cannot write the next project subtitle state or recordings',async()=>{
    for(const change of ['project','session']){
        const f=fixture(),pending=f.run()
        if(change==='project')f.context.subtitleActiveProjectRef.current='next-project'
        else f.context.mediaScopeRef.current.session='next-session'
        f.context.speechSubtitlesRef.current=[{text:'next project voice',voice_id:'other'}]
        f.complete();await pending
        assert.equal(f.state.fetches,1);assert.equal(f.state.localWrites,0)
        assert.deepEqual(f.state.subtitleWrites,[]);assert.deepEqual(f.state.positionWrites,[])
    }
})

test('leaving during the preceding subtitle save prevents the format request; normal completion saves its own template',async()=>{
    const stale=fixture(true),pending=stale.run();stale.context.subtitleActiveProjectRef.current='next';stale.saveGate.resolve();await pending
    assert.equal(stale.state.fetches,0)
    const current=fixture(),saved=current.run();current.complete();await saved
    assert.equal(current.state.localWrites,1);assert.deepEqual(current.state.positionWrites,[20])
    assert.deepEqual(current.state.subtitleWrites,[[{text:'original voice',voice_id:'approved'}]])
})
