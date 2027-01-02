const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process'),{promisify}=require('node:util'),rt=require('../../scripts/std_web_runtime.cjs'),sharp=require('sharp')
const f=rt.load('dailyFortune'),m=rt.load('dailyFortuneMedia'),execute=promisify(cp.execFile)
test('actual PNG has all twelve uncut text cells and tiny icons; following day differs',async()=>{const a=await m.renderFortuneImage(f.fortuneContent('2026-12-23','qa-owner')),b=await m.renderFortuneImage(f.fortuneContent('2026-12-24','qa-owner'));assert.notEqual(a.sha256,b.sha256);const meta=await sharp(a.png).metadata();assert.equal(meta.width,1080);assert.equal(meta.height,1920);assert.deepEqual(a.layout.map(r=>r.sign),f.FORTUNE_SIGNS);for(const [i,r]of a.layout.entries()){assert.equal(r.icon.width,48);assert.equal(r.cell.x,i%2?540:36);assert.equal(r.cell.y,160+Math.floor(i/2)*278);assert.equal(r.lines.join('').replaceAll(' ',''),r.text.replaceAll(' ',''));for(const box of r.bounds){assert(box.x1>=r.cell.x+15);assert(box.x2<=r.cell.x+r.cell.width-15);assert(box.y2<=r.cell.y+r.cell.height-4)}}})
test('real H264/AAC MP4 fully decodes and calm music differs from silent mode', {skip:!process.env.FFMPEG_PATH},async()=>{const image=(await m.renderFortuneImage(f.fortuneContent('2026-12-23','qa-owner'))).png,binary=process.env.FFMPEG_PATH,home=fs.mkdtempSync(path.join(os.tmpdir(),'air-fortune-media-qa-'));try{for(const music of ['gentle','none']){const settings={...f.fortuneDefaults(),duration:15,music},video=await m.renderFortuneVideo(image,settings),info=rt.load('stdShoppingMedia').shoppingMp4Info(video),file=path.join(home,music+'.mp4');fs.writeFileSync(file,video);assert.equal(info.width,1080);assert.equal(info.height,1920);assert.equal(info.duration_seconds,15);assert.equal(info.tracks,2);await execute(binary,['-v','error','-i',file,'-f','null','-'],{windowsHide:true,timeout:60000});const {stdout}=await execute(binary,['-v','error','-i',file,'-map','0:a:0','-f','s16le','-ac','1','-ar','8000','-'],{encoding:'buffer',windowsHide:true,maxBuffer:1e6});let power=0,peak=0;for(let i=0;i<stdout.length;i+=2){const sample=stdout.readInt16LE(i)/32768;power+=sample*sample;peak=Math.max(peak,Math.abs(sample))}const rms=Math.sqrt(power/(stdout.length/2));if(music==='none')assert.equal(peak,0);else{assert(rms>.005&&rms<.1);assert(peak<.3)}}}finally{for(const name of ['gentle.mp4','none.mp4']){const file=path.join(home,name);if(fs.existsSync(file))fs.unlinkSync(file)}fs.rmdirSync(home)}})

const {weeklyDesign}=rt.load('dailyFortuneWeekly')
test('Monday rotates the theme, each day gives all twelve signs one repeatable turn',()=>{
 const days=Array.from({length:43},(_,i)=>new Date(Date.UTC(2026,11,28+i)).toISOString().slice(0,10))
 const designs=days.map(weeklyDesign)
 assert.equal(new Set(designs.map(d=>d.theme.name)).size,6)
 assert.equal(designs[0].theme.name,designs[42].theme.name)
 for(const [i,d] of designs.entries()){
  assert.deepEqual(d,weeklyDesign(days[i]))
  assert.deepEqual(d.order.slice().sort((a,b)=>a-b),Array.from({length:12},(_,i)=>i))
  if(i){
   assert.equal(d.theme.name!==designs[i-1].theme.name,i%7===0)
   assert.notDeepEqual(d.order,designs[i-1].order)
  }
 }
})
test('weekly opening animates twelve isolated tiles without moving, losing or clipping text',async()=>{
 const content=f.fortuneContent('2027-01-03','qa-owner')
 const {layout,motion}=await m.renderFortuneImage(content,'sign',true)
 assert.deepEqual(layout.map(r=>r.sign),f.FORTUNE_SIGNS)
 const bytes=64*52*4
 assert.equal(motion.pixels.length,bytes*144)
 for(const [i,c] of layout.entries()){
  assert.equal(c.lines.join(' '),content.cards[i].text)
  assert(c.bounds.every(b=>b.y1>=c.icon.y+50&&b.y2<=c.cell.y+274))
  const frame=k=>motion.pixels.subarray((12*c.motion_slot+k)*bytes,(12*c.motion_slot+k+1)*bytes)
  assert(frame(0).equals(frame(11)))
  assert(!frame(0).equals(frame(5)))
 }
})
