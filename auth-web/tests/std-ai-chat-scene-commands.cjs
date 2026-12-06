const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const {parseSceneCommand,executeSceneCommand,sceneCommandRegistry}=load('lib/stdAiChatSceneCommands.ts')
const selected={project_id:'owned-project',scene_number:13,can_edit:true}
function ports(){const calls=[];return {calls,ready:true,dirty:false,motionEnabled:true,native:async action=>{calls.push(action);return action==='apply'?{asset:{id:'verified-video'}}:{job:{state:action==='render'?'queued':'rendering'}}},nativePlay:async()=>{calls.push('native-play');return 'blob:verified-native'},aeRender:async()=>{calls.push('ae-render-sound-false');return {ae_accepted:true}},aeRead:async()=>({state:'ready',clip:'verified-ae'}),aePlay:async id=>{calls.push(id);return 'blob:verified-ae'}}}

test('explicit Korean commands select one existing renderer action and preserve an explicit scene',()=>{
 for(const [text,action]of [['Motion으로 영상 제작해줘','motion_render'],['Motion 준비 자산 확인해줘','motion_prepare'],['Motion 결과 적용해줘','motion_apply'],['Motion 작업 취소','motion_cancel'],['Motion 실패 재시도','motion_retry'],['AE로 만들어줘','ae_render'],['AE 결과 재생','ae_play']])assert.equal(parseSceneCommand(text)?.action,action,text)
 assert.deepEqual(parseSceneCommand('13번 씬 Motion 상태 확인해줘'),{action:'motion_status',scene:13})
})
test('questions, quoted examples, negation and compound commands do not silently execute',()=>{
 for(const text of ['Motion으로 제작하는 방법','Motion으로 제작해줘?','Motion 제작하지 마','Motion 말고 AE 제작','“Motion으로 영상 제작해줘”','Motion으로 제작하고 적용해줘','13번 AE 제작, 14번 Motion 제작','눈을 깜빡이게 수정해줘','그냥 설명해줘'])assert.equal(parseSceneCommand(text),null,text)
})
test('repeated transport delivery shares a single in-flight production and rejects request mutation',async()=>{
 const run=sceneCommandRegistry();let count=0,release;const callback=()=>{count++;return new Promise(r=>release=r)}
 const a=run('request','motion_render',['owned-project',13],selected,callback),b=run('request','motion_render',['owned-project',13],selected,callback)
 await Promise.resolve();assert.equal(count,1);release({message:'queued'});assert.deepEqual(await a,await b)
 await assert.rejects(()=>run('request','motion_apply',['owned-project',13],selected,callback),/내용이 변경/);assert.equal(count,1)
})
test('stale project/scene, missing editor and arbitrary actions never reach execution',async()=>{
 let writes=0;const run=sceneCommandRegistry(),callback=async()=>{writes++;return {message:'wrong'}}
 for(const [action,target,current]of [['motion_render',['foreign',13],selected],['motion_render',['owned-project',14],selected],['motion_render',['owned-project',13],{...selected,can_edit:false}],['shell_execute',['owned-project',13],selected],['motion_render',['owned-project',13,'forged'],selected]])await assert.rejects(()=>run('x',action,target,current,callback))
 assert.equal(writes,0)
})
test('status polling remains fresh beyond the mutation replay bound',async()=>{
 const run=sceneCommandRegistry();let reads=0
 for(let i=0;i<120;i++)assert.equal((await run('poll-'+i,'motion_status',['owned-project',13],selected,async()=>({message:String(++reads)}))).message,String(i+1))
})
test('render only queues; applying and playback require separate explicit commands',async()=>{
 const p=ports();assert.equal((await executeSceneCommand('motion_render',p)).state,'queued');assert.deepEqual(p.calls,['render'])
 await executeSceneCommand('motion_apply',p);assert.deepEqual(p.calls,['render','apply'])
 assert.equal((await executeSceneCommand('motion_play',p)).videoUrl,'blob:verified-native')
})
test('disabled Motion authorization and dirty editor settings never dispatch mutation',async()=>{
 const p=ports();p.motionEnabled=false;await assert.rejects(()=>executeSceneCommand('motion_render',p),/활성화/);assert.deepEqual(p.calls,[])
 p.motionEnabled=true;p.dirty=true
 for(const action of ['motion_prepare','motion_render','motion_retry','motion_apply','ae_render'])await assert.rejects(()=>executeSceneCommand(action,p),/작업저장/)
 assert.deepEqual(p.calls,[]);await executeSceneCommand('motion_cancel',p);assert.deepEqual(p.calls,['cancel'])
})
test('server asset and SHA failures remain preparation-required instead of fabricated success',async()=>{
 const p=ports();p.native=async()=>({state:'preparation_required',error:'저장 음성 SHA가 다릅니다.',missing:[{asset:'recording',prepare:'기존 음성의 원본 SHA를 확인해 주세요.'}]})
 const result=await executeSceneCommand('motion_render',p);assert.equal(result.state,'preparation_required');assert.match(result.message,/SHA/);assert.equal(result.missing[0].asset,'recording');assert.equal(result.videoUrl,undefined)
})
test('AE explicit production reuses the no-sound path and never invokes Native',async()=>{
 const p=ports();p.motionEnabled=false;await executeSceneCommand('ae_render',p);assert.deepEqual(p.calls,['ae-render-sound-false'])
 p.aeRender=async()=>({ae_accepted:false,error:'HTTP409 stale revision'});await assert.rejects(()=>executeSceneCommand('ae_render',p),/409/)
})
test('unverified application and absent AE output cannot be shown as complete',async()=>{
 const p=ports();p.native=async()=>({job:{state:'rendering'}});await assert.rejects(()=>executeSceneCommand('motion_apply',p),/適用|적용/)
 p.aeRead=async()=>({state:'queued'});await assert.rejects(()=>executeSceneCommand('ae_play',p),/결과 영상/)
 p.ready=false;await assert.rejects(()=>executeSceneCommand('motion_status',p),/연결/)
})
