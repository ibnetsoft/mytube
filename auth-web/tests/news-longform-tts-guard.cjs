const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript')
test('news TTS checks owner, project and live lease before each paid segment',async()=>{
    let row={state:'running',cancel_requested:false,lease_token:'lease',lease_until:new Date(Date.now()+60000).toISOString()},filters=[]
    const db={from(table){assert.equal(table,'std_news_longform_jobs');const q={select(){return q},eq(k,v){filters.push([k,v]);return q},async maybeSingle(){return {data:row}}};return q}}
    const lib={},code=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../lib/stdAiChatTtsGuard.ts'),'utf8'),{compilerOptions:{module:1,target:9}}).outputText
    new Function('exports','require',code)(lib,()=>({supabaseAdmin:db}))
    const body={news_longform_job:'job',news_longform_lease:'lease'}
    await lib.assertChatTtsActive(body,'owner@example.invalid','project')
    assert.deepEqual(filters,[['id','job'],['owner_email','owner@example.invalid'],['project_id','project']])
    for(const patch of [{cancel_requested:true},{lease_token:'different'},{lease_until:'2020-01-01'},{state:'completed'}]){
        const old=row;row={...row,...patch};await assert.rejects(()=>lib.assertChatTtsActive(body,'owner@example.invalid','project'),/취소|권한/);row=old
    }
    row=null;await assert.rejects(()=>lib.assertChatTtsActive(body,'owner@example.invalid','project'))
})
