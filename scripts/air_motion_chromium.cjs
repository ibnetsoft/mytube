/* Minimal owned Chromium controller. No Network.enable/Fetch interception:
 * RGBA never travels through the debugging protocol. Only static fixture code
 * executes via Runtime; plan/assets are fetched from the bounded local server. */
const {spawn}=require('node:child_process'),fs=require('node:fs'),fsp=fs.promises,path=require('node:path'),os=require('node:os')
async function launchOwnedChromium(){
 const gpuMode=process.env.AIR_MOTION_CHROMIUM_GPU||'default'
 if(!['default','hardware'].includes(gpuMode))throw Error('Unsupported Chromium GPU mode')
 const runtime=require('./air_motion_runtime.cjs').loadRuntime()
 const executable=runtime?.tools.chromium||path.join(process.env.ProgramFiles||'C:/Program Files','Google/Chrome/Application/chrome.exe')
 if(!fs.existsSync(executable))throw Error('Existing Chrome channel executable unavailable')
 const profile=await fsp.mkdtemp(path.join(os.tmpdir(),'air-motion-chrome-'))
 const child=spawn(executable,['--headless=new',...(gpuMode==='hardware'?['--enable-gpu']:[]),'--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--disable-default-apps','--disable-extensions','--disable-sync','about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']})
 let ws,sequence=0,closed=false,log='',session,timeout,pending=new Map()
 const ready=new Promise((resolve,reject)=>{timeout=setTimeout(()=>reject(Error('Chrome startup timeout')),20000);child.on('error',reject);child.on('exit',code=>{if(!ws)reject(Error('Chrome startup failed '+code))});child.stderr.on('data',b=>{log=(log+b).slice(-16000);const match=/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[^\s]+)/.exec(log);if(match)resolve(match[1])})})
 const send=(method,params={},sessionId,timeoutMs=10*60*1000)=>new Promise((resolve,reject)=>{if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>2*60*60*1000){reject(Error('Invalid bounded Chrome command timeout'));return}const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error('Chrome command timeout: '+method))},timeoutMs);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}))})
 let closing
 function close(){if(closing)return closing;closing=closeOnce();return closing}
 async function closeOnce(){closed=true;clearTimeout(timeout)
  if(ws?.readyState===1){await send('Browser.close').catch(()=>{});ws.close()}
  if(child.exitCode===null)await new Promise(resolve=>{const t=setTimeout(()=>{child.kill();resolve()},5000);child.once('exit',()=>{clearTimeout(t);resolve()})})
  for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Chrome closed'))}pending.clear()
  const resolved=path.resolve(profile),temp=path.resolve(os.tmpdir())+path.sep
  if(!resolved.startsWith(temp)||!path.basename(resolved).startsWith('air-motion-chrome-'))throw Error('Refusing profile cleanup outside owned temp directory')
  await fsp.rm(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:200}).catch(()=>{})
 }
 try{
  const endpoint=await ready;clearTimeout(timeout);ws=new WebSocket(endpoint);await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject})
  ws.onmessage=event=>{const message=JSON.parse(event.data);if(message.id&&pending.has(message.id)){const p=pending.get(message.id);pending.delete(message.id);clearTimeout(p.timer);message.error?p.reject(Error(message.error.message)):p.resolve(message.result)}}
  ws.onclose=()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Chrome connection closed'))}pending.clear()}
  const context=await send('Target.createBrowserContext',{disposeOnDetach:true}),target=await send('Target.createTarget',{url:'about:blank',browserContextId:context.browserContextId}),attached=await send('Target.attachToTarget',{targetId:target.targetId,flatten:true});session=attached.sessionId
  await send('Runtime.enable',{},session)
  return {pid:child.pid,async goto(url){await send('Page.navigate',{url},session)},async waitForCore(){const result=await send('Runtime.evaluate',{expression:"new Promise((resolve,reject)=>{let n=0;const t=setInterval(()=>{if(window.air){clearInterval(t);resolve(true)}else if(++n>300){clearInterval(t);reject(Error('Core load timeout'))}},50)})",awaitPromise:true,returnByValue:true},session);if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails))},async evaluate(fn,arg,{timeoutMs}={}){const result=await send('Runtime.evaluate',{expression:`(${fn.toString()})(${JSON.stringify(arg)})`,awaitPromise:true,returnByValue:true},session,timeoutMs);if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));return result.result.value},async processInfo(){return send('SystemInfo.getProcessInfo',{},undefined,5000)},close}
 }catch(e){await close();throw e}
}
module.exports={launchOwnedChromium}
