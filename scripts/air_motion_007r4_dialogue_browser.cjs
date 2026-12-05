/* Same Canvas code in a separate browser; all requests are owned fixtures. */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..'),web=path.join(root,'auth-web'),req=require('node:module').createRequire(path.join(web,'package.json'))
async function main(){
 const out=path.resolve(process.argv[2]);assert(out.startsWith(path.join(root,'output')+path.sep))
 const read=n=>JSON.parse(fs.readFileSync(path.join(out,n),'utf8')),plan=read('plan.json'),files=read('asset-map.json')
 const scratch=path.join(out,'worker-home/temp/air-motion'),dir=fs.readdirSync(scratch).map(n=>path.join(scratch,n)).find(d=>fs.existsSync(path.join(d,'render-result.json')))
 const native=JSON.parse(fs.readFileSync(path.join(dir,'render-result.json'),'utf8')).stats.frameHashes
 const bundle=await req('esbuild').build({stdin:{resolveDir:web,contents:"import {createMotionCanvasRenderer} from './lib/airMotionCanvas';import {sha256} from './lib/airMotionPlan';window.qa={createMotionCanvasRenderer,sha256};"},bundle:true,write:false,platform:'browser',format:'iife'})
 const browser=await req('@playwright/test').chromium.launch({headless:true,channel:'chrome'}),blocked=[]
 try{
  const page=await browser.newPage();await page.route('**/*',route=>{
   const url=new URL(route.request().url());if(url.origin!=='http://localhost:43208'){blocked.push(url.origin);return route.abort()}
   if(url.pathname.startsWith('/asset/')){const id=decodeURIComponent(url.pathname.slice(7));assert(files[id]);return route.fulfill({body:fs.readFileSync(files[id]),contentType:'application/octet-stream'})}
   return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Local saved-dialogue Canvas comparison</title>'})
  });await page.goto('http://localhost:43208');await page.addScriptTag({content:bundle.outputFiles[0].text})
  const hashes=await page.evaluate(async({plan,frames})=>{
   const r=await window.qa.createMotionCanvasRenderer(plan,a=>fetch('/asset/'+encodeURIComponent(a.id)).then(r=>r.arrayBuffer()).then(b=>new Uint8Array(b))),result={}
   for(const frame of frames){await r.drawFrame(Number(frame));const rgba=r.canvas.getContext('2d').getImageData(0,0,r.canvas.width,r.canvas.height).data;result[frame]=await window.qa.sha256(new Uint8Array(rgba.buffer))}
   r.dispose();return result
  },{plan,frames:Object.keys(native)})
  assert.deepEqual(hashes,native);assert.deepEqual(blocked,[])
  fs.writeFileSync(path.join(out,'browser-comparison.json'),JSON.stringify({passed:true,sampled_frames:Object.keys(native).map(Number),rgba_sha256:hashes,blocked_external_requests:blocked,scope:'separate browser Canvas versus actual Worker pre-encode samples; not authenticated STD UI'},null,2))
  console.log('PASS same sampled browser/headless RGBA for saved dialogue')
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
