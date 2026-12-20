const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),load=require('./load-ts-module.cjs')
const lib=load('lib/shoppingAssetLibrary.ts'),shopping=load('lib/shoppingShorts.ts'),cases=require('./shopping-asset-cases.json')
test('web and local worker resolve identical model/background/template IDs for Unicode URL seeds',()=>{
 const python=require('node:child_process').execFileSync('python',['-c',`import json\nfrom worker.shopping_asset_library import resolve\nraw=json.loads(${JSON.stringify(JSON.stringify(lib.defaultAssetSelection()))})\nprint(json.dumps([resolve(raw,k,'https://shop.example/의류🧥',g) for k,g in [('tops','female'),('outerwear','male'),('tops',None)]]))`],{cwd:'..',encoding:'utf8',env:{...process.env,PYTHONIOENCODING:'utf-8'}})
 const worker=JSON.parse(python),web=[['tops','female'],['outerwear','male'],['tops',null]].map(([k,g])=>lib.resolveShoppingAssets(lib.defaultAssetSelection(),k,'https://shop.example/의류🧥',g))
 assert.deepEqual(worker,web)
})
for(const row of cases)test(`apparel classification ${row.name}`,()=>{
 const p={name:row.name,evidence:[{id:'n',field:'name',value:row.name},{id:'d',field:'description',value:row.description}],images:['unreviewed-url']}
 const plan=shopping.recommendShopping(p)
 assert.equal(plan.apparel_kind,row.kind);assert.equal(plan.apparel_model_gender,row.gender)
 const resolved=lib.resolveShoppingAssets(lib.defaultAssetSelection(),plan.apparel_kind,'https://shop.example/의류🧥',plan.apparel_model_gender)
 if(row.kind){assert.equal(resolved.garment_kind,row.kind);if(row.gender)assert.equal(resolved.model.gender,row.gender)}else assert.equal(resolved,null)
})
test('explicit model and template stay chosen; legacy absence and none keep product-only path',()=>{
 const raw={...lib.defaultAssetSelection(),mode:'outerwear',model_id:'sa-f35-01',template_id:'outerwear-detail-v1',background_id:'living-warm'}
 const plan=lib.resolveShoppingAssets(raw,'tops','seed','male')
 assert.equal(plan.model.name,'유나');assert.equal(plan.template.id,raw.template_id);assert.equal(plan.background.id,raw.background_id)
 assert.equal(plan.status,'references_prepared_product_images_need_review')
 assert.equal(lib.normalizeShoppingAssets(undefined),undefined);assert.equal(lib.resolveShoppingAssets(undefined,'tops'),null)
 assert.equal(lib.resolveShoppingAssets({...raw,mode:'none'},'tops'),null)
 for(const changed of [{model_id:'https://untrusted.example/model.png'},{version:2},{template_id:'tops-essential-v1'},{preferences:{}}])assert.throws(()=>lib.normalizeShoppingAssets({...raw,...changed}))
 assert.throws(()=>lib.resolveShoppingAssets({...lib.defaultAssetSelection(),mode:'tops',preferences:{gender:'female',age_band:'20s',body_type:'athletic',style:'office'}},'tops'))
})
function harness(){
 const slots=[];let cursor=0,tree
 const react={useState(v){const i=cursor++;if(!(i in slots))slots[i]=typeof v==='function'?v():v;return[slots[i],n=>slots[i]=typeof n==='function'?n(slots[i]):n]}}
 const out={};new Function('exports','require',ts.transpileModule(fs.readFileSync('components/ShoppingAssetLibrary.tsx','utf8'),{compilerOptions:{module:1,target:9,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText)(out,id=>{
  if(id==='react')return react;if(id==='react/jsx-runtime')return require(id);if(id==='next/image')return{__esModule:true,default:()=>null};if(id.endsWith('shoppingAssetLibrary'))return lib;if(id.endsWith('topicUiText'))return{topicUiText:(_l,t)=>t};throw Error(id)
 })
 const descendants=n=>!n||typeof n!=='object'?[]:[n,...[n.props?.children].flat(Infinity).flatMap(descendants)]
 const render=()=>{cursor=0;tree=out.default({locale:'ko',disabled:false,inferredKind:null,inferredGender:null,seed:'fixture'});return tree}
 const nodes=()=>descendants(tree),find=label=>nodes().find(n=>n.props?.['aria-label']===label)
 const click=node=>{node.props.onClick();render()},change=(label,value)=>{find(label).props.onChange({target:{value}});render()}
 const value=()=>JSON.parse(nodes().find(n=>n.props?.name==='shopping_asset_selection').props.value)
 render();return{nodes,render,find,click,change,value}
}
test('model filters, template/background choices and hidden payload use actual library assets',()=>{
 const h=harness();assert.equal(h.value().mode,'auto')
 h.click(h.nodes().find(n=>n.type==='button'&&n.props['aria-expanded']===false))
 h.change('의류 착장 유형','outerwear');h.change('모델 성별','male');h.change('모델 연령대','50_60s');h.change('모델 체형','fuller')
 assert(h.find('모델 선택 태호'));assert(!h.find('모델 선택 서아'));h.click(h.find('모델 선택 태호'))
 h.click(h.nodes().find(n=>n.props?.id==='shopping-assets-tab-templates'));assert(!h.find('템플릿 선택 상의 · 기본 착장형'))
 h.click(h.find('템플릿 선택 아우터 · 구조·디테일형'))
 h.click(h.nodes().find(n=>n.props?.id==='shopping-assets-tab-backgrounds'));h.click(h.find('배경 선택 따뜻한 실내'))
 assert.deepEqual([h.value().model_id,h.value().template_id,h.value().background_id],['sa-m55-02','outerwear-detail-v1','living-warm'])
 assert(JSON.stringify(h.nodes()).includes('/shopping-library/v1/sa-m55-02.webp'))
 h.change('의류 착장 유형','none');assert(!h.find('선택한 쇼핑 자산'))
})
