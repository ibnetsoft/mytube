const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

const js = ts.transpileModule(readFileSync(path.join(__dirname,'../lib/stdSceneSfxProvider.ts'),'utf8'), {
    compilerOptions:{ module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022 },
}).outputText

function fixture(fetch, keys = async () => ['fixture']) {
    const api = {}
    const imports = name => {
        if (name === 'server-only') return {}
        if (name === './elevenLabsKeys') return { getConfiguredElevenLabsKeys:keys }
        throw Error('Unexpected import '+name)
    }
    new Function('require','exports','fetch',js)(imports,api,fetch)
    return api
}

function wav(frames, channels=1, sample=(frame,channel)=>(frame*channels+channel)%100*128) {
    const audio = Buffer.alloc(44 + frames*channels*2)
    audio.write('RIFF');audio.writeUInt32LE(audio.length-8,4);audio.write('WAVEfmt ',8)
    audio.writeUInt32LE(16,16);audio.writeUInt16LE(1,20);audio.writeUInt16LE(channels,22)
    audio.writeUInt32LE(24000,24);audio.writeUInt32LE(48000*channels,28)
    audio.writeUInt16LE(channels*2,32);audio.writeUInt16LE(16,34)
    audio.write('data',36);audio.writeUInt32LE(audio.length-44,40)
    for (let i=0;i<frames*channels;i++) audio.writeInt16LE(sample(Math.floor(i/channels),i%channels),44+i*2)
    return audio
}

test('one non-looping WAV is generated, measured and trimmed to the selected scene window', async () => {
    const calls = [], source = wav(30004,2)
    const api = fixture(async (url,req) => { calls.push([url,req]);return new Response(source) })
    const result = await api.generateSceneSound('  골목에서 울리는 북소리  ',1.125)
    assert.equal(calls.length,1)
    const [url,req] = calls[0]
    assert.equal(url,'https://api.elevenlabs.io/v1/sound-generation?output_format=wav_24000')
    assert.deepEqual(JSON.parse(req.body),{text:'골목에서 울리는 북소리',duration_seconds:1.125,model_id:'eleven_text_to_sound_v3',loop:false})
    assert.equal(req.headers['xi-api-key'],'fixture')
    assert.equal(req.redirect,'error')
    assert.equal(req.signal instanceof AbortSignal,true)
    assert.equal(result.mime_type,'audio/wav')
    assert.equal(result.duration_seconds,1.125)
    assert.equal(api.sceneSoundDuration(result.audio),1.125)
    assert.deepEqual(result.audio.subarray(44),source.subarray(44,44+1.125*24000*4))
})

test('provider minimum can still deliver a short scene, including an unseekable WAV header', async () => {
    const source = wav(12000); source.writeUInt32LE(0xffffffff,4);source.writeUInt32LE(0xffffffff,40)
    const api = fixture(async (_,req) => {
        assert.equal(JSON.parse(req.body).duration_seconds,.5)
        return new Response(source,{headers:{'content-type':'application/octet-stream'}})
    })
    const res = await api.generateSceneSound('물방울',.125)
    assert.equal(res.audio.readUInt32LE(4),res.audio.length-8)
    assert.equal(res.audio.readUInt32LE(40),6000)
    assert.equal(res.duration_seconds,.125)
})

test('actual shorter audio stays shorter without padding', async () => {
    const res=await fixture(async ()=>new Response(wav(18000))).generateSceneSound('test',2)
    assert.equal(res.duration_seconds,.75)
})

test('silent, DC, quantization noise and an isolated PCM glitch are not published or recharged',async()=>{
    for(const sample of [()=>0, ()=>21000, (i,c)=>(i*17+c*5)%33-16, i=>i===640?20000:0]) {
        let calls=0
        const api=fixture(async()=>{calls++;return new Response(wav(24000,2,sample))},async()=>['one','two'])
        await assert.rejects(api.generateSceneSound('나무를 치는 소리',1),e=>
            e instanceof api.SceneSoundProviderError && e.status===502 && !e.retryable && e.canRegenerate && /효과음/.test(e.message))
        assert.equal(calls,1)
    }
})

test('a quiet credible transient gets bounded stereo-linked gain, preserving its position and dynamics',async()=>{
    const source=wav(24000,2,(n,c)=>n>=12000 && n<12120?Math.round(Math.sin(n*.25)*(c?100:400)):0)
    const result=await fixture(async()=>new Response(source)).generateSceneSound('조용한 한 번의 타격음',1)
    for(let offset=44;offset<source.length;offset+=2) {
        assert.equal(result.audio.readInt16LE(offset),source.readInt16LE(offset)*4)
    }
})

test('a short cut can retain an audible event after the provider minimum-length lead-in',async()=>{
    const source=wav(12000,1,n=>n>=7200 && n<8160?Math.round(Math.sin(n*.2)*6000):0)
    const {audio,duration_seconds}=await fixture(async()=>new Response(source)).generateSceneSound('짧은 종소리',.1)
    assert.equal(duration_seconds,.1)
    assert.equal(audio.length,44+2400*2)
    const hit=source.subarray(44+7200*2,44+8160*2)
    assert.ok(audio.subarray(44).includes(hit))
})

test('definite key refusal can advance to the next configured key',async()=>{
    const used=[]
    const api=fixture(async(_,req)=>{
        used.push(req.headers['xi-api-key'])
        return used.length===1?new Response('denied',{status:403}):new Response(wav(12000))
    },async()=>['key1','key2'])
    assert.equal((await api.generateSceneSound('파도',.5)).duration_seconds,.5)
    assert.deepEqual(used,['key1','key2'])
})

test('definite refusal and an ambiguous or malformed success have different retry semantics',async()=>{
    for(const [build,status,retryable,canRegenerate] of [
        [()=>new Response('sensitive provider body',{status:429}),429,true,false],
        [()=>new Response('sensitive provider body',{status:422}),422,true,false],
        [()=>new Response('sensitive provider body',{status:503}),502,false,false],
        [()=>{throw Error('sensitive network details')},502,false,false],
        [()=>new Response('sensitive provider body'),502,false,true],
        [()=>new Response(wav(24000).subarray(0,13000)),502,false,true],
        [()=>new Response(wav(24000),{headers:{'content-length':'8000000'}}),502,false,false],
    ]) {
        let calls=0
        const api=fixture(async()=>{calls++;return build()},async()=>['one','two'])
        await assert.rejects(api.generateSceneSound('물방울',1), e =>
            e instanceof api.SceneSoundProviderError && e.status===status && e.retryable===retryable
            && e.canRegenerate===canRegenerate && !e.message.includes('sensitive'))
        assert.equal(calls,1)
    }
})

test('invalid inputs and unavailable credentials do not reach the provider',async()=>{
    const api=fixture(()=>assert.fail('unexpected request'),async()=>[])
    for(const [prompt,seconds] of [['',1],['x'.repeat(2001),1],['x',NaN],['x',0],['x',31]]) {
        await assert.rejects(api.generateSceneSound(prompt,seconds),e=>e.status===400 && e.retryable)
    }
    await assert.rejects(api.generateSceneSound('valid',1),e=>e.status===503 && e.retryable)
    const unavailable=fixture(()=>assert.fail('unexpected request'),async()=>{throw Error('sensitive configuration detail')})
    await assert.rejects(unavailable.generateSceneSound('valid',1),e=>e.status===503 && e.retryable && !e.message.includes('sensitive'))
})
