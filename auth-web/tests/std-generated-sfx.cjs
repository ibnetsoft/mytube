const fs=require('fs'),assert=require('node:assert/strict'),ts=require('typescript');require.extensions['.ts']=(m,p)=>m._compile(ts.transpileModule(fs.readFileSync(p,'utf8'),{compilerOptions:{module:1,target:7}}).outputText,p);
const {freezeGeneratedSfx}=require('../lib/stdGeneratedSfx.ts');const cue={id:'hit',cut_id:'C002',prompt:'Stone thud',duration_seconds:1,offset_seconds:.2,volume_db:-18};const project={id:'p',project_payload:{structure:{sfx_generation_plan:{contract:'elevenlabs_sfx_plan/v1',status:'approved',cues:[cue]}}}};const scenes=[{scene_number:7,metadata:{cut_id:'C002'}}],clock=[{number:7,start:9,end:10,source:{id:'source'}}];
assert.equal(freezeGeneratedSfx(project,scenes,clock).cues[0].start,9.2);assert.equal(freezeGeneratedSfx(project,scenes,clock).cues[0].scene_number,7);
const savedSound = {id:'wood',project_id:'p',scene_number:7,status:'uploaded',
    metadata:{kind:'generated_sfx',source:'scene_sfx_editor',gcs_path:'wood.wav',prompt:'Stone thud',requested_duration_seconds:1}}
const placement = {asset_id:'wood',scene_number:7,start:9.3}
const planned = (placements,assets=[savedSound]) => freezeGeneratedSfx(project,scenes,clock,placements,assets).cues.map(c=>c.id)
assert.deepEqual(planned([]),['hit'])
assert.deepEqual(planned([placement]),[])
assert.deepEqual(planned([{...placement,enabled:false}]),['hit'])
assert.deepEqual(planned([{...placement,scene_number:6}]),['hit'])
assert.deepEqual(planned([placement],[{...savedSound,project_id:'other'}]),['hit'])
project.project_payload.structure.sfx_generation_plan.cues.push({...cue,id:'second-hit',offset_seconds:.7})
assert.deepEqual(planned([placement]),['hit','second-hit'])
assert.deepEqual(planned([{...placement,start:9.7}]),['hit'])
project.project_payload.structure.sfx_generation_plan.cues.pop()
assert.throws(()=>freezeGeneratedSfx(project,[{scene_number:2}],clock));
project.project_payload.structure.sfx_generation_plan.status='review';assert.throws(()=>freezeGeneratedSfx(project,scenes,clock));
project.project_payload.structure.sfx_generation_plan.status='approved';cue.offset_seconds=2;assert.throws(()=>freezeGeneratedSfx(project,scenes,clock));
assert.equal(freezeGeneratedSfx({project_payload:{}},[],[]),null);console.log('Frozen SFX and manual placement checks passed');
