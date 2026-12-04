const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const clock=load('lib/airMotionClock.ts'),core=load('lib/airMotionPlan.ts'),{FrameBridge}=require('../../scripts/air_motion_headless.cjs')
function fixture(){const key={t:0,x:.5,y:.5,scale:1,rotation:0,opacity:100};return {contract:'air_motion_snapshot/v1',projectId:'test',scope:{kind:'full_project',projectOrigin:'0'},aspect:'16:9',assets:[{id:'art',sha256:'a'.repeat(64),kind:'image',width:960,height:540}],cuts:[{sceneId:'scene-1',cutId:'cut-1',start:'0',end:'4.5975510204',assetId:'art',motion:{source:'image',fit:'contain',direction:'',keys:[key,{...key,t:1,x:.52}],effects:[],transition:'cut'}}],audio:{assetId:'voice',sha256:'b'.repeat(64),contract:'scene_editor_recording/v1',pcm:{sampleRate:48000,sampleCount:220107,sha256:'c'.repeat(64)}},sourceContracts:[]}}
test('exact decimal/sample boundary arithmetic at 44.1 and 48kHz',()=>{
 for(const rate of [44100,48000])for(const n of [rate-1,rate,rate+1])assert.equal(clock.frameAt({numerator:String(n),denominator:String(rate)}),Math.ceil(n*24/rate))
 assert.equal(clock.frameAt('0.04166666666666666666'),1);assert.equal(clock.frameAt('0.04166666666666666667'),2)
 assert.equal(clock.frameAt({numerator:'1',denominator:'24'}),1)
})
for(const n of [4,100,129,10000])test(`${n} scenes use global absolute ceil, native sequence vector`,()=>{const counts=clock.sequenceFrameCounts(Array(n).fill('.26'.replace(/^\./,'0.')));assert.equal(counts.reduce((a,b)=>a+b),Math.ceil(n*26*24/100));if(n===4)assert.deepEqual(counts,[7,6,6,6])})
test('zero-frame scenes and invalid time/PCM are explicitly rejected',()=>{assert.throws(()=>clock.frameLedger([0,.001,.002],{sampleRate:48000,sampleCount:0}),/Zero-frame/);for(const t of [-1,Infinity,NaN])assert.throws(()=>clock.frameAt(t));assert.throws(()=>clock.sequenceFrameCounts([0]));assert.throws(()=>clock.frameLedger([0,1],{sampleRate:48000,sampleCount:-1}))})
test('fractional tail covers both clocks and PCM with final-only pad',()=>{const x=clock.frameLedger([0,'4.5975510204'],{sampleRate:48000,sampleCount:220107});assert.equal(x.frameCount,111);assert.equal(x.outputSampleCount,222000);assert.equal(x.tailPadSamples,1893);assert.equal(x.frameCount/24,4.625);assert.equal(clock.frameLedger([0,1],{sampleRate:48000,sampleCount:48001}).frameCount,25)})
test('plan integrity, origin and random/reverse seeking are deterministic',async()=>{const s=fixture(),before=JSON.stringify(s),p=await core.compileMotionPlan(s);await core.validateMotionPlan(p);assert.equal(JSON.stringify(s),before);assert.equal(p.ledger.frameCount,111)
 const forward=[0,37,110].map(i=>core.evaluateMotionFrame(p,i));assert.deepEqual([110,37,0].map(i=>core.evaluateMotionFrame(p,i)).reverse(),forward)
 const excerpt=fixture();excerpt.scope={kind:'scene_excerpt',projectOrigin:null};assert.equal((await core.compileMotionPlan(excerpt)).scope.projectOrigin,null)
 excerpt.scope.projectOrigin='0';await core.compileMotionPlan(excerpt);excerpt.scope.projectOrigin='12.17';await core.compileMotionPlan(excerpt)
 s.scope.projectOrigin='12';await assert.rejects(()=>core.compileMotionPlan(s),/origin/)
 p.ledger.frameCount++;await assert.rejects(()=>core.validateMotionPlan(p),/integrity/)
})
test('unsupported code, operation, secrets, layers and patch identities fail closed',async()=>{for(const edit of [s=>s.javascript='alert(1)',s=>s.cuts[0].motion.shader='bad',s=>s.cuts[0].motion.effects=[{type:'gif'}],s=>s.cuts[0].motion.direction='bearer secret',s=>s.assets.push({id:'patch',kind:'patch',width:1,height:1,sha256:'d'.repeat(64),parent:{id:'art',sha256:'e'.repeat(64)}}),s=>s.audio.pcm.sampleRate=44100]){const s=fixture();edit(s);await assert.rejects(()=>core.compileMotionPlan(s))}})
test('bounded bridge applies backpressure, validates size/order and acknowledges only written frames',async()=>{let release;const b=new FrameBridge({width:2,height:1,count:2,write:()=>new Promise(r=>release=r)}),bytes=Buffer.alloc(8),pending=b.accept(0,bytes);assert.equal(b.next,0);assert.equal(b.pending,1);await assert.rejects(()=>b.accept(1,bytes),/busy/);release();await pending;assert.equal(b.next,1);await assert.rejects(()=>b.accept(0,bytes));await assert.rejects(()=>b.accept(1,Buffer.alloc(4)));const last=b.accept(1,bytes);release();await last;assert.equal(b.maxPending,1);await assert.rejects(()=>b.accept(2,bytes))})
test('frozen adapter derives a hashed plan and refuses any unimplemented frozen operation',async()=>{
 const {compileFrozenMotionPlan}=load('lib/airMotionFrozenAdapter.ts'),s=fixture(),a=s.assets[0],c=s.cuts[0]
 const f={motion:{fps:24,aspect:'16:9'},audio:{id:'voice',project_id:'test',metadata:{sha256:s.audio.sha256,contract:s.audio.contract}},ordered:[{number:1,start:0,end:c.end,source_kind:'image',source:{id:a.id,project_id:'test',metadata:{sha256:a.sha256}},prepared_direction:c.motion}]}
 const input={projectId:'test',frozen:f,scope:s.scope,dimensions:{art:{width:960,height:540}},pcm:s.audio.pcm},p=await compileFrozenMotionPlan(input)
 assert(p.sourceContracts.some(c=>c.contract==='frozen_motion_snapshot/v1'));await core.validateMotionPlan(p)
 for(const field of ['editor_effect_directions','wuxia_timeline','editor_image_motion','script_worker_directions','unknown_operation']){f.ordered[0][field]={};await assert.rejects(()=>compileFrozenMotionPlan(input),/unsupported adapter/);delete f.ordered[0][field]}
})
test('local helper pins the installed encoder executable and rejects arbitrary commands',()=>{
 const {resolveFfmpeg}=require('../../scripts/air_motion_headless.cjs'),installed=resolveFfmpeg()
 assert(installed.endsWith('.exe'));assert.equal(resolveFfmpeg(installed),installed);assert.throws(()=>resolveFfmpeg('C:/Windows/System32/cmd.exe'),/Only the existing/)
})
module.exports={fixture}
