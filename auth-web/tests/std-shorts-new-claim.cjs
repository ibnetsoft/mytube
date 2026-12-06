const test=require('node:test'), assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript')
const load=require('./load-ts-module.cjs'),shorts=load('lib/stdShortsProduction.ts')
const vertical={version:1,mode:'shorts',aspect_ratio:'9:16'}
async function claim(mode,settings={}){
 const topic={id:777,status:'pending',assigned_at:null,assigned_employee_email:'owner',pregenerated_script:'승인된 테스트 문장.',
  pregenerated_structure:{manual_workflow_contract:'script_manual_workflow/v1',render_settings:{output_format:{...vertical,mode,aspect_ratio:mode==='shorts'?'9:16':'16:9'},...settings},shorts_production:{version:1,target_seconds:30,structure:'explain'},scenes:[{scene_number:1,scene_text:'승인된 테스트 문장.'}]},progress_payload:{}}
 const before=JSON.stringify(topic),writes=[]
 const db={from(table){let operation='select',value,one=false;const q={select(){return q},eq(){return q},is(){return q},limit(){return q},insert(v){operation='insert';value=v;return q},update(v){operation='update';value=v;return q},maybeSingle(){one=true;return q},single(){one=true;return q},then(resolve,reject){
  if(operation!=='select')writes.push({table,operation,value})
  const data=table==='topics_queue'?(operation==='select'?[topic]:[{id:777}]):table==='std_projects'?(operation==='insert'?{id:'fresh-project',...value}:null):[]
  return Promise.resolve({data,error:null}).then(resolve,reject)
 }};return q}}
 const deps={'next/server':{NextResponse:Response},'@/lib/supabaseAdmin':{supabaseAdmin:db},
  '@/lib/stdWeb':{requireStdUser:async()=>({ok:true,requester:{email:'owner',user:{id:'owner-id'}}}),buildStdImageGridPrompts:()=>[],buildStdScenes:t=>t.pregenerated_structure.scenes,firstText:(...v)=>v.find(x=>typeof x==='string'&&x.trim())||'',isPreparedStdTopic:()=>true,normalizeTopicSummary:()=>({topic:'QA',language:'ko',scene_count:1})},
  '@/lib/stdLegacySync':{syncStdProjectToLegacy:async()=>{}},'@/lib/stdCharacterProtection':{protectCharacterReferenceUrls:p=>p},'@/lib/stdUserWebPayload':{stripPostworkDirection:p=>p},'@/lib/stdTopicThumbnail':{topicThumbnailPayloads:()=>({}),restoreTopicThumbnail:p=>p},'@/lib/stdAiSfx':{}}
 const exports={};new Function('exports','require',ts.transpileModule(fs.readFileSync('app/api/std/topics/[topicId]/claim/route.ts','utf8'),{compilerOptions:{module:1,target:9}}).outputText)(exports,id=>deps[id]||load(id.replace('@/','')+'.ts'))
 const response=await exports.POST(new Request('http://localhost/api/std/topics/777/claim',{method:'POST',body:'{}'}),{params:{topicId:'777'}})
 assert.equal(response.status,200);assert.equal(JSON.stringify(topic),before)
 return {project:(await response.json()).project,writes}
}
test('actual new claim retains portrait subtitle defaults, exact seconds and the approved script',async()=>{
 const {project,writes}=await claim('shorts',{subtitle_font_size:'9',subtitle_pos_y:24,subtitle_text_color:'#ffffee',arbitrary_worker_field:'exclude'})
 const s=project.project_payload.render_settings
 assert.equal(s.subtitle_font_size,'9');assert.equal(s.subtitle_pos_y,24);assert.equal(s.subtitle_text_color,'#ffffee');assert.equal(s.arbitrary_worker_field,undefined)
 assert.deepEqual(s.output_format,vertical);assert.equal(s.shorts_production.target_seconds,30);assert.equal(project.project_payload.script,'승인된 테스트 문장.')
 assert.equal(writes.filter(w=>w.table==='std_projects'&&w.operation==='insert').length,1)
 const defaults=(await claim('shorts')).project.project_payload.render_settings;assert.equal(defaults.subtitle_font_size,'8');assert.equal(defaults.subtitle_pos_y,20)
})
test('longform new claim retains its previous settings and cannot inherit Shorts subtitle style',async()=>{
 const {project}=await claim('longform',{subtitle_font_size:'8',subtitle_pos_y:20})
 assert.deepEqual(project.project_payload.render_settings,{output_format:{version:1,mode:'longform',aspect_ratio:'16:9'},ae_scene_delivery:'gcs'})
 assert.deepEqual(shorts.shortsSubtitleSettingsForNewTopic({pregenerated_structure:{render_settings:{output_format:vertical}}}),{})
})
