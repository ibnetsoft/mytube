const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path')
const load=require('./load-ts-module.cjs')
process.env.NEXT_PUBLIC_SUPABASE_URL='https://fixture.supabase.co'
process.env.SUPABASE_SERVICE_ROLE_KEY='fixture-service-key-no-network'
const lib=n=>load(path.join(__dirname,'../lib/'+n+'.ts'))
const cat=lib('costcoCatalog'),src=lib('costcoSourcing'),scan=lib('costcoScan'),svc=lib('costcoService')
const policy={...lib('commercePricing').emptyCommercePricing({variants:[]}),confirmed:true,
    commission_rate:'6',payment_rate:'0',other_rate:'0',target_margin_rate:'20',
    shipping_cost:'3500',packaging_cost:'500',other_cost:'0',fixed_fee:'0',shipping_income:'0'}
const now=Date.now(),item={code:'01',name:'예시 견과류 500g x 2',url:'https://www.costco.co.kr/p/01',price:19970,stock:'inStock'}
const offer={mallName:'판매자',title:'<b>예시</b> 견과류 500g × 2',productType:'1',lprice:'32900'}
const plan=()=>({source:'test',next:0,retry:0,interval:24,message:''})
const feed=(items=[item])=>JSON.stringify({complete:true,asOf:new Date(now),total:items.length,items})
const commit=(book,row,at)=>src.finish(book,{source:'test',started:at-1,queue:[],pending:{['id:'+row.code]:row},errors:[],done:1},at)
const instant=async()=>{}
test('full dated feeds reject missing, duplicated, stale, foreign and malformed rows',()=>{
    assert.deepEqual(cat.parseFeed(feed(),now).rows,[item])
    for(const bad of [feed([]),feed([item,item]),feed([{...item,price:0}]),feed([{...item,url:'https://evil.example/p/01'}]),feed().replace('"total":1','"total":2'),feed().replace('true','false')])
        assert.throws(()=>cat.parseFeed(bad,now))
    assert.throws(()=>cat.parseFeed(feed(),now+86400001))
})
test('catalog verifies list count, next link and buy button, never unit price',()=>{
    const html='<div class="search-pagination-container">1 - 1 / 2</div><sip-product-list-item><a class="lister-name" href="/p/01">예시 견과류 500g x 2</a><span class="product-price-amount">19,970원</span>100g당 200원<button class="add-to-cart__btn">담기</button></sip-product-list-item><ul class="pagination"><a href="/c/cos_1?page=1">2</a></ul>'
    const page={start:1,path:'/c/cos_1'},r=cat.parsePage(html,page)
    assert.deepEqual(r.rows,[item]);assert.equal(r.next.start,2)
    assert.throws(()=>cat.parsePage(html,r.next))
    assert.throws(()=>cat.parsePage(html.replace('?page=1','?page=3'),page))
    assert.equal(cat.parsePage(html.replace('<button','<button disabled'),page).rows[0].stock,'unknown')
    assert.throws(()=>cat.categories('<html></html>'))
})
test('clearance fires once, lower price and restock can coincide, missing is not sold out',()=>{
    const book={items:{}},get=()=>book.items['id:01']
    commit(book,item,now);assert.deepEqual(get().signals,['신규 끝자리'])
    commit(book,item,now+1);assert.deepEqual(get().signals,[]);assert.equal(get().history.length,1)
    commit(book,{...item,stock:'outOfStock'},now+2)
    commit(book,{...item,price:18700},now+3);assert.deepEqual(get().signals,['가격 하락','재입고'])
    commit(book,{...item,code:'02'},now+4);assert.equal(get().stock,'inStock')
    assert.equal(src.estimate(get(),policy,now+5,book.last).status,'미확인')
})
test('reject different packs, preowned goods, unverified codes and self comparisons',()=>{
    assert.equal(cat.matchOffer(item.name,[{...offer,title:item.name+'0'},{...offer,productType:'4'},{...offer,mallName:'코스트코'}],now),null)
    assert.equal(cat.matchOffer('견과류',[{...offer,title:'견과류'}],now),null)
    assert.equal(cat.matchOffer(item.name,[offer,{...offer,lprice:'31900'}],now).price,31900)
})
test('real pricing engine uses all costs, excludes cold comparisons and missing settings',()=>{
    const i={...item,at:now,match:cat.matchOffer(item.name,[offer],now)}
    const r=src.estimate(i,policy,now,now)
    assert.equal(r.profit,6956);assert.equal(r.margin,21.14);assert(r.qualified)
    for(const v of [src.estimate(i,null,now,now),src.estimate(i,policy,now+86400001,now),
        src.estimate({...i,stock:'unknown'},policy,now,now),src.estimate({...i,price:29000},policy,now,now)])
        assert(!v.qualified)
    assert(src.estimate({...i,match:null},policy,now,now).target>item.price)
})
test('scheduled feed and lookup use checkpoints, price failures back off and stale rows are held',async()=>{
    const book={items:{}},p=plan(),a={feed:'fixture',id:'test',secret:'test'}
    assert(await scan.collect(book,p,a,now+60000,async()=>feed(),instant))
    assert(!await scan.collect(book,p,a,now+60000,async()=>{throw Error('too early')},instant))
    await scan.compare(book,p,a,now+60000,async()=>{throw Error('offline')},instant)
    assert(p.retry>now);p.retry=0
    await scan.compare(book,p,a,now+60000,async name=>cat.matchOffer(name,[offer],now),instant)
    assert.equal(book.items['id:01'].match.price,32900)
    assert.equal(src.priceQueue(book,Date.now()).length,0)
    p.next=0
    await assert.rejects(scan.collect(book,p,a,now+60000,async()=>feed([]),instant))
    assert.equal(book.last,now)
})
test('duplicates across categories merge, conflicting values withhold recommendation',()=>{
    const work={queue:[{},{}],pending:{},sameCategory:[],done:0}
    src.mergePage(work,[item],null);src.mergePage(work,[{...item,price:20000}],null)
    assert.equal(Object.keys(work.pending).length,1);assert.equal(work.pending['id:01'].stock,'unknown')
})
test('default off, approval required, credentials never returned, revision and lease enforced',async()=>{
    let row=null
    const store={get:async key=>key==='commerce_costco_control_v1'?row:null,
        insert:async(key,v)=>row={key,value:JSON.stringify(v)},cas:async(prev,v)=>row={key:prev.key,value:JSON.stringify(v)}}
    assert.equal((await svc.tick(store)).active,false)
    const input={action:'save',revision:0,mode:'feed',interval:24,feed:'https://example.org/test-secret',enabled:true}
    await assert.rejects(svc.configure(input,store),/권한/)
    await assert.rejects(svc.configure({...input,approved:true,feed:'https://127.0.0.1/x'},store))
    await svc.configure({...input,enabled:false},store)
    assert(!row.value.includes('test-secret'))
    assert(!JSON.stringify(await svc.overview(new URLSearchParams(),store)).includes('test-secret'))
    await assert.rejects(svc.configure(input,store),/변경/)
    await svc.configure({...input,revision:1,approved:true},store)
    row.value=JSON.stringify({...JSON.parse(row.value),lease:Date.now()+10000})
    assert.equal((await svc.tick(store)).active,false)
})
test('inactive scheduler reads only one control key and never claims a job',async()=>{
    const {runCostcoSchedule}=lib('costcoSchedule')
    for(const value of [null,{enabled:false},{enabled:true,approvedAt:1,wake:Date.now()+60000}]){
        let reads=0
        const result=await runCostcoSchedule({get:async k=>{
            assert.equal(k,'commerce_costco_control_v1')
            reads++
            return value&&{value:JSON.stringify(value)}
        }})
        assert.equal(result.active,false)
        assert.equal(reads,1)
    }
})
