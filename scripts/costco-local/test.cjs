const {test}=require('node:test')
const assert=require('node:assert/strict')
const {collector,classify,Restricted,combine,empty,reconcile}=require('./catalog.cjs')
const {handler,csv}=require('./server.cjs')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const dir=()=>fs.mkdtempSync(path.join(os.tmpdir(),'costco-once-'))
const menu=Array.from({length:100},(_,i)=>'<a href="/c/cos_'+i+'">분류</a>').join('')
const listing=(id,range='1 - 1 / 1',extra='')=>'<div class="search-pagination-container">'+range+'</div>'+
    '<sip-product-list-item><a class="lister-name" href="/p/'+id+'">예시 상품</a>'+
    '<span class="product-price-amount">19,970원</span><button class="add-to-cart__btn">담기</button></sip-product-list-item>'+extra
const request=(handle,method,url,headers={})=>{
    let code
    return new Promise(resolve=>handle({method,url,headers:{host:'127.0.0.1:41783',...headers}},
        {writeHead(s){code=s},end(body){resolve({code,body})}}))
}
test('status and reload never collect; reject unrelated sites, duplicate posts, and missing origin',async()=>{
    let visits=0
    const job=collector(dir(),async url=>{visits++;return url==='/'?menu:listing(url.split('_')[1])},1)
    const serve=handler(job)
    const home=await request(serve,'GET','/')
    const token=home.body.match(/name="local-request" content="([^"]+)"/)[1]
    const valid={origin:'http://127.0.0.1:41783','x-local-request':token}
    assert.equal((await request(serve,'GET','/status')).code,200)
    assert.equal((await request(serve,'GET','/start')).code,404)
    for(const headers of [{},{...valid,origin:'https://not-local.example'},{...valid,host:'wrong.example'},{...valid,'x-local-request':''}]){
        assert.equal((await request(serve,'POST','/start',headers)).code,403)
    }
    assert.equal(visits,0)
    assert.equal((await request(serve,'POST','/start',valid)).code,200)
    assert.equal((await request(serve,'POST','/start',valid)).code,409)
    await request(serve,'POST','/pause',valid)
    while(job.status().active)await new Promise(r=>setTimeout(r,5))
    assert.ok(visits<101)
})
test('one pass resumes a checkpoint, follows the second discount page and never schedules again',async()=>{
    let count=0
    const storage=dir()
    const read=async route=>{
        if(route==='/')return menu+'<a href="/c/SpecialPriceOffers">할인</a>'
        if(route==='/c/SpecialPriceOffers')return listing('1','1 - 1 / 2','<div class="pagination"><a href="/c/SpecialPriceOffers?page=1">2</a></div>')
        if(route.endsWith('page=1'))return listing('101','2 - 2 / 2')
        count++;return listing(route.split('_')[1])
    }
    let job=collector(storage,read,0)
    const started=job.start('start')
    job.pause()
    await started
    assert.equal(job.status().active,false)
    job=collector(storage,read,0)
    assert.equal(count,0)
    await job.start('resume')
    assert.equal(count,100)
    assert.equal(job.status().special,2)
    assert.equal(job.status().count,101)
    assert.equal(job.status().complete,true)
    assert.throws(()=>job.start('resume'))
    assert.equal(collector(storage,read,0).status().active,false)
})
test('failed pages remain incomplete until a manual retry recovers them',async()=>{
    let fixed=false
    const job=collector(dir(),async route=>{
        if(route==='/')return menu
        if(route==='/c/cos_8'&&!fixed)return '<title>Costco</title>'
        return listing(route.split('_')[1])
    },0)
    await job.start('start')
    assert.equal(job.status().complete,false)
    assert.equal(job.status().failed,1)
    fixed=true
    await job.start('retry')
    assert.equal(job.status().complete,true)
    assert.equal(job.status().count,100)
})
test('do not infer member prices or stock and escape formulas in spreadsheet downloads',()=>{
    const html=listing('test').replace(/<span.*<\/button>/,'회원 전용 아이템')
    const item=classify(html,{path:'/c/cos_1',start:1}).rows[0]
    assert.equal(item.price,null);assert.equal(item.member,true);assert.equal(item.stock,'unknown')
    assert.match(csv([{...item,name:'=123'}]),/"'=123"/)
})
test('membership restriction takes priority over an earlier or later promotional price',()=>{
    const item=listing('123'),restricted=item.replace('</button>','</button>회원 전용')
    for(const sequence of [[item,restricted],[restricted,item]]){
        const state=empty()
        for(const html of sequence){
            const task={path:'/c/cos_1',start:1}
            state.queue.push(task)
            combine(state,task,classify(html,task))
        }
        assert.equal(state.items['id:123'].price,null)
        assert.equal(state.items['id:123'].member,true)
    }
})
test('denied source stops immediately and blocks automatic and immediate retries',async()=>{
    let requests=0
    const job=collector(dir(),async()=>{requests++;throw new Restricted('HTTP 429')},0)
    await job.start('start')
    assert.equal(job.status().active,false)
    assert.throws(()=>job.start('resume'))
    assert.equal(requests,1)
})
test('require two matching public listings to clear a price conflict',async()=>{
    const state=empty()
    const first={path:'/c/cos_1',start:1},second={path:'/c/cos_2',start:1}
    state.queue=[first,second]
    const low=listing('456'),high=low.replace('19,970','25,000')
    combine(state,first,classify(low,first))
    combine(state,second,classify(high,second))
    const item=state.items['id:456']
    assert.equal(item.price,null)
    assert.equal(item.checkPath,second.path)
    const check=async(...html)=>{
        const urls=[]
        await reconcile(state,async url=>{urls.push(url);return html.shift()},0,()=>false,()=>{})
        assert.deepEqual(urls,[second.path,second.path])
    }
    await check(high,low)
    assert.equal(item.price,null)
    const privateCard=low.replace('</button>','</button>회원 전용')
    await check(privateCard,privateCard)
    assert.equal(item.price,null)
    await check(high,high)
    assert.equal(item.price,25000)
    assert.equal(item.conflict,undefined)
})
