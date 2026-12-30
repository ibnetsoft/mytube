const test=require('node:test'),assert=require('node:assert/strict')
const load=require('./load-ts-module.cjs')
process.env.NEXT_PUBLIC_SUPABASE_URL='https://test.invalid'
process.env.SUPABASE_SERVICE_ROLE_KEY='fixture'
const pc=load('lib/productionCenter.ts'),{names}=load('lib/productionLabels.ts')
const auth=load('app/api/admin/_auth.ts')
const {supabaseAdmin}=load('lib/supabaseAdmin.ts')
const route=load('app/api/admin/production-center/route.ts')
const url='https://test.invalid/api/admin/production-center'
const put=body=>route.PUT(new Request(url,{method:'PUT',body:JSON.stringify(body)}))

test('a policy only authorizes the signed on/off state',()=>{
    const p=pc.drivePolicy(true,123,'fixture')
    assert.deepEqual(pc.readPolicy(JSON.stringify(p),'fixture'),{enabled:true,revision:123})
    assert.equal(pc.readPolicy(JSON.stringify({...p,enabled:false}),'fixture'),null)
    assert.equal(pc.readPolicy(JSON.stringify(p),'different'),null)
    assert.equal(pc.readPolicy('not JSON','fixture'),null)
})
test('only aggregate data travels to the UI and a bad drive report preserves the queue',()=>{
    const items=Object.keys(names).map(id=>({id,day:'2026-12-30',start:'21:00',status:'waiting'}))
    const drive={state:'idle',revision:123,volumes:[{letter:'G',free:10,total:20,path:'sensitive'}],history:[]}
    const parse=()=>pc.parseSnapshot(JSON.stringify({at:123,free:2,minimum:15,items,drive}))
    assert.equal(parse().drive.volumes.length,1)
    assert(!JSON.stringify(parse()).includes('sensitive'))
    drive.history.push({removed:-5})
    assert.equal(parse().drive,undefined)
    assert.equal(parse().items.length,7)
})
test('denies anonymous requests, rejects stale writes and accepts no directory or executable settings',async()=>{
    assert.equal((await put({id:'drive',enabled:true,revision:0})).status,403)
    auth.requireSuperAdmin=async()=>({user:{email:auth.SUPER_ADMIN_EMAIL}})
    let row,updates=0
    supabaseAdmin.from=()=>({
        select(){return this},in(){return this},abortSignal(){return {data:row?[row]:[]}},
        eq(){return this},maybeSingle(){return {data:row}},
        insert(r){row=r;return this},update(r){updates++;row=r;return this}
    })
    const request={id:'drive',enabled:true,revision:0}
    assert.equal((await put({...request,enabled:'true'})).status,400)
    assert.equal((await put({...request,path:'ignored'})).status,200)
    assert.equal(row.key,pc.driveKey)
    assert.deepEqual(Object.keys(JSON.parse(row.value)).sort(),['enabled','revision','signature'])
    assert.equal((await put(request)).status,409)
    const read=await route.GET(new Request(url))
    const {drivePolicy}=await read.json()
    assert.equal(drivePolicy.enabled,true)
    assert.equal((await put({id:'drive',revision:drivePolicy.revision,enabled:false})).status,200)
    assert.equal(updates,1)
    assert.equal(JSON.parse(row.value).enabled,false)
    const driveRow=row
    row=undefined
    assert.equal((await put({...request,id:'uploads',path:'never-trusted'})).status,200)
    assert.equal(row.key,pc.uploadKey)
    assert.equal(pc.readPolicy(row.value,'fixture'),null)
    assert.equal(pc.readPolicy(driveRow.value,'fixture',pc.uploadKey),null)
    assert(!row.value.includes('never-trusted'))
    const {uploadPolicy}=await (await route.GET(new Request(url))).json()
    assert.equal(uploadPolicy.enabled,true)
    assert.equal((await put({...request,id:'uploads'})).status,409)
    assert.equal((await put({id:'uploads',enabled:false,revision:uploadPolicy.revision})).status,200)
    assert.equal(JSON.parse(row.value).enabled,false)
})
