const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript')
function fixture(dedicated,results){
 const calls=[],reads=[],out={}
 const db={from(table){assert.equal(table,'global_settings');return {select(){return this},eq(_key,value){reads.push(value);return this},async maybeSingle(){return {data:dedicated==null?null:{value:dedicated}}}}}}
 const code=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../lib/stdTitleTranslation.ts'),'utf8'),{compilerOptions:{module:1,target:9}}).outputText
 new Function('exports','require',code)(out,id=>{assert.equal(id,'./aiRouter');return {generateJsonWithModelSetting:async(...args)=>{calls.push(args);const result=results.shift();if(result instanceof Error)throw result;return result}}})
 return {run:()=>out.generateStdTitleTranslation(db,'title-only prompt','stale-deployment-key'),calls,reads}
}
test('title credential overrides stale deployment key on the configured model and router fallback',async()=>{
 const f=fixture(' working-title-key ',['{"translations":[]}']);assert.equal(await f.run(),'{"translations":[]}')
 assert.equal(f.calls[0][2],'sys_api_translation_model');assert.equal(f.calls[0][3],'working-title-key')
 assert.deepEqual(f.reads,['sys_api_title_translation_gemini']);assert.equal(f.calls.length,1)
})
test('explicit title fallback also uses the resolved title credential without another DB read',async()=>{
 const f=fixture('working-title-key',[Error('configured provider unavailable'),'{"translations":[]}']);await f.run()
 assert.equal(f.calls[1][2],'sys_api_title_translation_fallback_model');assert.equal(f.calls[1][3],'working-title-key')
 assert.deepEqual(f.calls[1][5],{defaultModel:'gemini-3-flash-preview',disableFallback:true});assert.equal(f.reads.length,1)
})
test('absent or blank title configuration preserves the caller credential',async()=>{
 for(const value of [null,'','   ']){const f=fixture(value,['{}']);await f.run();assert.equal(f.calls[0][3],'stale-deployment-key')}
})
test('a failed fallback remains a real failure',async()=>{
 const f=fixture('working-title-key',[Error('primary failed'),Error('fallback failed')]);await assert.rejects(f.run(),/fallback failed/)
})
