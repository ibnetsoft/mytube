// Public product acquisition only. No browser cookies, market writes, media
// generation or access to existing project/audio payloads.
const fs=require('node:fs'),path=require('node:path');let runtime=require('./std_web_runtime.cjs');const publicReader=require('./commerce_public_fetch.cjs');
const sources=['commerceProductAcquisition','commerceUrlProduct','commerceSourceVariants','commerceCatalog','shoppingProductSource','shoppingProductAdapters','domesticMarketStore','stdCommerceIntegration','gcsStorage','aliexpressApi','aliexpressCatalog','aliexpressConnection','ali1688Api','ali1688Catalog','ali1688Connection','shoppingSourceVideo','shopifyProductSource'];
const fingerprint=()=>sources.map(name=>{const file=path.join(runtime.web,'lib',name+'.ts'),s=fs.statSync(file);return name+':'+s.mtimeMs+':'+s.size}).join('|');let loadedFingerprint=fingerprint();
function refreshReader(){const next=fingerprint();if(next!==loadedFingerprint){delete require.cache[require.resolve('./std_web_runtime.cjs')];runtime=require('./std_web_runtime.cjs');loadedFingerprint=next;console.log(JSON.stringify({at:new Date().toISOString(),reader:runtime.load('aliexpressApi').ALIEXPRESS_READER,state:'reader_reloaded'}))}}
const lock=path.join(runtime.root,'.runtime','commerce-product-source-worker.lock');
fs.mkdirSync(path.dirname(lock),{recursive:true});
let handle;
try{handle=fs.openSync(lock,'wx');fs.writeFileSync(handle,String(process.pid))}catch(e){
 if(e.code!=='EEXIST')throw e;
 const pid=Number(fs.readFileSync(lock,'utf8'));let alive=false;try{process.kill(pid,0);alive=true}catch{}
 if(alive){console.log('commerce_source_worker_already_running');process.exit(0)}
 fs.unlinkSync(lock);handle=fs.openSync(lock,'wx');fs.writeFileSync(handle,String(process.pid));
}
const clean=()=>{try{fs.closeSync(handle);if(fs.readFileSync(lock,'utf8')===String(process.pid))fs.unlinkSync(lock)}catch{}};
process.on('exit',clean);process.on('SIGINT',()=>process.exit(0));process.on('SIGTERM',()=>process.exit(0));
(async()=>{do{try{refreshReader();const r=await runtime.load('commerceProductAcquisition').drainCommerceSources(undefined,(url,connection,scope)=>runtime.load('commerceUrlProduct').importCommerceUrl(url,connection,{...scope,publicReader}));if(r.processed.length)console.log(JSON.stringify({at:new Date().toISOString(),...r}))}catch{console.log(JSON.stringify({at:new Date().toISOString(),error:'commerce_source_worker_retry'}))}if(process.argv.includes('--once'))break;await new Promise(r=>setTimeout(r,5000))}while(true)})().catch(()=>{console.error('commerce_source_worker_failed');process.exitCode=1});
