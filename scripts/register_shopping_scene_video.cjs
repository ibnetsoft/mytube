// Local server worker bridge: execute the exact web registration handler with
// its existing service credentials. No browser session, new token or public ACL.
const fs=require('node:fs'),rt=require('./std_web_runtime.cjs');
(async()=>{
  const raw=fs.readFileSync(0,'utf8');if(Buffer.byteLength(raw)>128*1024)throw Error('Registration input too large');
  const body=JSON.parse(raw),db=rt.load('supabaseAdmin').supabaseAdmin;
  if(!/^[a-f0-9-]{36}$/.test(body.job_id||''))throw Error('Invalid shopping job');
  const found=await db.from('std_project_assets').select('metadata').eq('id',body.job_id).in('mime_type',['application/vnd.air.shopping-scene-video-generation-flow+json','application/vnd.air.shopping-source-video-edit+json']).maybeSingle();
  if(found.error||!['shopping_apparel/v1','shopping_product/v1'].includes(found.data?.metadata?.input?.execution_scope))throw Error('Expected isolated shopping job');
  const handler=rt.loadFile(rt.web+'/app/api/worker/scene-video/route.ts');
  const response=await handler.POST(new Request('https://studio.airing.work/api/worker/scene-video',{method:'POST',headers:{authorization:'Bearer '+process.env.SUPABASE_SERVICE_ROLE_KEY,'content-type':'application/json'},body:JSON.stringify(body)}));
  const result=await response.json();console.log(JSON.stringify({...result,status:response.status}));if(!response.ok)process.exitCode=1;
})().catch(()=>{console.log(JSON.stringify({error:'Shopping web registration bridge failed'}));process.exitCode=1});
