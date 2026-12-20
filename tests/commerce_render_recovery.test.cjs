const {test}=require('node:test'),assert=require('node:assert/strict');
const {cancelledShoppingRenderCanResume:can}=require('../scripts/std_web_runtime.cjs').load('stdShoppingRenderRecovery');
const run={id:'run',project_id:'project',state:'running',stage:'render',cancel_requested:false,voice_review:{shopping_retry_after:'2026-12-20T13:50:00Z'}};
const queue={status:'cancelled',updated_at:'2026-12-20T13:40:00Z',metadata:{shopping_production_run_id:'run',std_web_project_id:'project'}};
test('only an explicit later retry resumes the same shopping render',()=>{assert(can(run,queue));assert(!can({...run,voice_review:{}},queue));assert(!can({...run,cancel_requested:true},queue));assert(!can(run,{...queue,updated_at:'2026-12-20T13:51:00Z'}));assert(!can(run,{...queue,metadata:{...queue.metadata,std_web_project_id:'another'}}));assert(!can(run,{...queue,status:'rendering'}));});
