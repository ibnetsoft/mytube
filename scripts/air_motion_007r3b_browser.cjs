// Actual Worker dashboard markup/JS; every request intercepted, no service or queue.
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const {chromium}=require('../auth-web/node_modules/@playwright/test');
(async()=>{
 const root=path.resolve(__dirname,'..'),out=process.argv[2]?path.resolve(process.argv[2]):path.join(root,'output/air-motion-007r3b-20261205');
 assert(out.startsWith(path.join(root,'output')+path.sep),'Dedicated checkout output required');
 const html=fs.readFileSync(path.join(out,'dashboard-under-test.html'),'utf8');
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try {
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],calls=[],blockedResources=[];
  page.on('pageerror',e=>errors.push(e.message));
  let job={job_id:'local-credit-fixture',job_type:'script_generate',status:'FAILED',
   source:'local_api',error_code:'HERMES_CREDIT_EXHAUSTED',error_message:'insufficient credits',payload:{},progress:0};
  await page.route('**/*',async r=>{
   const url=new URL(r.request().url());
   if(url.hostname!=='air-motion-test.invalid') {blockedResources.push(url.href);return r.abort('blockedbyclient');}
   if(url.pathname==='/') return r.fulfill({contentType:'text/html',body:html});
   calls.push({method:r.request().method(),path:url.pathname});
   let data={success:true,jobs:[],processes:[],manager_alive:false,categories:[],topics:[],items:[]};
   if(url.pathname==='/api/jobs/'+job.job_id) data=job;
   if(url.pathname.endsWith('/retry-credit-exhausted')) data={success:true,job:{...job,status:'QUEUED'}};
   return r.fulfill({json:data});
  });
  await page.goto('http://air-motion-test.invalid/');
  await page.evaluate(id=>showJobDetail(id),job.job_id);
  const button=page.getByRole('button',{name:'충전 후 재실행',exact:true});
  await button.waitFor();assert.equal(await button.count(),1);
  await page.screenshot({path:path.join(out,'dashboard-credit-retry.png')});
  await button.click();
  await page.waitForFunction(()=>!document.getElementById('job-modal').classList.contains('active'));
  assert.equal(calls.filter(c=>c.method==='POST'&&c.path.endsWith('/retry-credit-exhausted')).length,1);
  job={...job,source:'central_server',remote_job_id:'remote-fixture'};
  await page.evaluate(id=>showJobDetail(id),job.job_id);
  assert.equal(await button.count(),0);
  job={...job,source:'local_api',remote_job_id:null,status:'CANCELED'};
  await page.evaluate(id=>showJobDetail(id),job.job_id);
  assert.equal(await button.count(),0);
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'browser-ui.json'),JSON.stringify({passed:true,mode:'actual dashboard HTML/JS, all network mocked; not a live authenticated web end-to-end test',
   tests:['local credit button','one POST and modal close','central retry hidden','canceled retry hidden','no pageerror'],errors,calls,blockedResources},null,2));
  console.log('PASS Worker dashboard retry visibility/request flow; live queue untouched');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
