const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const esbuild=require('../auth-web/node_modules/esbuild')
const out=path.join(os.tmpdir(),'script-worker-document-test.cjs')
esbuild.buildSync({entryPoints:['auth-web/lib/scriptWorkerDocument.ts'],outfile:out,bundle:true,platform:'node',format:'cjs'})
const d=require(out)
for(const raw of ['{"float":1.0,"small":0.00001,"text":"한글 1.0 \\"x\\""}','{"n":1e-7,"data":[null,true,false,2.5]}']){
 const parsed=d.parseDocument(raw);assert.deepEqual(JSON.parse(d.stringifyDocument(parsed)),JSON.parse(raw))
}
assert.equal(d.stringifyDocument(d.parseDocument('{"b":1.0,"a":0.00001}'),true),'{"a": 1e-05, "b": 1.0}')
const editOut=path.join(os.tmpdir(),'script-worker-stage-edit-test.cjs')
esbuild.buildSync({entryPoints:['auth-web/lib/scriptWorkerStageEdit.ts'],outfile:editOut,bundle:true,platform:'node',format:'cjs'})
const {editWorkerStage}=require(editOut)
const row={status:'awaiting_approval',job_record:{},candidate:{manual_workflow:{contract:'script_manual_workflow/v1',revision:1,stages:[{name:'대본',status:'review',input_hash:d.documentDigest([]),output:{scenes:[{scene_id:'S1',title:'one',visual_action:'one event',spoken_blocks:[]}],quality_notes:[]}},{name:'이미지',status:'approved',approved_hash:'old',output:{cuts:[]}}]},structure:{other_saved_asset:'keep'},audio_url:'preserve'}}
assert.equal(editWorkerStage(row,{step:1,action:'save',output:JSON.parse(JSON.stringify(row.candidate.manual_workflow.stages[0].output))}),false)
const output=JSON.parse(JSON.stringify(row.candidate.manual_workflow.stages[0].output));output.scenes[0].title='changed'
assert.equal(editWorkerStage(row,{step:1,action:'save',output}),true)
assert.equal(row.candidate.manual_workflow.stages[1].status,'stale')
assert.equal(row.candidate.manual_workflow.web_stage_history[0].stage.output.scenes[0].title,'one')
assert.equal(row.candidate.structure.other_saved_asset,'keep');assert.equal(row.candidate.audio_url,'preserve')
row.status='running';assert.throws(()=>editWorkerStage(row,{step:1,action:'save',output}),/실행 중/)
console.log('document hashes, no-op edit, version archive, asset preservation and execution guard passed')
