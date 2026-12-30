const assert=require('node:assert/strict'), test=require('node:test')
const load=require('./load-ts-module.cjs')
process.env.NEXT_PUBLIC_SUPABASE_URL='https://test.invalid'
process.env.SUPABASE_SERVICE_ROLE_KEY='fixture'
const pc=load('lib/productionCenter.ts'),{names}=load('lib/productionLabels.ts')
const {seriesDefaults}=load('lib/dailySeries.ts')
const item={...seriesDefaults[0],enabled:true,revision:'initial'}
const auth=load('app/api/admin/_auth.ts')
const {supabaseAdmin}=load('lib/supabaseAdmin.ts')
const route=load('app/api/admin/production-center/route.ts')
const url='https://test.invalid/api/admin/production-center'
test('snapshot preserves the seven distinct series and drops unrecognized fields',()=>{
    const items=Object.keys(names).map(id=>({id,day:'2026-12-29',start:'21:00',status:'registered',secret:'do not return'}))
    const raw=()=>JSON.stringify({at:1000,minimum:15,free:2,items})
    assert.equal(pc.parseSnapshot(raw()).items.length,7)
    assert(!JSON.stringify(pc.parseSnapshot(raw())).includes('secret'))
    items[0].external=true
    items[0].starts=['01:50','09:50','17:50','19:50']
    assert.deepEqual(pc.parseSnapshot(raw()).items[0].starts,items[0].starts)
    items[0].starts=['01:50','25:60']
    assert.equal(pc.parseSnapshot(raw()).items[0].starts,undefined)
    items[0].status='bad'
    assert.equal(pc.parseSnapshot(raw()),null)
    items.pop()
    assert.equal(pc.parseSnapshot(raw()),null)
})
test('stock is off by default, scoped by revision and channel, limited to approved series',()=>{
    const raw=JSON.stringify(pc.stockSetting(item,2,'fixture'))
    assert.equal(pc.targetOf(item,raw,'fixture'),2)
    assert.equal(pc.targetOf(item,undefined,'fixture'),0)
    assert.equal(pc.targetOf({...item,revision:'new'},raw,'fixture'),0)
    assert.equal(pc.targetOf({...item,channel:'other'},raw,'fixture'),0)
    assert.equal(pc.targetOf(item,raw,'other'),0)
    for(const id of ['defense','travel','amazon'])assert.throws(()=>pc.stockSetting({...item,id},2,'fixture'))
    assert.throws(()=>pc.stockSetting(item,4,'fixture'))
})
test('a missing measurement is not zero and a different channel is excluded',()=>{
    const empty=JSON.stringify({channel:item.channel,videos:[]})
    assert.deepEqual(pc.performanceFor(item.id,empty).windows,[])
    assert.equal(pc.performanceFor('amazon',empty),null)
})
test('denies unauthenticated and delegated requests before reading data',async()=>{
    assert.equal((await route.GET(new Request(url))).status,403)
    auth.requireSuperAdmin=async()=>({user:{email:auth.SUPER_ADMIN_EMAIL}})
    assert.equal((await route.GET(new Request(url+'?email=x'))).status,403)
    assert.equal((await route.PUT(new Request(url,{method:'PUT',headers:{'x-impersonate-email':'x'}}))).status,403)
})
test('only stock setting can be written, schedule and execution keys are untouched',async()=>{
    auth.requireSuperAdmin=async()=>({user:{email:auth.SUPER_ADMIN_EMAIL}})
    let writes=[]
    supabaseAdmin.from=()=>({
        select(){return this},in(){return this},abortSignal(){return {data:[]}},
        upsert(row){writes.push(row);return this},single(){return {data:writes.at(-1)}}
    })
    const put=(body)=>route.PUT(new Request(url,{method:'PUT',body:JSON.stringify(body)}))
    assert.equal((await put({...item,target:1})).status,400)
    assert.equal((await put({...item,target:3,revision:'stale'})).status,409)
    assert.equal((await put({...item,target:3})).status,200)
    assert.deepEqual(writes.map(w=>w.key),['air_center_v1:stock:ko-drama'])
    const r=await route.GET(new Request(url))
    assert.match(r.headers.get('Cache-Control'),/no-store/)
    assert.equal((await r.json()).settings.length,4)
})

test('studio overview accepts only direct owner sessions and only returns display fields',async()=>{
    const std=load('lib/stdWeb.ts')
    const overview=load('app/api/std/daily-series/overview/route.ts')
    const target='https://test.invalid/api/std/daily-series/overview'
    const saved=std.requireStdUser,from=supabaseAdmin.from
    let reads=0
    try{
        const owner=auth.SUPER_ADMIN_EMAIL
        std.requireStdUser=async()=>({ok:false,response:new Response(null,{status:401})})
        assert.equal((await overview.GET(new Request(target))).status,401)
        const session=(authenticatedEmail,email=authenticatedEmail)=>{
            std.requireStdUser=async()=>({ok:true,requester:{authenticatedEmail,email}})
        }
        const items=Object.keys(names).map(id=>({id,day:'2026-12-30',start:'21:00',status:'registered',until:124,ready:['secret']}))
        supabaseAdmin.from=table=>({
            select(fields){assert.equal(table,'global_settings');assert.equal(fields,'value');return this},
            eq(key,value){assert.equal(key,'key');assert.equal(value,pc.snapshotKey);return this},
            abortSignal(){return this},
            maybeSingle(){reads++;return {data:{value:JSON.stringify({at:900,free:3,minimum:2,items})}}}
        })
        for(const identity of [['other@example.test'],[owner,'other@example.test'],['other@example.test',owner]]){
            session(...identity)
            assert.equal((await overview.GET(new Request(target))).status,403)
        }
        session(owner)
        assert.equal((await overview.GET(new Request(target+'?impersonate='+owner))).status,403)
        assert.equal((await overview.GET(new Request(target,{headers:{'x-impersonate-email':owner}}))).status,403)
        assert.equal(reads,0)
        const result=await overview.GET(new Request(target))
        assert.equal(result.status,200)
        assert.match(result.headers.get('cache-control'),/no-store/)
        const {snapshot}=await result.json()
        assert.equal(snapshot.items.length,7)
        assert.deepEqual(Object.keys(snapshot).sort(),['at','items'])
        assert.deepEqual(Object.keys(snapshot.items[0]).sort(),['day','id','start','status'])
        assert.equal(reads,1)
        assert.equal(overview.PUT,undefined)
    }finally{std.requireStdUser=saved;supabaseAdmin.from=from}
})
