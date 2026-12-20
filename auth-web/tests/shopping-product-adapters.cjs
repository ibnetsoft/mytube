const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const state=require('./shopping-uniqlo-fixture.json'),source=load('lib/shoppingProductSource.ts'),shopping=load('lib/shoppingShorts.ts')
const url='https://store-kr.uniqlo.com/kr/ko/products/E465185-000/00?colorDisplayCode=09'
const html=()=>Buffer.from('<meta property="og:title" content="Generic title"><meta property="og:image" content="https://images.example.com/navy.jpg"><div class="product-detail"><img src="https://images.example.com/unrelated.jpg"></div><script>window.__PRELOADED_STATE__ = '+JSON.stringify(state)+';</script>')
test('web extracts the actual selected color and same product facts as Python',()=>{
 const p=source.extractShoppingProduct(html(),url),plan=shopping.recommendShopping(p)
 assert.equal(p.name,'젠더리스 크루넥T(5부)');assert.equal(p.selected_options.color_name,'BLACK')
 assert.deepEqual(p.images,['https://images.example.com/black.jpg','https://images.example.com/black-detail.jpg'])
 assert.deepEqual(p.shared_detail_images,['https://images.example.com/shared-blue.jpg'])
 assert.equal(plan.apparel_kind,'tops');assert.equal(plan.apparel_model_gender,null)
 assert(p.evidence.every(f=>f.source.startsWith('public_state:')))
 assert(p.evidence.find(f=>f.field==='description').value.includes('숄더. 여유'))
})
test('bad variant/source JSON cannot silently use a generic global image',()=>{
 for(const changed of [url.replace('=09','=69'),url+'&colorDisplayCode=69',url+'&sizeDisplayCode=005',url.replace('E465185','E123456')])assert.throws(()=>source.extractShoppingProduct(html(),changed))
 assert.throws(()=>source.extractShoppingProduct(Buffer.from(html().toString().replace(';</script>',';throw Error("do not execute");</script>')),url))
 assert.equal(source.extractShoppingProduct(html(),'https://shop.example.com/product').name,'Generic title')
})
