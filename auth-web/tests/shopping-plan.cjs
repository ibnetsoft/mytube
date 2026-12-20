const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),{EventEmitter}=require('node:events')
const load=require('./load-ts-module.cjs'),planner=load('lib/shoppingShorts.ts')
const cases=require('./shopping-plan-cases.json')
function product(c){return {name:c.name,evidence:[{id:'n',field:'name',value:c.name,source:'jsonld'},...(c.description?[{id:'d',field:'description',value:c.description,source:'jsonld'}]:[])],images:Array(c.images).fill('https://shop.example.com/img.jpg'),unknown_fields:[]}}
for(const c of cases)test(`source-bound plan: ${c.name}`,()=>{
 const p=planner.recommendShopping(product(c));assert.equal(p.category.id,c.category);assert.equal(p.format,c.format);assert.equal(p.visual_style,c.visual)
 assert.equal(p.available_material.pixel_reviewed,false);if(!c.description)assert.equal(p.category.confidence,'tentative')
})
test('explicit choices stay selected and cannot certify a before/after result',()=>{
 const p=planner.recommendShopping(product(cases[1]),{version:1,format:'before_after',visual_style:'hands_demo'})
 assert.equal(p.format,'before_after');assert(p.missing_material.includes('same_condition_before_after_evidence'));assert.equal(p.structure,'problem_solution')
 for(const format of ['__proto__','injected',1])assert.throws(()=>planner.shoppingSelection({version:1,format,visual_style:'auto'}))
})
const source=load('lib/shoppingProductSource.ts')
test('extract only the target product and retain user notes as a distinct source',()=>{
 const html=Buffer.from('<script type="application/ld+json">'+JSON.stringify({'@graph':[
 {'@type':'Product',name:'unrelated',url:'https://shop.example.com/other'},
 {'@type':'Product',name:'USB-C SSD',url:'https://shop.example.com/p',description:'<p>USB-C 연결</p>',image:'/ssd.jpg',additionalProperty:[{name:'규격',value:24,unitText:'cm'}]},
 ]})+'</script>')
 const p=source.extractShoppingProduct(html,'https://shop.example.com/p','사용자 설명')
 assert.equal(p.name,'USB-C SSD');assert(p.evidence.some(f=>f.value==='규격: 24 cm'));assert.equal(p.evidence.at(-1).source,'user_submission:product_details_not_page_verified');assert.equal(p.images.length,1)
 assert.throws(()=>source.extractShoppingProduct(html,'https://shop.example.com/unknown'),/여러 상품/)
})
test('metadata-only title yields a tentative plan; a generic store slogan is not a feature',()=>{
 const p=source.extractShoppingProduct(Buffer.from('<meta property="og:title" content="외장 SSD"><meta property="og:description" content="Smarter Shopping, Better Living! Aliexpress.com">'),'https://shop.example.com/p')
 const plan=planner.recommendShopping(p);assert.equal(plan.format,'purchase_check');assert.equal(plan.category.confidence,'tentative');assert.deepEqual(p.evidence.map(e=>e.field),['name'])
})
test('shopping composition reaches images and covers without changing legacy prompts',()=>{
 const {imagePromptForOutput}=load('lib/stdShortsProduction.ts'),plan=planner.recommendShopping(product(cases[1]))
 const portrait={project_payload:{render_settings:{output_format:{version:1,mode:'shorts',aspect_ratio:'9:16'}},structure:{shopping_video_plan:plan}}}
 assert(imagePromptForOutput('Actual product photo',portrait).includes('[Shopping product composition]'))
 assert(imagePromptForOutput('Actual product photo',portrait).includes('editable diagrams'))
 assert.equal(imagePromptForOutput('Original longform prompt',{project_payload:{}}),'Original longform prompt')
 assert.equal(planner.shoppingCompositionForProject({project_payload:{structure:{}}}),'')
})
test('public URL validation excludes local/credential/encoded local and special IPv6 destinations',()=>{
 for(const value of ['http://127.1/x','http://2130706433/x','https://localhost/a','http://[::1]/a','http://[::ffff:127.0.0.1]/','http://[2002:0808:0808::]/','https://user:pw@shop.example.com','https://shop.local/a','https://shop.example.com:8080/','https://shop.example.com/\nInjected'])assert.throws(()=>source.publicProductUrl(value),value)
 assert(source.publicIp('8.8.8.8'));assert(!source.publicIp('169.254.169.254'));assert(!source.publicIp('100.64.0.1'))
})
function transport(answers,replies){
 const calls=[],out={}
 const request=(url,options,callback)=>{
  calls.push({url:url.href,options});const req=new EventEmitter();req.end=()=>{
   const reply=replies.shift(),res=new EventEmitter();res.statusCode=reply.status||200;res.headers={'content-type':'text/html',...reply.headers};res.destroy=error=>{if(error)res.emit('error',error)}
   callback(res);queueMicrotask(()=>{if(reply.body)res.emit('data',reply.body);res.emit('end')})
  };return req
 }
 new Function('exports','require',ts.transpileModule(fs.readFileSync('lib/shoppingProductSource.ts','utf8'),{compilerOptions:{module:1,target:9,esModuleInterop:true}}).outputText)(out,id=>{
  if(id==='node:dns/promises')return {lookup:async()=>answers.shift()}
  if(id==='node:https'||id==='node:http')return {request}
  if(id==='./shoppingShorts')return planner
  if(id==='./shoppingProductAdapters')return load('lib/shoppingProductAdapters.ts')
  return require(id)
 });return {out,calls}
}
test('DNS pinning, redirect revalidation and credential-free transport',async()=>{
 const {out,calls}=transport([[{address:'8.8.8.8',family:4}],[{address:'127.0.0.1',family:4}]], [{status:302,headers:{location:'https://private.example.com/a'}}])
 await assert.rejects(()=>out.fetchPublicProduct('https://shop.example.com/a'),/공개 인터넷/);assert.equal(calls.length,1)
 assert.equal(calls[0].options.agent,false);assert(!calls[0].options.headers.Cookie);assert(!calls[0].options.headers.Authorization)
 const pinned=await new Promise(resolve=>calls[0].options.lookup('shop.example.com',{},(_err,ip)=>resolve(ip)));assert.equal(pinned,'8.8.8.8')
})
test('compressed payloads stay bounded and HTTPS cannot downgrade',async()=>{
 const bomb=require('node:zlib').gzipSync(Buffer.alloc(4*1024*1024+1))
 const a=transport([[{address:'8.8.8.8',family:4}]],[{headers:{'content-encoding':'gzip'},body:bomb}]);await assert.rejects(()=>a.out.fetchPublicProduct('https://shop.example.com/a'),/압축|용량/)
 const b=transport([[{address:'8.8.8.8',family:4}]],[{status:302,headers:{location:'http://shop.example.com/a'}}]);await assert.rejects(()=>b.out.fetchPublicProduct('https://shop.example.com/a'),/안전하지/)
})
test('unavailable page can use explicit supplied details without claiming a page read',async()=>{
 const a=transport([[{address:'8.8.8.8',family:4}]],[{status:403}])
 const result=await a.out.previewShoppingProduct('https://shop.example.com/a','USB-C 외장 SSD. 사용자가 입력한 연결 설명입니다.')
 assert.equal(result.source.acquisition,'user_submission_only');assert.equal(result.source.fetched_at,null);assert.equal(result.source.final_url,null)
 assert.equal(result.source.sha256_scope,'user_provided_details');assert.equal(result.plan.category.id,'electronics');assert(result.plan.missing_material.includes('product_page'))
 const b=transport([[{address:'127.0.0.1',family:4}]],[])
 await assert.rejects(()=>b.out.previewShoppingProduct('https://shop.example.com/a','USB-C 외장 SSD'),/공개 인터넷/)
})
test('public dual-stack DNS pins a usable IPv4 while still rejecting any private answer',async()=>{
 const a=transport([[{address:'2606:4700:4700::1111',family:6},{address:'8.8.8.8',family:4}]],[{body:Buffer.from('<meta property="og:title" content="SSD">')}])
 await a.out.fetchPublicProduct('https://shop.example.com/a')
 assert.equal(a.calls[0].options.family,4)
 const pinned=await new Promise(resolve=>a.calls[0].options.lookup('shop.example.com',{},(_error,ip)=>resolve(ip)));assert.equal(pinned,'8.8.8.8')
})
