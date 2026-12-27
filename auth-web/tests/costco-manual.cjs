const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path')
const load=require('./load-ts-module.cjs')
process.env.NEXT_PUBLIC_SUPABASE_URL='https://fixture.supabase.co'
process.env.SUPABASE_SERVICE_ROLE_KEY='fixture-service-key-no-network'
const lib=n=>load(path.join(__dirname,'../lib',n+'.ts'))
const svc=lib('costcoService'),scheduler=lib('costcoSchedule')
const policy={...lib('commercePricing').emptyCommercePricing({variants:[]}),confirmed:true,
    commission_rate:'6',payment_rate:'0',other_rate:'0',target_margin_rate:'20',
    shipping_cost:'3500',packaging_cost:'500',other_cost:'0',fixed_fee:'0',shipping_income:'0'}
function memory(){
    const db=new Map()
    function put(key,value){const row={key,value:JSON.stringify(value)};db.set(key,row);return row}
    put('commerce_autopilot_admin_v1',{markets:{naver:policy}})
    return {get:async k=>db.get(k)||null,insert:async(k,v)=>db.has(k)?null:put(k,v),
        cas:async(row,v)=>db.get(row.key)===row?put(row.key,v):null}
}
const save=(store,manualRevision,rows)=>svc.configure({action:'observe',manualRevision,rows},store)
const view=(store,params='')=>svc.overview(new URLSearchParams('view=manual&'+params),store)
const first=['https://www.costco.co.kr/shop/p/0123?utm=xyz','상품 1L','29,990원','품절']
const second=['AB-02','다른 상품','11,000','구매 가능']
test('manual rows are independent of scheduling and preserve other item times, stock and price history',async()=>{
    const store=memory()
    assert.deepEqual(await save(store,0,[first,second]),{added:2,updated:0,manualRevision:1})
    const before=await view(store)
    assert.equal(before.rows.find(x=>x.code==='0123').url,'https://www.costco.co.kr/shop/p/0123')
    await save(store,1,[['0123','상품 1L','19,970','구매 가능','32,900']])
    const after=await view(store),row=after.rows.find(x=>x.code==='0123')
    assert.deepEqual(after.rows.find(i=>i.code==='AB-02'),before.rows.find(i=>i.code==='AB-02'))
    assert.deepEqual(row.signals,['가격 하락','재입고'])
    assert.equal(row.history.length,2);assert.equal(row.profit,6956)
    assert.equal((await view(store,'filter=profit')).total,1)
    assert.equal((await svc.overview(new URLSearchParams(),store)).total,0)
    assert.equal(await store.get(scheduler.costcoControlKey),null)
    assert.deepEqual(await scheduler.runCostcoSchedule(store),{active:false})
    await save(store,2,[['0123','상품 1L','19,970','구매 가능']])
    assert.equal((await view(store,'q=0123')).rows[0].market,null)
})
test('bad imports are atomic, duplicate codes, stale edits and unsafe links rejected',async()=>{
    const store=memory()
    for(const bad of [[first,first],[first,['0124','bad','1,9','품절']],[first,['0124','bad','0','품절']],
        [['https://bad.example/p/01','fake','100','품절']],[['bad','bad','100','재고?']],Array(201).fill(first)])
        await assert.rejects(save(store,0,bad))
    assert.equal((await view(store)).total,0)
    await save(store,0,[first])
    await assert.rejects(save(store,0,[second]),/변경/)
    assert.equal((await view(store)).total,1)
})
test('200 Excel rows, filters and pagination use the manual list alone',async()=>{
    const store=memory()
    await save(store,0,Array.from({length:200},(_,n)=>[String(n),'상품 '+n,'1,700','구매 가능']))
    const list=await view(store,'filter=ending&page=5')
    assert.equal(list.total,200);assert.equal(list.rows.length,40)
})
const setup={action:'save',mode:'web',enabled:false,interval:24,revision:0}
test('a saved external feed still requires permission and scheduling is never implicit',async()=>{
    const store=memory()
    await svc.configure({...setup,mode:'feed',feed:'https://example.org/feed'},store)
    await assert.rejects(svc.configure({action:'once',revision:1},store),/권한/)
    const ctrl=JSON.parse((await store.get(scheduler.costcoControlKey)).value)
    assert.equal(ctrl.enabled,false);assert.equal(ctrl.approvedAt,0)
})
test('first click runs the complete public catalog once, through pagination, without granting scheduled access',async ctx=>{
    const store=memory(),key=scheduler.costcoControlKey
    const storage=lib('gcsStorage'),scan=lib('costcoScan'),pw=lib('costcoPlaywright')
    let saved,homes=0,pages=0
    ctx.mock.method(storage,'uploadGcsBuffer',async({data})=>{saved=data})
    ctx.mock.method(storage,'downloadGcsObject',async()=>saved)
    const reader=async url=>{
        const u=new URL(url)
        assert.equal(u.origin,'https://www.costco.co.kr')
        if(u.pathname==='/'){
            homes++
            return Array.from({length:100},(_,i)=>'<a href="/c/cos_'+i+'">분류</a>').join('')
        }
        pages++
        const id=u.pathname.split('_').pop(),first=id==='0'&&!u.search
        const code=u.search?'100':id
        return '<div class="search-pagination-container">'+(first?'1 - 1 / 2':u.search?'2 - 2 / 2':'1 - 1 / 1')+'</div>'+
            '<sip-product-list-item><a class="lister-name" href="/p/'+code+'">예시 '+code+'</a>'+
            '<span class="product-price-amount">19,970원</span><button class="add-to-cart__btn">담기</button></sip-product-list-item>'+
            (first?'<ul class="pagination"><a href="/c/cos_0?page=1">2</a></ul>':'')
    }
    ctx.mock.method(pw,'withCatalogBrowser',async work=>work(reader))
    const collect=scan.collect
    ctx.mock.method(scan,'collect',(...args)=>collect(...args,async()=>{}))
    const catalog=()=>svc.overview(new URLSearchParams(),store)
    assert.equal((await catalog()).config.mode,'playwright')
    assert.equal(await store.get(key),null)
    await assert.rejects(svc.configure({action:'continueOnce',revision:0},store),/진행 중/)
    const click={action:'once',revision:0}
    const results=await Promise.allSettled([svc.configure(click,store),svc.configure(click,store)])
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
    let batch=results.find(r=>r.status==='fulfilled').value
    assert.equal(batch.more,true)
    assert.equal((await catalog()).scan.done,35)
    assert.deepEqual(await scheduler.runCostcoSchedule(store),{active:false})
    await assert.rejects(svc.configure(click,store),/변경/)
    for(let i=0;i<2&&batch.more;i++)batch=await svc.configure({action:'continueOnce',revision:batch.revision},store)
    assert.equal(batch.more,false)
    assert.equal(batch.progress.errors,0)
    assert.equal(batch.progress.count,101)
    const view=await catalog()
    assert.equal(view.total,101)
    assert.equal(view.config.enabled,false)
    assert.equal(view.config.approved,false)
    assert.equal(view.config.next,null)
    await assert.rejects(svc.configure({action:'continueOnce',revision:batch.revision},store),/진행 중/)
    await assert.rejects(svc.configure({...setup,enabled:true,revision:batch.revision},store),/권한/)
    assert.deepEqual(await scheduler.runCostcoSchedule(store),{active:false})
    assert.deepEqual(await svc.tick(store),{active:false})
    assert.equal(homes,1)
    assert.equal(pages,101)
})
test('access limit stops a button run without scheduling another attempt',async ctx=>{
    const store=memory(),pw=lib('costcoPlaywright'),storage=lib('gcsStorage')
    const {ProductReadError}=lib('shoppingProductSource')
    ctx.mock.method(storage,'uploadGcsBuffer',async()=>{})
    ctx.mock.method(pw,'withCatalogBrowser',async work=>work(async()=>{throw new ProductReadError('제한','http_429')}))
    const result=await svc.configure({action:'once',revision:0},store)
    assert.equal(result.ok,false)
    assert.equal(result.more,false)
    assert.match(result.message,/429/)
    await assert.rejects(svc.configure({action:'once',revision:result.revision},store),/대기/)
    assert.deepEqual(await scheduler.runCostcoSchedule(store),{active:false})
    assert.equal(pw.withCatalogBrowser.mock.calls.length,1)
})
test('only interactive requests advance the single scan, never Telegram or a second pass',async ctx=>{
    const store=memory()
    await svc.configure({...setup,approved:true},store)
    await svc.configure({action:'telegram',revision:1,bot:'123456:testing_only_abcdefghijklmnopqrstuvwxyz',chat:'-100123456789',alertsEnabled:true,changes:true},store)
    const original=global.fetch
    global.fetch=async()=>{throw Error('network disabled')}
    ctx.after(()=>{global.fetch=original})
    const storage=lib('gcsStorage'),scan=lib('costcoScan'),telegram=lib('costcoTelegram')
    let saved,reads=0
    ctx.mock.method(storage,'uploadGcsBuffer',async({data})=>{saved=data})
    ctx.mock.method(storage,'downloadGcsObject',async()=>saved)
    ctx.mock.method(telegram,'notify',async()=>assert.fail('unexpected Telegram send'))
    ctx.mock.method(scan,'collect',async(book,c)=>{
        reads++
        if(reads===1)book.scan={source:c.source,done:2,queue:[{}],pending:{},errors:[]}
        else{
            assert.equal(book.scan.done,2)
            delete book.scan
            Object.assign(book,{source:c.source,pages:3,last:Date.now(),started:Date.now()})
        }
        return true
    })
    const once=revision=>svc.configure({action:'once',revision},store)
    const first=await once(2)
    assert.equal(first.more,true);assert.equal(first.progress.left,1)
    assert.deepEqual(await scheduler.runCostcoSchedule(store),{active:false})
    await assert.rejects(once(2),/변경/)
    const last=await once(first.revision)
    assert(last.ok);assert.equal(last.more,false);assert.equal(reads,2)
    assert.equal(JSON.parse((await store.get(scheduler.costcoControlKey)).value).enabled,false)
    assert.equal(telegram.notify.mock.calls.length,0)
})
