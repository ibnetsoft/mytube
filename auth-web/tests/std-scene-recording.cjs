const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript')
const {execFileSync}=require('node:child_process'),crypto=require('node:crypto'),load=require('./load-ts-module.cjs')
const hash=b=>crypto.createHash('sha256').update(b).digest('hex')
function fixture() {
    const buffers=new Map(),written=[],reads=[]
    const project={id:'scene-recording-test',topic_queue_id:1,project_payload:{subtitles:[
        {scene_number:1,text:'다른 씬',voice_id:'other'},
        ...['첫 대사','두 번째','세 번째'].map((text,i)=>({scene_number:4,text,voice_id:'voice-'+i,start_num:15+i*1.5,end_num:15+(i+1)*1.5,dialogue_kind:'dialogue',dialogue_speaker:'서진'})),
    ]},progress_payload:{}}
    const assets=project.project_payload.subtitles.slice(1).map((r,i)=>{
        const buffer=execFileSync(require('ffmpeg-static'),['-hide_banner','-loglevel','error','-f','lavfi','-i',`sine=frequency=${440+i*220}:sample_rate=44100`,'-t','0.35','-ac','1','-b:a','128k','-f','mp3','pipe:1'])
        buffers.set('voice-'+i+'.mp3',buffer)
        return {id:'segment-'+i,project_id:project.id,asset_type:'other',status:'uploaded',created_at:'2026-12-03',metadata:{kind:'vrew_segment_tts',text:r.text,
            voice_id:r.voice_id,tts_speed:1,direction:'',sha256:hash(buffer),gcs_bucket:'fixture',gcs_path:'voice-'+i+'.mp3'}}
    })
    const db={from:()=>({insert:row=>({select:()=>({single:async()=>{const asset={id:'assembled-'+written.length,...row};written.push(asset);return {data:asset}}})})})}
    const exports={}
    new Function('exports','require',ts.transpileModule(fs.readFileSync('lib/stdSceneRecording.ts','utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText)(exports,name=>{
        if(name==='./gcsStorage')return {downloadGcsObject:async({objectPath})=>{reads.push(objectPath);return buffers.get(objectPath)}}
        if(name==='./stdSegmentAudioCache')return {persistTtsAudio:async(objectPath,buffer)=>{buffers.set(objectPath,buffer);return {gcs_bucket:'fixture',gcs_path:objectPath}}}
        if(name.startsWith('./'))return load('lib/'+name.slice(2)+'.ts')
        return require(name)
    })
    return {project,assets,db,written,reads,buffers,...exports,scenes:[{scene_number:1},{scene_number:4,duration_seconds:4.5}],scope:new Set([4])}
}

test('scene fallback requires an absent full recording and never conceals conflicting selections',()=>{
    const f=fixture()
    assert(f.needsSceneRecording(f.project,f.assets))
    assert(!f.needsSceneRecording({...f.project,progress_payload:{tts_asset_id:'missing'}},f.assets))
    assert(!f.needsSceneRecording({...f.project,project_payload:{...f.project.project_payload,audio_url:'/voice?assetId=missing'}},f.assets))
    assert(!f.needsSceneRecording(f.project,[...f.assets,{asset_type:'audio',status:'uploaded',metadata:{}}]))
    assert(f.needsSceneRecording(f.project,[...f.assets,{asset_type:'audio',status:'uploaded',metadata:{audio_role:'bgm'}}]))
})

test('only requested dialogue recordings match; another scene, changed voice, tags, speed or text cannot substitute',()=>{
    const f=fixture(),sources=()=>f.sceneRecordingSources(f.project,f.scenes,f.assets,f.scope)
    assert.deepEqual(sources()[0].speech.map(r=>r.index),[1,2,3])
    for(const change of [{voice_id:'different'},{text:'변경된 대사'},{tts_speed:1.1},{voice_performance:{version:1,text:'첫 대사',cues:[{offset:0,tag:'angry'}]}}]){
        const saved=f.assets[0].metadata;f.assets[0].metadata={...saved,...change}
        assert.throws(sources,/4씬 2번 대사/);f.assets[0].metadata=saved
    }
    f.assets[0].project_id='another-project';assert.throws(sources,/저장 음성이 없습니다/)
})

test('real MP3 assembly retains row anchors, scene length and originals, verifies bytes and reuses its exact cache',async()=>{
    const f=fixture(),before=JSON.stringify(f.project)
    const r=await f.prepareSceneRecording(f.db,f.project,f.scenes,f.assets,f.scope)
    assert.equal(JSON.stringify(f.project),before)
    assert.deepEqual(r.audio.metadata.parent_asset_ids,['segment-0','segment-1','segment-2'])
    for(let i=1;i<=3;i++)assert(Math.abs(r.timeline[i].start-(i-1)*1.5)<.0262)
    assert(r.clocks[4].end>=4.5&&r.clocks[4].end<4.527)
    const bytes=f.buffers.get(r.audio.metadata.gcs_path)
    assert.equal(hash(bytes),r.audio.metadata.sha256)
    assert(Math.abs(load('lib/stdJoinMp3.ts').mp3FrameDuration(load('lib/stdJoinMp3.ts').joinMp3Segments([bytes]))-r.clocks[4].end)<1e-6)
    execFileSync(require('ffmpeg-static'),['-v','error','-i','pipe:0','-f','null','-'],{input:bytes})
    await f.prepareSceneRecording(f.db,f.project,f.scenes,[...f.assets,r.audio],f.scope)
    assert.equal(f.reads.length,4);assert.equal(f.written.length,1)
    f.buffers.set(r.audio.metadata.gcs_path,Buffer.from('corrupt cached recording'))
    await assert.rejects(()=>f.prepareSceneRecording(f.db,f.project,f.scenes,[...f.assets,r.audio],f.scope),/해시가 다릅니다/)
    f.buffers.set(r.audio.metadata.gcs_path,bytes)
    r.audio.metadata.row_timeline[1].voice_id='wrong';await assert.rejects(()=>f.prepareSceneRecording(f.db,f.project,f.scenes,[...f.assets,r.audio],f.scope),/저장 음성과 대사 시간/)
    f.assets[0].metadata.sha256='0'.repeat(64)
    await assert.rejects(()=>f.prepareSceneRecording(f.db,f.project,f.scenes,f.assets,f.scope),/해시가 다릅니다/)
    assert.equal(f.written.length,1)
})


test('legacy v2 fingerprint cache is reused without reassembly or asset mutation', async()=>{
    const f=fixture(),r=await f.prepareSceneRecording(f.db,f.project,f.scenes,f.assets,f.scope)
    const current=structuredClone(r.audio);current.id='current-v3'
    const sources=f.sceneRecordingSources(f.project,f.scenes,f.assets,f.scope)
    r.audio.metadata.fingerprint=hash(JSON.stringify({version:2,sources:sources.map(s=>({number:s.number,duration:s.silentSeconds,rows:s.speech.map(r=>({row:r.index,text:r.text,voice:r.voice_id,id:r.asset.id,sha:r.asset.metadata.sha256,start:r.plannedStart,end:r.plannedEnd}))}))}))
    for(const row of Object.values(r.timeline))delete row.speaker
    const before=JSON.stringify(r.audio),reads=f.reads.length
    const reused=await f.prepareSceneRecording(f.db,f.project,f.scenes,[...f.assets,r.audio],f.scope)
    assert.equal(reused.audio.id,r.audio.id);assert.equal(f.written.length,1);assert.equal(f.reads.length,reads+1);assert.equal(JSON.stringify(r.audio),before)
    assert.equal((await f.prepareSceneRecording(f.db,f.project,f.scenes,[...f.assets,r.audio,current],f.scope)).audio.id,'current-v3')
})
