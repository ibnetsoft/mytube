const test = require('node:test')
const assert = require('node:assert/strict')
const {randomUUID} = require('node:crypto')
const load = require('./load-ts-module.cjs')
const {scheduleScope, seriesFromRows, templates, delegatedScheduleRequest} = load('lib/dailySeriesScope.ts')
const {seriesDefaults} = load('lib/dailySeries.ts')
const {dailySlot} = load('lib/dailySeriesRun.ts')
const owner = 'ejsh0519@naver.com'
const anna = 'anna@example.test'
const ben = 'ben@example.test'

test('only the designated account inherits the existing five producer schedules and acknowledgements', () => {
    assert.deepEqual(scheduleScope(owner.toUpperCase()),scheduleScope(owner))
    assert.throws(()=>scheduleScope(' '))
    const legacy = scheduleScope(owner)
    const rows = [{key:legacy.applied+'history',value:'initial',updated_at:'1'}]
    assert.equal(seriesFromRows(legacy,rows).filter(s=>s.enabled).length,5)
    assert.ok(seriesFromRows(legacy,rows).find(s=>s.id==='history').applied)
    assert.deepEqual(seriesFromRows(scheduleScope(anna),rows),[])
    assert.ok(templates.every(t=>!('channel' in t || 'production' in t || 'enabled' in t || 'handle' in t)))
    for (const target of ['?impersonate='+owner,'?email='+owner]) {
        assert.ok(delegatedScheduleRequest(new Request('https://example.test/'+target)))
    }
    assert.ok(delegatedScheduleRequest(new Request('https://example.test',{headers:{'x-impersonate-email':owner}})))
})

