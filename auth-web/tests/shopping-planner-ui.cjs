const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),load=require('./load-ts-module.cjs')
const planner=load('lib/shoppingShorts.ts')
function harness(){
 const slots=[],requests=[];let cursor=0,tree
 const react={useState(value){const i=cursor++;if(!(i in slots))slots[i]=value;return[slots[i],v=>slots[i]=v]},useRef(value){const i=cursor++;if(!(i in slots))slots[i]={current:value};return slots[i]},useEffect(){}}
 const out={};new Function('exports','require','fetch',ts.transpileModule(fs.readFileSync('components/ShoppingShortsPlanner.tsx','utf8'),{compilerOptions:{module:1,target:9,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText)(out,id=>{
  if(id==='react')return react;if(id==='react/jsx-runtime')return require(id);if(id.endsWith('shoppingShorts'))return planner;if(id.endsWith('ShoppingAssetLibrary'))return{__esModule:true,default:()=>null};if(id.endsWith('topicUiText'))return{topicUiText:(_locale,text)=>text};throw Error(id)
 },(url,options)=>new Promise(resolve=>requests.push({url,options,resolve})))
 const descendants=node=>!node||typeof node!=='object'?[]:[node,...[node.props?.children].flat(Infinity).flatMap(descendants)]
 const render=()=>{cursor=0;tree=out.default({headers:{Authorization:'fixture-only'},locale:'ko',busy:false});return tree}
 const nodes=()=>descendants(tree)
 const field=name=>nodes().find(n=>n.props?.name===name)
 const change=(name,value)=>{field(name).props.onChange({target:{value}});render()}
 const analyze=()=>{const pending=nodes().find(n=>n.type==='button').props.onClick();render();return pending}
 render();return{render,nodes,field,change,analyze,requests}
}
const response={source:{final_url:'https://shop.example.com/ssd',fetched_at:'2026-12-08T00:00:00Z'},plan:planner.recommendShopping({name:'외장 SSD',evidence:[{id:'n',field:'name',value:'외장 SSD',source:'jsonld'},{id:'d',field:'description',value:'USB-C 연결',source:'jsonld'}],images:['url']})}
const settle=()=>new Promise(resolve=>setImmediate(resolve))
test('URL analysis displays the recommendation and override maps the submitted structure',async()=>{
 const f=harness();assert.equal(f.field('product_url').props.required,true)
 f.change('product_url','https://shop.example.com/ssd');f.change('product_details','사용자 상품 설명');f.analyze()
 assert.equal(f.requests[0].url,'/api/std/shopping-product-plan');assert.equal(f.requests[0].options.headers.Authorization,'fixture-only')
 assert.equal(JSON.parse(f.requests[0].options.body).details,'사용자 상품 설명')
 f.requests[0].resolve({ok:true,json:async()=>response});await settle();f.render()
 assert(f.nodes().some(n=>n.props?.role==='status'));assert.equal(f.field('shopping_structure').props.value,'explain')
 f.change('shopping_format','before_after');assert.equal(f.field('shopping_structure').props.value,'problem_solution')
 assert(JSON.stringify(f.nodes()).includes('동일 조건의 실제 전후 비교 자료'))
})
test('editing URL cancels in-flight analysis and suppresses its stale result',async()=>{
 const f=harness();f.change('product_url','https://shop.example.com/ssd');f.analyze();const old=f.requests[0]
 f.change('product_url','https://shop.example.com/other');assert(old.options.signal.aborted)
 old.resolve({ok:true,json:async()=>response});await settle();f.render();assert(!f.nodes().some(n=>n.props?.role==='status'))
 f.analyze();f.requests[1].resolve({ok:false,json:async()=>({error:'접근 제한'})});await settle();f.render();assert(f.nodes().some(n=>n.props?.role==='alert'))
})
test('new preview route authenticates before reading sources and bounds request data',async()=>{
 const out={};let authorized=false,calls=0
 new Function('exports','require',ts.transpileModule(fs.readFileSync('app/api/std/shopping-product-plan/route.ts','utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText)(out,id=>{
  if(id==='next/server')return{NextResponse:{json:(body,opts={})=>({body,status:opts.status||200})}}
  if(id.endsWith('stdWeb'))return{requireStdUser:async()=>authorized?{ok:true}:{ok:false,response:{status:401}}}
  if(id.endsWith('shoppingProductSource'))return{publicProductUrl:load('lib/shoppingProductSource.ts').publicProductUrl,previewShoppingProduct:async()=>{calls++;return response}}
  throw Error(id)
 })
 const request=body=>out.POST(new Request('https://test.invalid',{method:'POST',body:JSON.stringify(body)}))
 assert.equal((await request({product_url:'https://shop.example.com/ssd'})).status,401);assert.equal(calls,0)
 authorized=true;assert.equal((await request({product_url:'http://127.0.0.1/'})).status,400);assert.equal(calls,0)
 assert.equal((await request({product_url:'https://shop.example.com/ssd',details:'x'.repeat(64001)})).status,400)
 assert.equal((await request({product_url:'https://shop.example.com/ssd'})).status,200);assert.equal(calls,1)
})
