process.env.NEXT_PUBLIC_SUPABASE_URL='https://fixture.invalid'
process.env.SUPABASE_SERVICE_ROLE_KEY='fixture-service-key-no-network'
const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const {japanCategory,japanPage,japanPrice,japanDefaults,japanRules}=load('lib/japanCategory.ts')
const {japanImport}=load('lib/japanImport.ts'),{collectJapan,japanRate}=load('lib/japanProvider.ts')
const {domesticPayload}=load('lib/domesticMarketPayloads.ts')
const {domesticListingIssues}=load('lib/domesticMarketCatalog.ts')
const url='https://www.amazon.co.jp/b?node=1234&tag=foo'
const item={asin:'B012345678',title:'木製 収納',price:{currency:'JPY',value:1200},image:'https://cdn.example.org/photo.jpg',rating:4.5,ratings_total:40}
const rules={...japanDefaults,fx:10,shipping:2000,minProfit:4000}
const profile={manufacturer:'테스트',origin:'실제 원산지',category_id:'12345678',as_phone:'02-123-4567',as_description:'전화 상담',notice_type:'ETC',purchase_tax:'EXCLUDED',shipping:{outboundLocationId:'11',returnLocationId:'22',deliveryCompany:'CJGLS',deliveryFee:'0',returnDeliveryFee:'2000',exchangeDeliveryFee:'4000'}}
const data={category_results:[item],pagination:{current_page:1,total_pages:2}}
const row={...japanPage(data,1,rules).rows[0],stock:2,model:'M-1',ko:'나무 수납함'}
const b={url,rules,profile,rows:[row],rights:true,confirmed:true,page:1}
test('카테고리 노드만 전달, 임의 호스트·단일 상품·키워드 차단',()=>{
    assert.equal(japanCategory(url).url,'https://www.amazon.co.jp/s?node=1234')
    assert.equal(japanCategory('https://amazon.co.jp/s?rh=n%3A123%2Cn%3A345').node,'345')
    for(const u of [url.replace('.jp','.jp.invalid'),url.replace('www','user@www'),url.replace('/b?','/dp/B012345678?'),url.replace('/b?','/s?k=test&'),url.replace('https','http'),url.replace('1234','0')])assert.throws(()=>japanCategory(u))
})
test('중복, 광고, 규제 후보, 잘못된 통화, 품절 제외 및 알 수 없는 재고 보존',()=>{
    const d=japanPage({category_results:[item,item,...[{sponsored:true},{title:'医薬品'},{price:{currency:'USD',value:42}},{stock:0},{rating:2},{brand:'Excluded'}].map((v,i)=>({...item,...v,asin:'B00000000'+i}))]},1,{...rules,rating:4,exclude:'EXCLUDED'})
    assert.equal(d.rows.length,1);assert.equal(d.rows[0].stock,null);assert.equal(Object.keys(d.skips).length,7)
    assert.throws(()=>japanPage(data,2,rules))
})
test('원가·마진·최저 이익과 판매가 상한 검증',()=>{
    const a=japanPrice(1200,rules)
    assert.equal(a.price%100,0);assert.ok(a.profit>=4000&&a.profit/a.price>=0.2)
    assert.throws(()=>japanRules({...rules,fee:80}));assert.throws(()=>japanRules({...rules,fx:0}))
})
test('확인 없이 수량을 만들거나 중복·내부 주소를 등록하지 않음',()=>{
    for(const override of [{confirmed:false},{rights:false},{rows:[row,row]},{rows:[{...row,stock:null}]},{rows:[{...row,image:'https://127.0.0.1/test'}]},{profile:{...profile,purchase_tax:''}}])assert.throws(()=>japanImport({...b,...override}))
})
test('네이버 구매대행 상세페이지와 기타 재화 고시, 쿠팡 차단',()=>{
    const x=japanImport(b).items[0],c=x.markets[0].config,p=x.product
    p.assets=[{...x.photos[0],id:'photo',sha256:'a'.repeat(64),mime_type:'image/jpeg'}]
    const o=domesticPayload(p,c,{}).originProduct
    assert.equal(o.detailAttribute.productInfoProvidedNotice.etc.modelName,'M-1')
    assert.equal(o.detailAttribute.customsTaxType,'EXCLUDED')
    assert.equal(o.detailAttribute.certificationTargetExcludeContent.kcExemptionType,'OVERSEAS')
    assert.match(o.detailContent,/나무 수납함/);assert.doesNotMatch(o.detailContent,/1200|amazon.co.jp/)
    assert.ok(domesticListingIssues(p,{...c,market:'coupang'}).some(x=>x.includes('네이버 전용')))
    assert.throws(()=>domesticPayload(p,{...c,purchase_tax:undefined},{}))
})
test('외부 키와 접근 제한, 고정 일본 도메인, 번역, 한도, 환율 (모의 응답)',async t=>{
    process.env.AMAZON_JP_ALLOWED_OWNERS='tester'
    process.env.AMAZON_JP_RAINFOREST_KEY='fixture';process.env.AMAZON_JP_TRANSLATE_KEY='fixture'
    let usage
    const store={get:async()=>usage&&{value:JSON.stringify(usage)},insert:async(k,v)=>usage=v,cas:async(k,v)=>usage=v}
    const calls=[]
    t.mock.method(global,'fetch',async (url,opts)=>{
        const u=new URL(url);calls.push(u)
        if(u.hostname==='www.ecb.europa.eu')return new Response("<Cube time='2026-12-30'><Cube currency='JPY' rate='160'/><Cube currency='KRW' rate='1600'/></Cube>")
        if(u.hostname==='translation.googleapis.com')return Response.json({data:{translations:[{translatedText:'수납함'}]}})
        return Response.json(data)
    })
    await assert.rejects(collectJapan('other',b,store));assert.equal(calls.length,0)
    const got=await collectJapan('tester',{...b,translate:true},store)
    assert.equal(got.rows[0].ko,'수납함');assert.equal(calls[0].searchParams.get('category_id'),'1234')
    assert.equal(calls[0].searchParams.get('amazon_domain'),'amazon.co.jp')
    assert.equal(got.total,2);assert.ok(!JSON.stringify(got).includes('fixture'))
    const personal=await collectJapan('other',{...b,providerKey:'test_personal'},store)
    assert.equal(calls.at(-1).searchParams.get('api_key'),'test_personal')
    assert.ok(!JSON.stringify([personal,usage]).includes('test_personal'))
    usage.pages=100;await assert.rejects(collectJapan('tester',b,store),/한도/)
    assert.equal((await japanRate()).fx,10)
})
