// The existing local source worker's bounded public reader, never a browser API.
const {execFile}=require('node:child_process'),path=require('node:path'),crypto=require('node:crypto');
module.exports=(url,kind='page')=>new Promise((resolve,reject)=>{
 const child=execFile(process.env.AIR_PUBLIC_PRODUCT_PYTHON||'python',[path.join(__dirname,'commerce_public_fetch.py')],{cwd:path.resolve(__dirname,'..'),windowsHide:true,maxBuffer:96*1024*1024,timeout:45000},(error,stdout)=>{
  try{if(error)throw error;const r=JSON.parse(stdout),raw=Buffer.from(r.data,'base64'),max=kind==='video'?64*1024*1024:4*1024*1024;if(!r.source||raw.length>max||crypto.createHash('sha256').update(raw).digest('hex')!==r.source.sha256)throw Error();resolve({raw,source:r.source})}catch{reject(Error('Local public product read failed'))}
 });child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify({url,kind}));
});
