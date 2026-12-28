const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path')
const load=require('./load-ts-module.cjs')
process.env.NEXT_PUBLIC_SUPABASE_URL='https://fixture.supabase.co'
process.env.SUPABASE_SERVICE_ROLE_KEY='test-only-no-network'
const lib=n=>load(path.join(__dirname,'../lib',n+'.ts'))
const t=lib('costcoTelegram'),svc=lib('costcoService'),pw=lib('costcoPlaywright')
const now=Date.now(),access={bot:'123456:testing_only_abcdefghijklmnopqrstuvwxyz',chat:'-100123456789'}
const policy={...lib('commercePricing').emptyCommercePricing({variants:[]}),confirmed:true,
    commission_rate:'6',payment_rate:'0',other_rate:'0',target_margin_rate:'20',
    shipping_cost:'3500',packaging_cost:'500',other_cost:'0',fixed_fee:'0',shipping_income:'0'}
const prefs=()=>({...t.noAlerts,enabled:true,since:now-1000})
const item={code:'01',name:'테스트 500g x 2',url:'https://www.costco.co.kr/p/01',price:19970,previous:29990,
    stock:'inStock',at:now,signals:['가격 하락','재입고'],checked:now,match:{price:32900,at:now}}
const fixture=()=>({source:'test',started:now-200,last:now,items:{'id:01':structuredClone(item)}})
const noop=async()=>{}
test('alert settings and Playwright mode do not activate a stopped monitor or leak secrets',async()=>{
    let row=null
    const store={get:async k=>k==='commerce_costco_control_v1'?row:null,insert:async(key,v)=>row={key,value:JSON.stringify(v)},cas:async(prev,v)=>row={key:prev.key,value:JSON.stringify(v)}}
    const setup={action:'save',revision:0,mode:'playwright',interval:24,enabled:false}
    await assert.rejects(svc.configure({...setup,enabled:true},store),/권한/)
    await svc.configure(setup,store)
    await svc.configure({action:'telegram',revision:1,alertsEnabled:true,changes:true,...access},store)
    const view=await svc.overview(new URLSearchParams(),store)
    assert.equal(view.config.mode,'playwright')
    assert(view.config.hasTelegram&&view.config.alerts.enabled&&!view.config.enabled)
    for(const x of [access.bot,access.chat])assert(!(row.value+JSON.stringify(view)).includes(x))
    await assert.rejects(svc.configure({action:'run',revision:2},store),/권한/)
    assert.deepEqual(await lib('costcoSchedule').runCostcoSchedule(store),{active:false})
    await svc.configure({action:'telegram',clearTelegram:true,revision:2},store)
    assert.equal((await svc.overview(new URLSearchParams(),store)).config.hasTelegram,false)
})
test('credentials must be paired, numeric chat, invalid token rejected',()=>{
    for(const bad of [{bot:'token'},{...access,chat:'abc'},{...access,bot:access.bot+'/x'},{}])
        assert.throws(()=>t.telegramConfig({...bad,alertsEnabled:true,changes:true}))
})
test('one digest per transition, checkpoint before send, no repeat on fresh identical prices',async()=>{
    const b=fixture(),p=prefs(),calls=[]
    const send=async(_,text)=>{calls.push(text);return 'sent'}
    await t.notify(b,p,access,policy,async()=>{assert(b.alerts.sending);calls.push('stored')},send)
    assert.equal(calls[0],'stored')
    for(const token of ['29,990원','19,970원','10,020원','재입고','끝자리','32,900원','6,956원','21.14%',item.url])assert(calls[1].includes(token))
    await t.notify(b,p,access,policy,noop,send)
    b.items['id:01'].signals=[];b.items['id:01'].at=b.last=now+1
    await t.notify(b,p,access,policy,noop,send)
    assert.equal(calls.length,2)
})
test('profit-only waits for match and detects re-entry, failed, stale and partial scans are held',async()=>{
    const b=fixture(),p={...prefs(),onlyProfit:true},i=b.items['id:01']
    let sent=0
    const check=()=>t.notify(b,p,access,policy,noop,async()=>{sent++;return 'sent'})
    i.match=null;await check();assert.equal(sent,0)
    i.match={price:32900,at:now};await check();await check();assert.equal(sent,1)
    i.match.price=21000;await check();i.match.price=32900;await check();assert.equal(sent,2)
    for(const entry of [{errors:['bad']},{failed:true},{scan:{}},{started:now-48*3600000}])
        assert.equal(t.digest({...fixture(),...entry},prefs(),policy,now),null)
})
test('rate limit respects retry delay, unknown delivery never triggers automatic repeat',async()=>{
    const p=prefs(),b=fixture()
    const r=t.delivery(429,{ok:false,parameters:{retry_after:610}})
    assert.equal(r.retry,610)
    await t.notify(b,p,access,policy,noop,async()=>r)
    assert(p.retry>=now+610000)
    let attempts=0
    const send=async()=>{attempts++;throw Error('timeout')}
    await t.notify(b,p,access,policy,noop,send);assert.equal(attempts,0)
    p.retry=0;await t.notify(b,p,access,policy,noop,send)
    assert(!p.enabled);assert.equal(attempts,1)
    await t.notify(b,prefs(),access,policy,noop,send);assert.equal(attempts,1)
    assert.equal(t.delivery(200,{ok:true,result:{message_id:1}}),'sent')
    assert.equal(t.delivery(403,{ok:false}),'rejected')
})
test('large event sets stay within Telegram limits and show total count',()=>{
    const b=fixture()
    b.items=Object.fromEntries(Array.from({length:120},(_,k)=>['id:'+k,{...item,code:String(k),name:'예시'.repeat(100)}]))
    const result=t.digest(b,prefs(),policy,now)
    assert(result.text.includes('120건'));assert(result.text.length<4096)
    assert.equal(Object.keys(result.history.seen).length,120)
})
test('real Chromium handles lazy content, skips assets, and stops on an access limit without any network', {skip:!process.env.AIR_CHROMIUM_FIXTURE},async()=>{
    const browser=await require('playwright-core').chromium.launch({executablePath:process.env.AIR_CHROMIUM_FIXTURE,headless:true})
    const url='https://www.costco.co.kr/c/cos_1',requested=[]
    try{
        const context=await browser.newContext({serviceWorkers:'block',offline:true})
        const newPage=context.newPage.bind(context)
        let denied=false
        // Replace only the transport. Renderer, request policy, waits and DOM extraction are real.
        context.newPage=async()=>{
            const page=await newPage(),route=page.route.bind(page)
            page.route=(pattern,handler)=>route(pattern,async r=>{
                const req=r.request(),type=req.resourceType()
                const html='<body style="height:4000px"><img src="/image.png"><img src="https://invalid.example/logo"><script>onscroll=async()=>{const r=await fetch("/catalog");document.body.insertAdjacentHTML("beforeend",await r.text())}</script></body>'
                const cards='<div class="search-pagination-container">1 - 1 / 1</div><sip-product-list-item><a class="lister-name" href="/p/01">예시</a><span class="product-price-amount">19,970원</span><button class="add-to-cart__btn">담기</button></sip-product-list-item>'
                await handler({request:()=>req,abort:()=>r.abort(),fetch:async()=>{
                    requested.push(req.url());return {status:()=>denied?429:200,dispose:noop}
                },fulfill:()=>r.fulfill({status:200,contentType:'text/html; charset=utf-8',body:type==='document'?html:cards})})
            })
            return page
        }
        const read=await pw.catalogReader(context)
        await assert.rejects(read('https://invalid.example/c/cos_1'))
        const parsed=lib('costcoCatalog').parsePage(await read(url),{path:'/c/cos_1',start:1})
        assert.equal(parsed.rows[0].price,19970)
        assert.deepEqual(requested,[url,'https://www.costco.co.kr/catalog'])
        denied=true
        await assert.rejects(read(url),e=>e.code==='http_429')
        assert.equal(context.pages().length,0)
    }finally{await browser.close()}
})
test('anonymous rendering only permits the two required bootstrap posts, not cookies or account operations',()=>{
    const {allowedRequest}=lib('costcoGuest')
    const page='https://www.costco.co.kr/c/cos_10'
    const allow=(url,method='GET',type='fetch')=>allowedRequest(url,method,type,page)
    const init='https://firebaseinstallations.googleapis.com/v1/projects/sip-web-prod-kr/installations'
    const config='https://firebaseremoteconfig.googleapis.com/v1/projects/sip-web-prod-kr/namespaces/firebase:fetch'
    assert(allow(init,'POST'));assert(allow(config+'?key=fixture','POST'))
    assert(!allow(config+'/other','POST'));assert(!allow(init.replace('.com/','.com.invalid/'),'POST'))
    assert(!allow('https://www.costco.co.kr/authorizationserver/oauth/token','POST'))
    assert(!allow('https://www.costco.co.kr/cart','POST'));assert(!allow('https://other.example/'))
    assert(allow(page,'GET','document'));assert(!allow(page+'?page=1','GET','document'))
    assert(!allow(init,'POST','document'));assert(!allow(page,'GET','image'))
})
test('follow a renamed category only when the origin, category ID and page match',()=>{
    const {listingRedirect}=lib('costcoGuest')
    const target=new URL('https://www.costco.co.kr/old/c/cos_2.4.14?page=1')
    const path='/new/c/cos_2.4.14?page=1'
    assert.equal(listingRedirect(target,path).pathname,'/new/c/cos_2.4.14')
    assert.equal(listingRedirect(target,path+'&itm_medium=blueNav&itm_term=giftset').search,'?page=1')
    assert.equal(listingRedirect(target,path+'&q=filter'),null)
    for(const bad of ['/maintenance/','/new/c/cos_2.4.15?page=1',path+'0','//example.com'+path,
        'https://test@www.costco.co.kr'+path,path+'#account',target.href]){
        assert.equal(listingRedirect(target,bad),null)
    }
    const cat=lib('costcoCatalog')
    const menu=Array.from({length:100},(_,i)=>'<a href="/c/cos_'+i+'">상품</a>').join('')+
        '<a href="/c/LG">브랜드</a><a href="/c/FY27_P5W1">행사</a><a href="https://example.com/c/other">외부</a>'
    assert.equal(cat.categories(menu,true).length,102)
    assert.equal(cat.categories(menu).length,100)
    const html='<div class="search-pagination-container">1 - 1 / 2</div><sip-product-list-item><a class="lister-name" href="/p/01">예시</a></sip-product-list-item><div class="pagination"><a href="'+path+'">2</a></div>'
    const task={path:target.pathname,start:1}
    assert.equal(cat.parsePage(html,task).next.path,path)
    assert.throws(()=>cat.parsePage(html.replace(path,'/c/cos_3?page=1'),task))
})
test('rendered cards replace stale first paint before pagination is read',{skip:!process.env.AIR_CHROMIUM_FIXTURE},async()=>{
    const browser=await require('playwright-core').chromium.launch({executablePath:process.env.AIR_CHROMIUM_FIXTURE,headless:true})
    try{
        const context=await browser.newContext({serviceWorkers:'block',offline:true})
        const newPage=context.newPage.bind(context)
        context.newPage=async()=>{
            const page=await newPage(),route=page.route.bind(page)
            page.route=(pattern,handler)=>route(pattern,async r=>{
                const req=r.request(),isDoc=req.resourceType()==='document'
                const html='<base href="/spartacus/assets/"><div class="search-pagination-container">1 - 1 / 1203</div><sip-product-list-item><a class="lister-name" href="/p/01">샘플</a><span class="product-price-amount">24,490원</span></sip-product-list-item><script>setTimeout(async()=>{await fetch("/api/v2/sites/korea/search?q=fixture");document.querySelector(".search-pagination-container").textContent="1 - 1 / 1086";setTimeout(()=>document.querySelector(".product-price-amount").textContent="21,490원",800)},300)</script>'
                await handler({request:()=>req,abort:()=>r.abort(),fetch:async()=>({status:()=>200,dispose:async()=>{}}),
                    fulfill:()=>r.fulfill({status:200,contentType:isDoc?'text/html; charset=utf-8':'application/json',body:isDoc?html:JSON.stringify({products:[{code:'01',price:{value:21490}}],pagination:{totalResults:1086}})})})
            })
            return page
        }
        const read=await pw.catalogReader(context)
        const result=await read('https://www.costco.co.kr/c/SpecialPriceOffers')
        assert.match(result,/>1 - 1 \/ 1086</)
        assert.match(result,/>21,490원</)
        assert.equal(context.pages().length,0)
    }finally{await browser.close()}
})
test('scheduler integrates browser reader, persistence and notification without any live operation',async ctx=>{
    const previousFetch=global.fetch
    global.fetch=async()=>{throw Error('network disabled')}
    ctx.after(()=>{global.fetch=previousFetch})
    const storage=lib('gcsStorage'),scan=lib('costcoScan')
    const saved=[],messages=[]
    let row=null
    const store={get:async key=>key==='commerce_costco_control_v1'?row:null,
        insert:async(key,v)=>row={key,value:JSON.stringify(v)},cas:async(prev,v)=>{
            assert.equal(prev,row)
            return row={key:prev.key,value:JSON.stringify(v)}
        }}
    const reader=async()=>'<html></html>'
    ctx.mock.method(pw,'withCatalogBrowser',async work=>work(reader))
    ctx.mock.method(scan,'collect',async (book,c,access,deadline,read)=>{
        assert.equal(read,reader)
        const at=Date.now()
        Object.assign(book,fixture(),{last:at,started:at,source:c.source})
        book.items['id:01'].at=at
        c.next=at+86400000
        return true
    })
    ctx.mock.method(storage,'uploadGcsBuffer',async({data})=>saved.push(JSON.parse(require('node:zlib').gunzipSync(data))))
    const notify=t.notify
    ctx.mock.method(t,'notify',async (...args)=>notify(...args,async(_,text)=>{
        assert.equal(saved.at(-1).alerts.sending,true)
        messages.push(text)
        return 'sent'
    }))
    const setup={action:'save',revision:0,mode:'playwright',interval:24,enabled:true,approved:true}
    await svc.configure(setup,store)
    await svc.configure({action:'telegram',revision:1,alertsEnabled:true,changes:true,...access},store)
    const schedule=lib('costcoSchedule')
    assert.deepEqual(await schedule.runCostcoSchedule(store),{active:true,ok:true})
    assert.equal(messages.length,1)
    assert.equal(saved.length,2)
    assert.equal(saved.at(-1).alerts.sending,undefined)
    assert.equal((await schedule.runCostcoSchedule(store)).active,false)
    await svc.configure({action:'stop',revision:2},store)
    assert.equal((await schedule.runCostcoSchedule(store)).active,false)
    assert.equal(messages.length,1)
})
