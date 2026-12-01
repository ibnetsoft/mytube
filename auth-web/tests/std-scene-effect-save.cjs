const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), ts = require('typescript'), path = require('node:path')
function route(auth, rpc) {
 const src=fs.readFileSync(path.join(__dirname,'../app/api/std/projects/[projectId]/scene-effects/route.ts'),'utf8')
 const exports={}
 const load = require('./load-ts-module.cjs')
 const mocks={'next/server':{NextResponse:Response},'@/lib/stdWeb':{requireStdUser:auth},'@/lib/supabaseAdmin':{supabaseAdmin:{rpc}},
  '@/lib/stdSceneEffectChoice':load(path.join(__dirname,'../lib/stdSceneEffectChoice.ts')),
  '@/lib/stdFaceExpression':load(path.join(__dirname,'../lib/stdFaceExpression.ts'))}
 new Function('exports','require',ts.transpileModule(src,{compilerOptions:{module:1,target:9}}).outputText)(exports,n=>mocks[n]||require(n))
 return exports
}
const id='53195c94-2ea7-4748-b413-db41265ebfaa'
const request=body=>new Request('https://example.test/api',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(body)})
const user=async()=>({ok:true,requester:{email:'owner@example.test'}})

test('a face direction saves a typed expression with one scene, one target and its source fingerprint',async()=>{
 const writes=[]
 const api=route(user,async(name,args)=>{
  assert.equal(name,'std_apply_scene_effect_choice');writes.push(args)
  return {data:{success:true,scenes:[{scene_number:17,scene_effect_directions:[args.p_choice]}]}}
 })
 const face={id:3,character:'한서아',center:[.66,.29],source_fingerprint:'a'.repeat(64),window:{start:2,duration:1}}
 const apply=(value,scene_numbers=[17])=>api.PATCH(request({scene_numbers,choice:{kind:'direction',id:'face_expression',face_expression:value}}),{params:{projectId:id}})
 assert.equal((await apply(face,[17,18])).status,400)
 assert.equal((await apply({...face,source_fingerprint:'stale'})).status,400)
 const saved=await apply(face)
 assert.equal(saved.status,200)
 assert.equal(writes.length,1)
 const [direction]=(await saved.json()).scenes[0].scene_effect_directions
 assert.deepEqual(direction,{kind:'direction',id:'face_expression',label:'얼굴 표정',note:'',x:.66,y:.29,at:0,face_expression:face})
})
test('saves only selected numbers and the selected effect',async()=>{
 let args
 const api=route(user,async(name,params)=>{assert.equal(name,'std_save_scene_effect');args=params;return {data:{success:true},error:null}})
 const res=await api.PATCH(request({field:'transition_effect',value:'none',scene_numbers:[21,22]}),{params:{projectId:id}})
 assert.equal(res.status,200);assert.deepEqual(args.p_numbers,[21,22]);assert.equal(args.p_owner,'owner@example.test');assert.equal(args.p_value,'none')
})
test('rejects unauthenticated and malformed requests without writing',async()=>{
 let writes=0;const rpc=async()=>{writes++;return {data:{success:true}}}
 assert.equal((await route(async()=>({ok:false,response:new Response(null,{status:401})}),rpc).PATCH(request({}),{params:{projectId:id}})).status,401)
 const api=route(user,rpc)
 for(const body of [{field:'script',value:'x',scene_numbers:[1]},{field:'transition_effect',value:'x',scene_numbers:[1,1]},{field:'transition_effect',value:'x',scene_numbers:[0]}])
  assert.equal((await api.PATCH(request(body),{params:{projectId:id}})).status,400)
 assert.equal(writes,0)
})
test('reports locked or missing projects without reporting success',async()=>{
 for(const [error,status] of [['locked',409],['not_found',404],['missing_scene',400]]) {
  const api=route(user,async()=>({data:{error},error:null}))
  assert.equal((await api.PATCH(request({field:'image_effect',value:'none',scene_numbers:[21]}),{params:{projectId:id}})).status,status)
 }
})

