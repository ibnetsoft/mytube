const {test}=require('node:test'),assert=require('node:assert/strict');
const h=require('./load-ts.cjs')('auth-web/lib/stdSceneProductionFields.ts');
test('saved sound sources stay in their scene and retain original generation parameters',()=>{
 const cue={name:'검 충돌',prompt:'one steel collision',model:'eleven_text_to_sound_v3',status:'현재 적용 큐',asset_id:'existing-id',duration_seconds:.85,settings_text:'0초 · -3dB'};
 const scene={metadata:{scene_production_notes:{sounds:[cue,{prompt:null},null]}}};
 assert.deepEqual(h.storedProductionSounds(scene),[cue]);assert.deepEqual(h.storedProductionSounds({scene_number:25}),[]);
 assert.equal(h.productionSoundSelection([cue],0),cue);assert.equal(h.productionSoundSelection([cue],500),null);
});
test('historical sources stay historical when selecting a prompt and do not change saved cues',()=>{
 const historical={name:'이전 환경음',prompt:'quiet room',status:'이전 버전 생성 소스',settings_text:'이전 시계 499.8초'};
 const current={name:'현재 충돌',prompt:'steel',status:'현재 적용 큐'};
 const inputs=[current,historical],before=JSON.stringify(inputs);
 assert.equal(h.productionSoundSelection(inputs,1),historical);assert.equal(JSON.stringify(inputs),before);
 assert.equal(h.productionSoundSelection([],0),null);
});
