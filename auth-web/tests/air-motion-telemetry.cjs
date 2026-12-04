const test=require('node:test'),assert=require('node:assert/strict')
const {appendResourceSample}=require('../../scripts/air_motion_headless.cjs')
test('short jobs keep every original resource observation',()=>{
 const s={resources:[]};for(let i=0;i<150;i++)appendResourceSample(s,{atMs:i*2000})
 assert.equal(s.resourceSamplesTotal,150);assert.deepEqual(s.resources.map(v=>v.atMs),Array.from({length:150},(_,i)=>i*2000))
})
test('15-minute and longer resource histories stay bounded and cover early, middle and end',()=>{
 const s={resources:[]};for(let i=0;i<=450;i++){appendResourceSample(s,{atMs:i*2000});assert(s.resources.length<=256)}
 assert.equal(s.resourceSamplesTotal,451);assert.equal(s.resources[0].atMs,0);assert.equal(s.resources.at(-1).atMs,900000)
 for(const [a,b]of[[0,225000],[225000,450000],[450000,675000],[675000,900001]])assert(s.resources.filter(v=>v.atMs>=a&&v.atMs<b).length>20)
 for(let i=451;i<20000;i++){appendResourceSample(s,{atMs:i*2000});assert(s.resources.length<=256)}
 assert.equal(s.resources[0].atMs,0);assert.equal(s.resources.at(-1).atMs,39998000)
 assert(s.resources.every((v,i)=>!i||v.atMs>s.resources[i-1].atMs))
})
test('long frame evaluation budget exceeds ten minutes but stays finite',()=>{
 const {frameEvaluationTimeoutMs:budget}=require('../../scripts/air_motion_headless.cjs')
 assert.equal(budget(240),600000)
 assert.equal(budget(7200),1320000)
 assert.equal(budget(21600),3720000)
 assert.equal(budget(Number.MAX_SAFE_INTEGER),7200000)
 for(const invalid of [0,-1,NaN,Infinity,1.5,'21600'])assert.throws(()=>budget(invalid))
})
