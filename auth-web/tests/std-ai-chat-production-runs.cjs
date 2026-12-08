const assert=require('node:assert/strict'),rt=require('../../scripts/std_web_runtime.cjs')
const {advanceProductionRun}=rt.load('stdAiChatProductionRuns')
const base=()=>({id:'run',stage:'script',scene_cursor:1,scene_count:0,plan:{message:'Fixture request',settings:{script:{title:'Fixture'}}}})
;(async()=>{
 let run=base(),last,dispatched=0,registered=0,images=0,child=null
 const source={id:'script',mode:'script_generate',state:'completed',attempt:1,progress:{result:{sha256:'a'.repeat(64)}}}
 const ports={
  child:async id=>id==='script'?source:child,
  checkpoint:async patch=>{last=patch;run={...run,...patch};return true},
  dispatch:async(message,context,receipt)=>{dispatched++;assert.equal(message,'Fixture request');if(context){assert.equal(context.source_scene_revision,'original-'+run.scene_cursor);assert.equal(receipt.source_script_sha256,'a'.repeat(64))}return {id:'queued'}},
  registerProject:async()=>{registered++;return {project_id:'project'}},
  projectScenes:async()=>[{scene_number:1},{scene_number:2}],
  scene:async()=>({updated_at:'original-'+run.scene_cursor,scene_text:'Original scene'}),
  step:async()=>({input:{context:{source_scene_revision:'original-'+run.scene_cursor}}}),
  registerImage:async(id,attempt,revision)=>{images++;assert.equal(revision,'original-'+run.scene_cursor);return {registered:true,selected:true}},
 }
 await advanceProductionRun(run,ports);assert.equal(dispatched,1)
 run={...run,current_request_id:'script',script_request_id:'script'}
 await advanceProductionRun(run,ports);assert.equal(run.stage,'registration')
 await advanceProductionRun(run,ports);assert.equal(registered,1);assert.equal(run.stage,'images');assert.equal(run.scene_count,2)
 for(let number=1;number<=2;number++){
  await advanceProductionRun(run,ports)
  child={id:'image-'+number,mode:'image_generate',state:'completed',attempt:1,receipt:{source_script_request_id:'script',source_scene_number:number}}
  run={...run,current_request_id:child.id}
  await advanceProductionRun(run,ports);assert.equal(run.scene_cursor,number+1)
 }
 await advanceProductionRun(run,ports);assert.equal(run.stage,'voice');assert.equal(images,2);assert.equal(dispatched,3)
 await advanceProductionRun(run,ports);assert.equal(run.state,'waiting_input')
 assert(!Object.hasOwn(run,'completed'))
 run={...base(),cancel_requested:true,current_request_id:'image-2'};child.state='working'
 await advanceProductionRun(run,ports);assert(!last.state);assert.equal(dispatched,3)
 child.state='cancelled';await advanceProductionRun(run,ports);assert.equal(last.state,'cancelled');assert.equal(images,2)
 run={...base(),stage:'images',project_id:'project',scene_count:2,script_request_id:'script',current_request_id:'image-1'}
 child={id:'image-1',state:'failed'};await advanceProductionRun(run,ports);assert.equal(last.state,'failed');assert.equal(dispatched,3)
 child={id:'image-1',mode:'image_generate',state:'completed',attempt:1,receipt:{source_script_request_id:'script',source_scene_number:1}}
 await advanceProductionRun(run,{...ports,registerImage:async()=>({registered:true,selected:false})});assert.equal(last.state,'waiting_input');assert.equal(last.scene_cursor,undefined)
 child.receipt.source_scene_number=2;await assert.rejects(advanceProductionRun(run,ports),/원본 연결/)
 child.receipt.source_scene_number=1;await assert.rejects(advanceProductionRun(run,{...ports,step:async()=>null}),/씬 버전/)
 run={...base(),stage:'registration',current_request_id:'script',script_request_id:'script'}
 await assert.rejects(advanceProductionRun(run,{...ports,projectScenes:async()=>[{scene_number:2}]}),/씬 순서/)
 run=base();await advanceProductionRun(run,{...ports,dispatch:async()=>({error:'busy'})});assert.equal(last.detail,'다른 채팅 작업 완료 대기')
 console.log('PASS: typed stage dispatch, script registration, all-scene loop, source/revision binding, cancel stop, failure preservation, edit conflict, voice handoff; fixture results only')
})().catch(e=>{console.error(e);process.exitCode=1})
