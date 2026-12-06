const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),load=require('./load-ts-module.cjs')
// Execute the actual component handlers with persistent hook state. A background
// refresh must not advance the version belonging to an unsaved editor draft.
function editor(file,initial){
 const slots=[],effects=[],cleanups=[];let cursor=0,tree,props=initial
 const react={useState(value){const i=cursor++;if(!(i in slots))slots[i]=value;return [slots[i],v=>slots[i]=typeof v==='function'?v(slots[i]):v]},useRef(value){const i=cursor++;if(!(i in slots))slots[i]={current:value};return slots[i]},useEffect(fn){const i=cursor++;if(!effects[i]){effects[i]=true;cleanups.push(fn())}}}
 const output={};new Function('exports','require',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:1,target:9,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText)(output,id=>{
  if(id==='react')return react
  if(id==='react/jsx-runtime')return require(id)
  if(id.endsWith('stdShortsProduction'))return load('lib/stdShortsProduction.ts')
  if(id.endsWith('stdOutputFormat'))return load('lib/stdOutputFormat.ts')
  if(id.endsWith('stdThumbnailRender'))return {renderThumbnailFile:async()=>new File(['png'],'cover.png',{type:'image/png'})}
  return {__esModule:true,default:()=>null}
 })
 const render=(next=props)=>{props=next;cursor=0;tree=output.default(props);return tree}
 function find(node,predicate){if(!node||typeof node!=='object')return;if(predicate(node))return node;for(const child of [node.props?.children].flat(Infinity)){const result=find(child,predicate);if(result)return result}}
 render();return {render,button:label=>find(tree,n=>n.type==='button'&&n.props.children===label).props.onClick,unmount:()=>cleanups.forEach(fn=>fn?.())}
}
const format={version:1,mode:'shorts',aspect_ratio:'9:16'},plan={version:1,target_seconds:35,structure:'explain'}
const project={id:'p',status:'in_progress',project_payload:{render_settings:{output_format:format,shorts_production:plan},shorts_cover_design:{revision:'first',background_url:'https://fixture.invalid/bg.png',text_layers:[]}}}
test('plan draft retains the version it was opened with across a same-project refresh',async()=>{
 const original=global.fetch,requests=[];let saved=0
 try{
  global.fetch=async(_url,opts)=>{requests.push(JSON.parse(opts.body));return {ok:false,json:async()=>({error:'version conflict'})}}
  const props={project:structuredClone(project),headers:{},onSaved:()=>saved++},e=editor('components/StdShortsProductionPanel.tsx',props)
  const refreshed=structuredClone(project);refreshed.project_payload.render_settings.shorts_production={...plan,target_seconds:40}
  e.render({...props,project:refreshed});await e.button('기획 목표 저장')()
  assert.deepEqual(requests[0].base,plan);assert.equal(saved,0)
 }finally{global.fetch=original}
})
test('cover draft cannot overwrite another saved revision after a background refresh',async()=>{
 const original=global.fetch,requests=[];let n=0,saved=0
 try{
  global.fetch=async(url,opts)=>{
   if(url.endsWith('/shorts-production')){requests.push(JSON.parse(opts.body));return {ok:false,json:async()=>({error:'version conflict'})}}
   if(url.endsWith('/init'))return {ok:true,json:async()=>({storage_upload_url:'https://fixture.invalid/put'})}
   if(url.endsWith('/complete'))return {ok:true,json:async()=>({asset:{id:String(++n)}})}
   return {ok:true,blob:async()=>new Blob(['png'],{type:'image/png'})}
  }
  const props={project:structuredClone(project),scenes:[],headers:{},onSaved:()=>saved++},e=editor('components/StdShortsCoverEditor.tsx',props)
  const refreshed=structuredClone(project);refreshed.project_payload.shorts_cover_design.revision='second'
  e.render({...props,project:refreshed});await e.button('세로 커버 저장')()
  assert.equal(requests[0].base,'first');assert.equal(saved,0)
 }finally{global.fetch=original}
})
