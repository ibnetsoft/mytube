const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript')
async function voices(live,required=0,remaining=10000){
 const custom=[{voice_id:'allowed',name:'Approved display name'},{voice_id:'unavailable',name:'Old account voice'}]
 const db={from(){let key;return {select(){return this},eq(_,v){key=v;return this},maybeSingle:async()=>({data:{value:key==='custom_voices'?JSON.stringify(custom):'[]'},error:null})}}}
 const mocks={'next/server':require('next/server'),'@supabase/supabase-js':{createClient:()=>db},'@/lib/elevenLabsKeys':{getConfiguredElevenLabsKeys:async()=>['fake-test-key']},'@/lib/stdWeb':{requireStdUser:async()=>({ok:true})},'@/lib/voiceGender':{detectVoiceGender:()=> 'female'},'@/lib/stdHiddenVoiceIds':{parseHiddenVoiceIds:()=>[],filterHiddenVoices:v=>v}}
 const fakeFetch=async url=>{assert(String(url).startsWith('https://api.elevenlabs.io/v1/'));return Response.json(String(url).includes('/subscription')?{character_limit:remaining,character_count:0}:{voices:live.map(id=>({voice_id:id,name:'Provider '+id}))})}
 const code=ts.transpileModule(fs.readFileSync('app/api/std/voices/route.ts','utf8'),{compilerOptions:{module:1,target:9}}).outputText,exports={}
 new Function('exports','require','fetch',code)(exports,name=>{assert(name in mocks,'Unexpected dependency '+name);return mocks[name]},fakeFetch)
 return (await exports.GET(new Request('http://localhost/voices?requiredChars='+required))).json()
}
test('registered names survive only for voices available to the selected usable provider keys',async()=>{
 const r=await voices(['allowed']);assert(r.success);assert(r.voices.some(v=>v.id==='allowed'&&v.name==='Approved display name'));assert(!r.voices.some(v=>v.id==='unavailable'));assert(r.voices.some(v=>v.id==='google_kr'))
})
test('a key without the required remaining characters cannot expose its custom voices',async()=>{
 const r=await voices(['allowed'],500,10);assert(!r.voices.some(v=>v.id==='allowed'||v.id==='unavailable'));assert.equal(r.key_status[0].usable,false);assert(r.voices.some(v=>v.id==='google_kr'))
})