test('stores an ordered list of face cues and rejects competing cues for the same face',async()=>{
 const writes=[]
 const api=route(user,async(_,args)=>{writes.push(args.p_choice);return {data:{success:true,scenes:[]}}})
 const base={id:3,character:'강유진',center:[.35,.23],source_fingerprint:'a'.repeat(64),window:{start:2,duration:1}}
 const laugh={...base,id:5,window:{start:5,duration:1.5}}
 const other={...base,id:5,character:'한서아',center:[.67,.31],window:{start:4,duration:2}}
 const send=list=>api.PATCH(request({scene_numbers:[17],choice:{kind:'direction',id:'face_expression',face_expressions:list}}),{params:{projectId:id}})
 assert.equal((await send([laugh,base,other])).status,200)
 assert.deepEqual(writes[0].face_expressions,[base,other,laugh])
 assert.equal((await send([base,{...laugh,window:{start:2.5,duration:1}}])).status,400)
 assert.equal((await send([base,{...other,character:'',center:[.36,.23],window:{start:2.5,duration:1}}])).status,400)
 assert.equal((await send([base,{...other,source_fingerprint:'f'.repeat(64)}])).status,400)
 assert.equal(writes.length,1)
})

test('picker sends a single validated owner-scoped mutation and reads back row-specific settings',async()=>{
 const writes=[],saved=[{scene_number:1,image_effect:'zoom_in+heat'},{scene_number:2,image_effect:'zoom_in'}]
 const api=route(user,async(name,p)=>{assert.equal(name,'std_apply_scene_effect_choice');writes.push(p);return {data:{success:true,scenes:saved}}})
 const apply=choice=>api.PATCH(request({scene_numbers:[1,2],choice}),{params:{projectId:id}})
 const camera=await apply({kind:'camera',id:'zoom_in',speed:1.5})
 assert.deepEqual((await camera.json()).scenes,saved)
 assert.deepEqual(writes[0],{p_project_id:id,p_owner:'owner@example.test',p_numbers:[1,2],p_choice:{kind:'camera',id:'zoom_in',speed:1.5}})
 const effect={kind:'direction',id:'glow',label:'fake',note:'  약하게  ',x:.3,y:.4,at:.7}
 assert.equal((await apply(effect)).status,200)
 assert.equal(writes[1].p_choice.label,'글로우');assert.equal(writes[1].p_choice.note,'약하게')
 for(const bad of [{...effect,id:'unknown'},{...effect,x:1.1},{kind:'camera',id:'zoom_in',speed:9},{kind:'transition',id:'unknown'}])assert.equal((await apply(bad)).status,400)
 assert.equal(writes.length,2)
 assert.equal((await apply({kind:'remove_direction',id:'glow'})).status,200)
})

test('the picker round-trips optional duration for every AE direction and keeps automatic timing implicit',async()=>{
 const writes=[]
 const api=route(user,async(name,p)=>{
  assert.equal(name,'std_apply_scene_effect_choice')
  writes.push(p.p_choice)
  return {data:{success:true,scenes:p.p_numbers.map(scene_number=>({scene_number,scene_effect_directions:[p.p_choice]}))}}
 })
 const shake={kind:'direction',id:'impact_shake',label:'충격 흔들림',note:'화면 전체 흔들림',x:.48,y:.45,at:.29}
 const apply=choice=>api.PATCH(request({scene_numbers:[1,2],choice}),{params:{projectId:id}})
 const legacy=await apply(shake)
 assert.deepEqual((await legacy.json()).scenes[1].scene_effect_directions,[shake])
 const longer={...shake,duration_seconds:.60}
 const saved=await apply(longer)
 assert.deepEqual((await saved.json()).scenes.map(s=>s.scene_effect_directions),[[longer],[longer]])
 for(const seconds of [.09,-.2,0,null,'0.6',Number.MAX_VALUE])
  assert.equal((await apply({...shake,duration_seconds:seconds})).status,400)
 for(const direction of require('./load-ts-module.cjs')('lib/stdSceneEffectCatalog.ts').STD_SCENE_DIRECTIONS){
  const timed={...longer,...direction}
  const response=await apply(timed)
  assert.equal(response.status,200)
  assert.deepEqual((await response.json()).scenes[0].scene_effect_directions,[timed])
 }
 for(const invalid of [{...longer,id:'unknown'},{kind:'transition',id:'dissolve',duration_seconds:.5},
  {kind:'camera',id:'pan_left',duration_seconds:.5},{kind:'remove_direction',id:'glow',duration_seconds:.5}])
  assert.equal((await apply(invalid)).status,400)
 const reset={...shake,id:'glow',label:'글로우'}
 assert.deepEqual((await (await apply(reset)).json()).scenes[0].scene_effect_directions,[reset])
})