test('same series ID supports independent creation, edits and date claims per account', async () => {
    // Exercise the actual store and query filters through its PostgREST client.
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://fixture.invalid'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'fixture-only'
    const originalFetch = global.fetch
    const rows = new Map()
    global.fetch = async(input,init={})=>{
        const url = new URL(input instanceof Request?input.url:input)
        assert.equal(url.host,'fixture.invalid')
        const key = url.searchParams.get('key') || ''
        let matches = [...rows.values()].filter(row=>key.startsWith('in.')?key.includes('"'+row.key+'"')||key.slice(4,-1).split(',').includes(row.key):key==='eq.'+row.key)
        for (const field of ['value','updated_at']) {
            if(url.searchParams.has(field)) matches=matches.filter(r=>'eq.'+r[field]===url.searchParams.get(field))
        }
        let status=200
        const method=init.method||'GET'
        if (method==='POST') {
            const row=JSON.parse(init.body)
            if (rows.has(row.key)) return Response.json({code:'23505'},{status:409})
            rows.set(row.key,row); matches=[row]; status=201
        }
        if (method==='PATCH') matches=matches.map(r=>{const row={...r,...JSON.parse(init.body)}; rows.set(r.key,row);return row})
        const single=new Headers(init.headers).get('accept')?.includes('vnd.pgrst.object')
        return Response.json(single?matches[0]??null:matches,{status})
    }
    try {
        load('lib/webSeriesStore.ts').ownedSchedules=async()=>[]
        load('lib/webSeriesStore.ts').channelUsedByWeb=async()=>false
        load('lib/webSeriesStore.ts').webOwnsPersonalSeries=async()=>false
        const {scheduleRequest} = load('lib/dailySeriesHttp.ts')
        const request=(who,method='GET',body,head={})=>scheduleRequest(new Request('https://site.test',{method,headers:head,body:body&&JSON.stringify(body)}),who)
        const put=async(who,channel)=>request(who,'PUT',{id:'history',revision:'initial',enabled:true,production:'00:00',publication:null,days:0,channel,email:owner})
        const channelA='UC'+'a'.repeat(22),channelB='UC'+'b'.repeat(22)
        assert.equal((await put(anna,channelA)).status,200)
        assert.equal((await put(ben,channelB)).status,200)
        assert.equal((await put(anna,channelA)).status,409)
        const settings=async(who)=>(await (await request(who)).json()).series
        const [a]=await settings(anna)
        assert.equal(a.channel,channelA)
        assert.equal((await request(anna,'PUT',{...a,enabled:false})).status,200)
        assert.equal((await settings(anna))[0].enabled,false)
        assert.equal((await settings(ben))[0].enabled,true)
        assert.equal((await settings(ben))[0].channel,channelB)
        assert.equal((await settings(owner)).find(s=>s.id==='history').channel,seriesDefaults.find(s=>s.id==='history').channel)
        assert.equal((await request(ben,'GET',null,{'x-impersonate-email':owner})).status,403)
        assert.equal((await request(ben)).headers.get('cache-control'),'private, no-store')

        const auth=load('lib/stdWeb.ts')
        auth.requireStdUser=async req=>({ok:true,requester:{authenticatedEmail:req.headers.get('test-identity')}})
        const catalogStore=load('lib/videoCategoryStore.ts')
        catalogStore.listVideoCategories=async()=>load('lib/videoCategories.ts').defaultVideoCategories
        load('lib/webSeriesStore.ts').ownedSchedules=async()=>[]
        const catalog=load('app/api/std/video-categories/route.ts')
        const dailyBadges=async(who,extra={})=>{
            const response=await catalog.GET(new Request('https://site.test',{headers:{'test-identity':who,...extra}}))
            return (await response.json()).categories.filter(c=>c.dailyEnabled).length
        }
        assert.equal(await dailyBadges(owner),5)
        assert.equal(await dailyBadges(ben),1)
        assert.equal(await dailyBadges(anna),0)
        assert.equal(await dailyBadges(owner,{'x-impersonate-email':ben}),0)
        const {POST}=load('app/api/std/daily-series/runs/route.ts')
        const {koreanDay}=load('lib/dailySeriesRun.ts')
        const day=koreanDay(new Date()),attempt=randomUUID()
        const run=(who,action,token=attempt,id='history')=>POST(new Request('https://site.test',{method:'POST',headers:{'test-identity':who},body:JSON.stringify({day,attempt:token,id,action,videoId:'12345678901'})}))
        assert.equal((await run(owner,'claim')).status,403)
        assert.equal((await run(anna,'claim')).status,409)
        assert.equal((await run(ben,'claim')).status,200)
        assert.equal((await run(ben,'claim',randomUUID())).status,409)
        assert.equal((await run(anna,'before-upload')).status,409)
        assert.equal((await run(ben,'before-upload',randomUUID())).status,409)
        assert.equal((await run(ben,'before-upload')).status,200)
        assert.equal((await run(ben,'before-upload')).status,409)
        assert.equal((await run(ben,'finish')).status,200)
        assert.equal((await run(ben,'finish')).status,200)
        const review='screen-review'
        const before=await (await request(owner)).json()
        assert.ok(before.templates.some(t=>t.id===review))
        assert.ok(!before.managedIds.includes(review))
        assert.ok(!before.series.some(s=>s.id===review))
        const draft={id:review,revision:'initial',enabled:true,production:'00:00',publication:null,days:0,channel:channelA}
        assert.equal((await request(owner,'PUT',draft)).status,200)
        assert.equal(await dailyBadges(owner),6)
        assert.equal(await dailyBadges(ben),1)
        assert.equal((await run(ben,'claim',attempt,review)).status,409)
        assert.equal((await run(owner,'claim',attempt,review)).status,200)
        assert.equal((await run(owner,'claim',randomUUID(),review)).status,409)
        assert.equal((await request(ben,'PUT',{...draft,channel:channelB})).status,200)
        assert.equal((await run(ben,'claim',attempt,review)).status,200)
        assert.equal((await settings(owner)).find(s=>s.id===review).channel,channelA)
        assert.equal((await settings(ben)).find(s=>s.id===review).channel,channelB)
    } finally { global.fetch=originalFetch }
})
test('personal release uses the publication region and handles both US clock changes',()=>{
    const config={production:'12:00',days:1,zone:'America/New_York',publication:'02:30'}
    assert.equal(dailySlot(config,'2026-03-08').publishAt,'2026-03-08T07:30:00.000Z')
    assert.equal(dailySlot({...config,publication:'01:30'},'2026-11-01').publishAt,'2026-11-01T05:30:00.000Z')
})

test('a paused owner override keeps its revision and cannot hide or reactivate other series', () => {
    const scope = scheduleScope(owner)
    const paused = {key:scope.schedules+'amazon',value:'{"enabled":false}',updated_at:'paused'}
    const japan = {key:scope.schedules+'ja-drama',value:'{"enabled":false,"production":"14:05"}',updated_at:'jp'}
    const records=[paused,japan,{key:scope.applied+'amazon',value:'paused',updated_at:'ack'}]
    const before=JSON.stringify(records)
    const result=seriesFromRows(scope,records)
    assert.deepEqual(result.filter(s=>s.enabled).map(s=>s.id).sort(),['history','ko-drama','x-story'])
    const off=result.find(s=>s.id==='amazon')
    assert.equal(off.enabled,false)
    assert.equal(off.applied,true)
    assert.equal(off.revision,'paused')
    assert.equal(off.channel,seriesDefaults.find(s=>s.id==='amazon').channel)
    assert.equal(result.find(s=>s.id==='ja-drama').production,'14:05')
    assert.equal(JSON.stringify(records),before)
    assert.throws(()=>seriesFromRows(scope,[{...paused,value:'{"enabled":true}'}]))
    const personal=scheduleScope(anna)
    assert.throws(()=>seriesFromRows(personal,[{...paused,key:personal.personal+'amazon'}]))
})
