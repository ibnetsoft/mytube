// Dedicated pull worker. No inbound port, browser automation, media or voice work.
const fs=require('node:fs'),path=require('node:path'),rt=require('./std_web_runtime.cjs');
const option=process.argv.indexOf('--config'),configFile=option>=0?path.resolve(process.argv[option+1]):null;
if(!configFile)throw Error('Specify private --config file');
const config=JSON.parse(fs.readFileSync(configFile,'utf8'));
for(const [k,v] of Object.entries(config))if(k.startsWith('NAVER_EGRESS_'))process.env[k]=v;
const api=rt.load('naverEgress'),protocol=rt.load('naverEgressProtocol'),c=api.naverEgressConfig(config.NAVER_EGRESS_OWNER_HASH);
if(!c)throw Error('Dedicated egress configuration missing');
const stateFile=path.join(path.dirname(configFile),'worker-state.json'),lockFile=stateFile+'.lock';
if(fs.existsSync(lockFile)){let alive=false;try{process.kill(Number(fs.readFileSync(lockFile,'utf8')),0);alive=true}catch{}if(alive)throw Error('Dedicated egress worker already running')}
fs.writeFileSync(lockFile,String(process.pid),{mode:0o600});
const state=x=>fs.writeFileSync(stateFile,JSON.stringify({...x,pid:process.pid,worker:c.worker,at:new Date().toISOString()},null,2));
const wait=ms=>new Promise(r=>setTimeout(r,ms));let stopped=false;
process.on('SIGTERM',()=>{stopped=true});process.on('SIGINT',()=>{stopped=true});
async function publicIp(){
 const results=await Promise.all(['https://api.ipify.org','https://checkip.amazonaws.com'].map(async url=>{const r=await fetch(url,{signal:AbortSignal.timeout(8000),redirect:'error',cache:'no-store'});if(!r.ok)throw Error('IP observation unavailable');return(await r.text()).trim()}));
 if(results[0]!==results[1]||!protocol.publicIpv4(results[0]))throw Error('IP observations disagree');return results[0]
}
(async()=>{const store=await api.egressStore();let ip='',checked=0,published=0;
 try{while(!stopped){
  try{if(Date.now()-checked>15000){ip=await publicIp();checked=Date.now()}
   const publish=Date.now()-published>10000,result=await api.processNaverEgress(store,c,ip,fetch,publish);if(publish)published=Date.now();state(result);
   if(process.argv.includes('--once'))break;await wait(result.processed?500:2500)
  }catch{ip='';checked=0;state({status:'connection_review',error:'IP observation or private queue unavailable'});if(process.argv.includes('--once'))throw Error('Egress connection unavailable');await wait(5000)}
 }}finally{state({status:'stopped'});if(fs.existsSync(lockFile)&&fs.readFileSync(lockFile,'utf8')===String(process.pid))fs.unlinkSync(lockFile)}
})().catch(()=>{console.error('Dedicated Naver egress worker stopped; inspect private readiness state.');process.exitCode=1});
