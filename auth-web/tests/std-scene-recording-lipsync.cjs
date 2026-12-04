const test = require('node:test'), assert = require('node:assert/strict')
const fs = require('node:fs'), ts = require('typescript'), load = require('./load-ts-module.cjs')
const lip = load('lib/stdLipSync.ts')

function fixture(enabled = true) {
    const project = {id:'recording-project', scene_ae_editing:true, project_payload:{lipsync:{enabled}, subtitles:[
        {scene_number:1, text:'다른 씬', voice_id:'n', start:0, end:1},
        {scene_number:4, text:'멈춰라', dialogue_kind:'dialogue', dialogue_speaker:'서진', voice_id:'seojin', start:12, end:13},
        {scene_number:4, text:'알았다', dialogue_kind:'dialogue', dialogue_speaker:'장호', voice_id:'jangho', start:13.17, end:14.17},
    ]}}
    const assets = [{id:'art', project_id:project.id, asset_type:'image', scene_number:4, status:'uploaded',
        metadata:{sha256:'a'.repeat(64), gcs_bucket:'fixture', gcs_path:'art.png'}}]
    const art = load('lib/stdScenePanelSource.ts').scenePanelSource(project, {scene_number:4}, assets)
    const timeline = {1:{text:'멈춰라', voice_id:'seojin', speaker:'서진', start:0, end:1},
        2:{text:'알았다', voice_id:'jangho', speaker:'장호', start:1.17, end:2.17}}
    const clocks = {4:{start:0, end:2.5}}
    const recording = {timeline, clocks, audio:{id:'scene-voice', project_id:project.id, asset_type:'other', status:'uploaded',
        metadata:{contract:'scene_editor_recording/v1', sha256:'b'.repeat(64), duration_seconds:2.5,
            row_timeline:timeline, scene_clocks:clocks, gcs_bucket:'fixture', gcs_path:'voice.mp3'}}}
    const scenes = [1,4].map(scene_number => ({scene_number, metadata:scene_number === 4 ? {scene_effect_directions:[{
        id:'editor_mouth_motion', kind:'direction', label:'입모양 움직임', at:0, x:.5, y:.5, note:'', face_motion:[
            {character:'서진', source_fingerprint:art.fingerprint, mouth:[.2,.3,.3,.4], dialogue:[{row:1,text:'멈춰라'}]},
            {character:'장호', source_fingerprint:art.fingerprint, mouth:[.6,.3,.7,.4], dialogue:[{row:2,text:'알았다'}]},
        ],
    }]} : {}}))
    const scope = new Set([4]), exports = {}
    // Execute the real freezer, lip-sync planner, source resolver and face validators;
    // replace only I/O and unrelated preparation services. No DB or provider is called.
    new Function('exports','require',ts.transpileModule(fs.readFileSync('lib/stdMotionAutomation.ts','utf8'),
        {compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText)(exports, name => {
        if (name === './supabaseAdmin') return {supabaseAdmin:{rpc:()=>{throw Error('Unexpected DB write')}}}
        if (name === './stdAeScenePreparation') return {aeSceneSources:()=>new Map(), preparedAeScenes:()=>new Map()}
        if (name === './stdTemplateOverlayPng') return {persistTemplateOverlay:()=>{throw Error('Unexpected storage write')}}
        if (name === './stdVideoModelStore') return {selectedVideoModel:()=>{throw Error('Unexpected PRO model access')}}
        if (name.startsWith('./')) return load('lib/'+name.slice(2)+(name.endsWith('.json')?'':'.ts'))
        return require(name)
    })
    const plan = () => lip.lipSyncPlan(project, scenes, assets, true, {recording,scope})
    const reviewed = () => lip.reviewedLipSyncAssets(project, scenes, assets, scope, recording)
    return {project,assets,scenes,scope,recording,plan,reviewed,
        cues:scenes[1].metadata.scene_effect_directions[0].face_motion,
        freeze:()=>exports.freezeMotionCuts(project,scenes,assets,scope,recording)}
}

test('scene recording OFF and ON freeze exact local audio without model calls or project mutation', async () => {
    for (const enabled of [false,true]) {
        const f=fixture(enabled), before=JSON.stringify(f.project), frozen=await f.freeze()
        assert.equal(frozen.audio.id,'scene-voice')
        assert.deepEqual(frozen.ordered.map(s=>[s.number,s.start,s.end,s.source.id]),[[4,0,2.5,'art']])
        assert.deepEqual(frozen.subtitles.map(r=>[r.editor_row,r.start,r.end,r.voice_id]),[[1,0,1,'seojin'],[2,1.17,2.17,'jangho']])
        assert.equal(JSON.stringify(f.project),before)
        assert.equal(f.project.project_payload.lipsync.enabled,enabled)
    }
})

test('scene plan binds canonical speakers, audio and artwork; all dialogue requires matching mouth cues', () => {
    const f=fixture(), p=f.plan()[0]
    assert.deepEqual(p.shots.map(s=>s.speaker),['서진','장호'])
    assert.equal(p.audio_id,'scene-voice'); assert.equal(p.image_id,'art'); assert.equal(f.reviewed().size,0)
    f.cues.pop(); assert.throws(f.reviewed,/모든 대사/)
    f.scenes[1].metadata.scene_effect_directions=[]
    assert.throws(f.reviewed,/립싱크·AE 검수/)
    f.assets.push({id:'reviewed',asset_type:'video',status:'uploaded',metadata:{lipsync_fingerprint:p.fingerprint,
        lipsync_reviewed:true,ae_reviewed:true,timing_locked:true}})
    assert.equal(f.reviewed().get(4).id,'reviewed')
    f.recording.audio.metadata.sha256='c'.repeat(64)
    assert.throws(f.reviewed,/립싱크·AE 검수/)
})

test('changed speaker, character, artwork ID/hash, invalid face box and stale coordinates are rejected', () => {
    const changes = [
        f=>{f.project.project_payload.subtitles[1].dialogue_speaker='다른 사람'},
        f=>{f.cues[0].character='장호'},
        f=>{f.assets[0].id='different-art'},
        f=>{f.assets[0].metadata.sha256='c'.repeat(64)},
        f=>{f.cues[0].mouth=[.1,.2,1.2,.4]},
        f=>{f.cues[0].source_fingerprint='c'.repeat(64)},
    ]
    for (const change of changes) {const f=fixture();change(f);assert.throws(f.reviewed)}
})

test('canonical speaker metadata survives timing projection and text-matched editor attribution takes priority', () => {
    const f=fixture(), row=f.project.project_payload.subtitles[1]
    delete row.dialogue_speaker; row.speaker={name:'서진'}
    assert.equal(f.plan()[0].shots[0].speaker,'서진');assert.equal(f.reviewed().size,0)
    row.speaker.name='old name';row.editor_speaker={text:row.text,name:'서진'}
    assert.equal(f.plan()[0].shots[0].speaker,'서진');assert.equal(f.reviewed().size,0)
    row.editor_speaker.text='stale text';assert.throws(f.reviewed)
})

test('recording contract rejects corrupt SHA, row table, clock overlap, negative starts and wrong final end', () => {
    const changes = [
        f=>{f.recording.audio.metadata.sha256='bad'},
        f=>{f.recording.audio.metadata.row_timeline={}},
        f=>{f.recording.timeline[1].voice_id='wrong'},
        f=>{f.recording.timeline[1].start=-.1},
        f=>{f.recording.timeline[1].end=3},
        f=>{f.recording.timeline[2].start=.9},
        f=>{f.recording.clocks[4].start=.1},
        f=>{f.recording.clocks[4].end=2.4},
        f=>{f.recording.audio.metadata.duration_seconds=3},
        f=>{f.recording.clocks[5]={start:2.5,end:3}},
    ]
    for (const change of changes) {const f=fixture();change(f);assert.throws(f.plan)}
})

test('full recording selections, including stale IDs, cannot be bypassed by injecting a scene recording', async () => {
    const changes = [
        f=>{f.project.project_payload.audio_url='missing.mp3'},
        f=>{f.project.project_payload.subtitle_source_audio_id='missing'},
        f=>{f.project.progress_payload={tts_asset_id:'missing'}},
        f=>{f.assets.push({asset_type:'audio',status:'uploaded',metadata:{}})},
    ]
    for (const change of changes) {const f=fixture();change(f);await assert.rejects(f.freeze,/우회/)}
})

test('nonconsecutive scene clocks remain contiguous and silent scenes retain exact duration', () => {
    const f=fixture()
    f.scope.add(1); f.recording.clocks[1]={start:0,end:1}
    f.recording.clocks[4]={start:1,end:3.5}; f.recording.audio.metadata.duration_seconds=3.5
    f.recording.timeline[0]={text:'다른 씬',voice_id:'n',start:0,end:1}
    for (const i of [1,2]) {f.recording.timeline[i].start++;f.recording.timeline[i].end++}
    assert.deepEqual(f.plan().map(p=>[p.scene_number,p.start,p.end]),[[4,1,3.5]])
    f.recording.clocks[4].start=.9;assert.throws(f.plan,/시작·종료/)
})

test('silent scene rows have no speech timeline and retain their source and clock during freezing', async () => {
    const f=fixture()
    f.project.project_payload.subtitles[0].text=''
    f.assets.push({...f.assets[0],id:'silent-art',scene_number:1})
    f.scope.add(1); f.recording.clocks[1]={start:0,end:1}
    f.recording.clocks[4]={start:1,end:3.5}; f.recording.audio.metadata.duration_seconds=3.5
    for (const i of [1,2]) {f.recording.timeline[i].start++;f.recording.timeline[i].end++}
    const frozen=await f.freeze()
    assert.deepEqual(frozen.ordered.map(s=>[s.number,s.start,s.end]),[[1,0,1],[4,1,3.5]])
    assert.deepEqual(frozen.subtitles.map(row=>row.editor_row),[1,2])
})

test('scene recording panel mode cannot discard a reviewed lip-sync video instead of binding mouths', () => {
    const f=fixture(), p=f.plan()[0]
    f.scenes[1].metadata.scene_panel_composition={version:1}
    assert.equal(f.reviewed().size,0)
    f.scenes[1].metadata.scene_effect_directions=[]
    f.assets.push({id:'reviewed',asset_type:'video',status:'uploaded',metadata:{lipsync_fingerprint:p.fingerprint,
        lipsync_reviewed:true,ae_reviewed:true,timing_locked:true}})
    assert.throws(f.reviewed,/패널 원화/)
})


test('local ON fails closed for missing, invalid or contradictory character dialogue kinds', () => {
    for(const kind of [undefined,'invalid','narration']){const f=fixture();f.project.project_payload.subtitles[1].dialogue_kind=kind;assert.throws(f.reviewed,/대사 종류/)}
})
test('legacy v1 missing speaker retains exact audio and validates current canonical character cues', async () => {
    const f=fixture();delete f.recording.timeline[1].speaker;delete f.recording.timeline[2].speaker
    const before=JSON.stringify(f.recording);assert.equal(f.reviewed().size,0);assert.equal((await f.freeze()).audio.id,'scene-voice');assert.equal(JSON.stringify(f.recording),before)
    f.cues[0].character='장호';assert.throws(f.reviewed)
})
test('horizontal preference cannot bypass local ON mouth validation', async () => {
    for(const editing of [true,false]){const f=fixture();f.project.scene_ae_editing=editing
        f.project.project_payload.render_settings={motion:{version:1,enabled:true,aspect:'16:9',fps:24,scenes:{},edit_mode:'horizontal_webtoon',production_method:'ae'}}
        f.cues.pop();await assert.rejects(f.freeze)
    }
})
