process.env.NEXT_PUBLIC_SUPABASE_URL='https://fixture.invalid'
process.env.SUPABASE_SERVICE_ROLE_KEY='fixture-service-key-no-network'
const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const {japanOffer,japanPlan,japanPolicy,applyJapanPlan}=load('lib/japanInventory.ts')
const {JapanSyncService}=load('lib/japanSyncService.ts')
const {readJapanOffer}=load('lib/japanProvider.ts')
const asin='B012345678',date='2026-12-31',p={owner:'test@example.invalid',external:false}
const product={contract:'commerce_product/v1',external_id:'amazon-jp-'+asin,name:'원본',description:'판매자 설명',assets:[],variants:[{sku:asin,id:asin,options:[],stock:6,price:'15000',currency:'KRW'}],
    facts:[{field:'reference_url',value:'https://www.amazon.co.jp/dp/'+asin},{field:'source_jp_review',value:'confirmed',source:'seller_confirmed'}]}
const policy={fx:10,dailyFx:false,shipping:1000,fee:5,margin:15,minProfit:1000,hours:6,cap:10,safety:2,maxChange:20,restock:false}
const raw=(changes={})=>({request_info:{success:true},request_parameters:{type:'stock_estimation',asin,amazon_domain:'amazon.co.jp'},stock_estimation:{asin,has_stock_estimation:true,stock_level:5,min_quantity:1,in_stock:true,price:{currency:'JPY',value:1200},seller:{id:'seller'},...changes}})
const offer=(changes={})=>japanOffer(raw(changes),asin)
test('가격, 안전재고, 수량 상한과 환율 계산 및 원본 보존',()=>{
    const v=japanPlan(product,policy,offer())
    assert.equal(v.stock,3);assert.equal(v.price,16300)
    const next=applyJapanPlan(product,v,policy)
    assert.equal(next.variants[0].stock,3);assert.equal(product.variants[0].stock,6);assert.equal(next.description,product.description)
    assert.equal(japanPlan(product,policy,offer({stock_level:22})).stock,6)
    assert.equal(japanPlan(product,{...policy,restock:true},offer({stock_level:22})).stock,10)
    assert.equal(japanPlan(product,policy,offer(),{fx:11,date}).price,17800)
    assert.throws(()=>japanPolicy({...policy,hours:0}));assert.throws(()=>japanPolicy({...policy,restock:'true'}))
})
test('재고 미제공, 응답 불일치, 오래된 자료, 다른 통화와 최소 구매수량 차단',()=>{
    for(const changes of [{stock_level:null},{stock_level:0},{in_stock:false},{asin:'B000000000'},{has_stock_estimation:false},{min_quantity:2},{price:{currency:'USD',value:12}},{seller:{}}])assert.throws(()=>offer(changes))
    const bad=raw();bad.request_parameters.amazon_domain='amazon.com';assert.throws(()=>japanOffer(bad,asin))
    assert.throws(()=>japanOffer({...raw(),request_metadata:{processed_at:'2020-01-01'}},asin))
    const out=offer({stock_level:0,in_stock:false,price:null})
    const v=japanPlan(product,policy,out);assert.equal(v.stock,0);assert.equal(v.price,15000)
})
function setup(){
    const rows=new Map();let seq=0
    const put=(key,v)=>{const r={key,value:JSON.stringify(v),updated_at:String(++seq)};rows.set(key,r);return r}
    const store={get:async k=>rows.get(k)||null,insert:async(k,v)=>rows.has(k)?null:put(k,v),cas:async(r,v)=>r.updated_at===rows.get(r.key)?.updated_at?put(r.key,v):null}
    const current={id:'p1',connection_id:'c1',product:structuredClone(product),revision:1}
    const state={calls:0,saves:0,source:offer(),error:false}
    const port={read:async(pr,id)=>{assert.equal(pr.owner,p.owner);assert.equal(id,current.id);return structuredClone(current)},
        save:async(pr,b)=>{assert.equal(b.expected_revision,current.revision);assert.equal(b.connection_id,'c1');state.saves++;current.revision++;current.product=b.product;return current},
        offer:async(owner,id,key)=>{assert.equal(owner,p.owner);assert.equal(key,'personal-fixture-key');state.calls++;if(state.error)throw Error('provider refused');return state.source}}
    const service=new JapanSyncService(store,port)
    const input={product_id:'p1',providerKey:'personal-fixture-key',revision:0,productRevision:1,policy,confirmed:true,enabled:true,saveKey:true}
    const pointer=()=>[...rows.values()].find(r=>r.key.startsWith('japan_sync_watch_v1:'))
    const due=()=>{const row=[...rows.values()].find(r=>r.key.includes(':jpsync:'));put(row.key,{...JSON.parse(row.value),due:0})}
    const start=async()=>{const v=await service.preview(p,input);return service.apply(p,{...input,token:v.token})}
    return {service,rows,state,current,input,start,due,pointer,store}
}
test('검토만으로 저장하지 않고, 키 저장 동의와 버전 검사 및 재사용 방지',async()=>{
    const {service,rows,state,input}=setup()
    const {token}=await service.preview(p,input)
    assert.equal(state.saves,0)
    await assert.rejects(service.apply(p,{...input,token,saveKey:false}))
    await assert.rejects(service.apply(p,{...input,token,providerKey:'other-key'}))
    const saved=await service.apply(p,{...input,token})
    assert.equal(saved.savedKey,true);assert.equal(state.saves,1)
    assert.ok(!JSON.stringify([...rows.values(),saved]).includes(input.providerKey))
    await assert.rejects(service.apply(p,{...input,token}))
    await assert.rejects(service.state({...p,external:true},'p1'))
})
test('예약의 중복 실행 차단, 미확인 보류, 명시 품절 처리 및 예약 해제',async()=>{
    const {service,state,start,current,due,pointer}=setup()
    await start()
    assert.equal(await service.scheduled(pointer()),'idle')
    state.error=true;due();assert.equal(await service.scheduled(pointer()),'held')
    assert.equal(state.saves,1);assert.equal(current.product.variants[0].stock,3)
    state.error=false;state.source=offer({stock_level:0,in_stock:false});due()
    const ptr=pointer()
    const runs=await Promise.all([service.scheduled(ptr),service.scheduled(ptr)])
    assert.deepEqual(runs.sort(),['busy','processed']);assert.equal(state.calls,3)
    assert.equal(current.product.variants[0].stock,0);assert.equal(current.product.variants[0].price,'16300')
    state.source=offer();due();await service.scheduled(pointer())
    assert.equal(current.product.variants[0].stock,0)
    const last=await service.state(p,'p1')
    const stopped=await service.stop(p,{product_id:'p1',revision:last.revision})
    assert.equal(stopped.savedKey,false);assert.equal(stopped.enabled,false);assert.equal(await service.scheduled(pointer()),'idle')
})
test('판매자 변경, 급격한 변동, 수동 수정은 예약을 중단',async()=>{
    for(const code of ['seller','price','manual']){
        const {service,state,current,start,due,pointer}=setup()
        await start();due()
        if(code==='manual')current.revision++
        if(code==='seller')state.source=offer({seller:{id:'new'}})
        if(code==='price')state.source=offer({price:{currency:'JPY',value:3300}})
        assert.equal(await service.scheduled(pointer()),'held')
        assert.equal(state.saves,1);assert.equal((await service.state(p,'p1')).enabled,false)
    }
})
test('미추정 시 명시 품절을 추가 조회하고 ASIN 및 국가 대조',async t=>{
    const {store}=setup(),types=[]
    t.mock.method(global,'fetch',async url=>{
        const q=new URL(url).searchParams
        types.push(q.get('type'));assert.equal(q.get('amazon_domain'),'amazon.co.jp')
        if(q.get('type')==='stock_estimation')return Response.json(raw({has_stock_estimation:false}))
        return Response.json({request_info:{success:true},request_parameters:{type:'product',asin,amazon_domain:'amazon.co.jp'},product:{asin,buybox_winner:{availability:{type:'out_of_stock'}}}})
    })
    const r=await readJapanOffer(p.owner,asin,'mock',store)
    assert.equal(r.units,0);assert.deepEqual(types,['stock_estimation','product'])
})
