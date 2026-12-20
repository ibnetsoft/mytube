/* Owned, disposable HTTP fixtures. Never logs credentials or invokes a model.
 * --enqueue is ONLY for an isolated local server BEFORE the new cron is live.
 * All accepted fixture requests are cancelled before this process finishes.
 */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const rt=require('./std_web_runtime.cjs'),{supabaseAdmin:db}=rt.load('supabaseAdmin')
const base=process.argv[2],enqueue=process.argv.includes('--enqueue')
const managementBase=process.argv.find(x=>x.startsWith('--management-base='))?.slice('--management-base='.length)
if(managementBase&&!/^http:\/\/127\.0\.0\.1:\d+$/.test(managementBase))throw Error('Management fixture server must be local')
if(!base||enqueue&&!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Use a local isolated server for queue fixtures')
const dir=path.join(rt.root,'.runtime/commerce-qa');fs.mkdirSync(dir,{recursive:true})
const audit={base,management_base:managementBase||base,checks:[],connections:[],products:[],requests:[],plans:[],models_called:false}
const session={},connections=[]
function check(ok,message){assert(ok,message);audit.checks.push(message)}
async function api(p,token,body,status=200){const target=managementBase&&p==='connections'&&token===session.token?managementBase:base;const r=await fetch(target+'/api/commerce/v1/'+p,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});let data;try{data=await r.json()}catch{throw Error('Non-JSON HTTP '+r.status)}check(r.status===status,p+' HTTP '+status+' (actual '+r.status+')');return data}
async function saveAudit(){fs.writeFileSync(path.join(dir,enqueue?'http-local.json':'http-production.json'),JSON.stringify(audit,null,2))}
;(async()=>{
 try{
  // Only the explicitly named earlier QA project is consulted; no catalog scan.
  const ownerResult=await db.from('std_projects').select('employee_email').eq('topic_queue_id',3456).limit(1).maybeSingle()
  if(ownerResult.error||!ownerResult.data?.employee_email)throw Error('Known QA project owner unavailable')
  const owner=ownerResult.data.employee_email.toLowerCase()
  session.token=rt.load('desktopSession').signDesktopSessionToken(owner)
  await api('products',null,undefined,401)
  const storeId='QA-COMMERCE-'+crypto.randomUUID()
  const first=await api('connections',session.token,{external_store_id:storeId,label:'QA commerce integration - disposable'})
  connections.push(first.connection.id);audit.connections.push(first.connection.id);let token=first.token
  check(typeof token==='string'&&first.show_once,'One-time scoped connection credential issued')
  await api('connections',token,undefined,403)
  const fixture=JSON.parse(fs.readFileSync(path.join(rt.root,'tests/fixtures/commerce-product.json'),'utf8'))
  fixture.external_id=storeId+'-product'
  const product=await api('products',token,{product:fixture,expected_revision:0});audit.products.push(product.id)
  check(product.revision===1,'Initial immutable product revision persisted')
  const duplicate=await api('products',token,{product:fixture,expected_revision:0})
  check(duplicate.id===product.id&&duplicate.unchanged,'Lost-response catalog save reuses revision')
  await api('products',token,{product:{...fixture,name:'stale fixture edit'},expected_revision:0},409)
  const detail=await api('products/'+product.id,token)
  check(detail.product.variants.length===2&&detail.product.assets.length===2,'Variants and source-photo associations read back')
  const second=await api('connections',session.token,{external_store_id:storeId+'-other',label:'QA commerce integration - disposable'})
  connections.push(second.connection.id);audit.connections.push(second.connection.id)
  await api('products/'+product.id,second.token,undefined,404)
  const options={target_seconds:30,paid_voice_review:false,music:'none'}
  const preview=await api('products/'+product.id+'/video-plan',token,{variant_id:'black-m',settings:options})
  check(preview.summary.sku==='QA-BLK-M'&&preview.summary.source_photos.length===1,'Preview binds selected SKU and exact source photo')
  check(preview.settings.product_url===''&&preview.settings.paid_voice_review===false,'Catalog path needs no fake URL or paid voice review')
  const id=crypto.randomUUID(),request={id,product_id:product.id,expected_revision:1,variant_id:'black-m',settings:options,expected_settings_hash:preview.settings_hash,confirmed:true}
  await api('video-requests',token,{...request,confirmed:false},400)
  await api('video-requests',token,{...request,expected_settings_hash:'0'.repeat(64)},409)
  if(enqueue){
   const queued=await api('video-requests',token,request);audit.requests.push(queued.id);audit.plans.push(id)
   check(queued.state==='queued'&&queued.run_id===null&&queued.result===null,'Durable queue accepted without starting a worker')
   const retry=await api('video-requests',token,request);check(retry.id===queued.id,'Duplicate start returns the same durable request')
   const aliasId=crypto.randomUUID(),alias={...request,id:aliasId}
   const reused=await api('video-requests',token,alias);audit.plans.push(aliasId)
   check(reused.id===queued.id,'A second caller request ID reuses identical creative work')
   const changed=structuredClone(fixture);changed.variants[0].stock=3
   const updated=await api('products',token,{product:changed,expected_revision:1});check(updated.revision===2,'Stock edit stores a new catalog revision')
   const lostResponseRetry=await api('video-requests',token,alias)
   check(lostResponseRetry.id===queued.id,'Alias receipt survives a later product revision and lost response')
   const cancelled=await api('video-requests/'+queued.id,token,{action:'cancel',expected_revision:queued.revision,expected_run_revision:null})
   check(cancelled.state==='cancelled'&&cancelled.run_id===null,'Pre-admission cancellation prevents production')
   const runs=await db.from('std_ai_chat_production_runs').select('id').in('plan_id',[id,aliasId])
   check(!runs.error&&runs.data.length===0,'No script, image, voice or render run was created')
  }
  const rotated=await api('connections',session.token,{action:'rotate',id:first.connection.id})
  await api('products/'+product.id,token,undefined,401);token=rotated.token
  await api('products/'+product.id,token)
  check(rotated.connection.id===first.connection.id,'Credential rotation preserves catalog identity')
  await api('connections',session.token,{action:'revoke',id:first.connection.id})
  await api('products/'+product.id,token,undefined,401)
  audit.passed=true
 }catch(error){audit.passed=false;audit.failure=error.message;process.exitCode=1}
 finally{
  for(const id of connections){try{await api('connections',session.token,{action:'revoke',id})}catch{audit.cleanup_requires_attention=true;process.exitCode=1}}
  await saveAudit();console.log(JSON.stringify({passed:audit.passed,checks:audit.checks.length,models_called:false,fixture_connections_revoked:!audit.cleanup_requires_attention,failure:audit.failure||null}))
 }
})()
