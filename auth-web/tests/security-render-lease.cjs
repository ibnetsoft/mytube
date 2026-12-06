const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{NextRequest}=require('next/server'),{centralFixture}=require('./std-air-motion-central-support.cjs')
let kit,row
test.before(async()=>{
 process.env.AIR_MOTION_CENTRAL_ENABLED='1';const root=path.join(process.env.AIR_MOTION_BRIDGE_TEST_OUTPUT,'render-lease-security');fs.mkdirSync(root,{recursive:true});kit=await centralFixture(root)
 assert.equal((await kit.scene('render')).status,200)
 const claim=new NextRequest('http://127.0.0.1/claim',{method:'POST',headers:{Authorization:'Bearer '+kit.raw},body:JSON.stringify({worker_instance_id:'lease-instance',requested_job_types:['render_air_motion'],capabilities:{air_motion:kit.capability}})})
 assert.equal((await kit.claims.POST(claim)).status,200);row=kit.db.state.remote_render_queue[0];row.job_type='render_video'
})
const request=extra=>new NextRequest('http://127.0.0.1/lease',{method:'POST',headers:{Authorization:'Bearer '+kit.raw},body:JSON.stringify({lease_id:row.lease_id,worker_instance_id:'lease-instance',worker_status:'PREPARING',progress:10,...extra})})
test('AE renewal rejects foreign Worker/instance/expired lease before RPC and keeps exact-owned renewal',async()=>{
 const route=kit.evaluate('app/api/worker-central/jobs/[jobId]/renew/route.ts'),params={params:{jobId:row.id}},owner=row.worker_id,expiry=row.lease_expires_at
 try{
  row.worker_id='foreign-worker';let before=kit.rpcCalls.length;assert.equal((await route.POST(request(),params)).status,409);assert.equal(kit.rpcCalls.length,before)
  row.worker_id=owner;assert.equal((await route.POST(request({worker_instance_id:'forged'}),params)).status,409)
  row.lease_expires_at='2000-01-01T00:00:00Z';assert.equal((await route.POST(request(),params)).status,409)
  row.lease_expires_at=expiry;assert.equal((await route.POST(request(),params)).status,200)
 }finally{row.worker_id=owner;row.lease_expires_at=expiry}
})
test('AE progress rejects foreign ownership, terminal state and expired lease without losing the valid path',async()=>{
 const route=kit.evaluate('app/api/worker-central/jobs/[jobId]/progress/route.ts'),params={params:{jobId:row.id}},owner=row.worker_id,expiry=row.lease_expires_at,status=row.status
 try{
  row.worker_id='foreign-worker';let before=kit.rpcCalls.length;assert.equal((await route.POST(request(),params)).status,409);assert.equal(kit.rpcCalls.length,before)
  row.worker_id=owner;row.status='canceled';assert.equal((await route.POST(request(),params)).status,409)
  row.status=status;row.lease_expires_at='2000-01-01T00:00:00Z';assert.equal((await route.POST(request(),params)).status,409)
  row.lease_expires_at=expiry;assert.equal((await route.POST(request(),params)).status,200)
 }finally{row.worker_id=owner;row.lease_expires_at=expiry;row.status=status}
})
