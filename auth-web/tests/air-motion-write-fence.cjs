const test=require('node:test'),assert=require('node:assert/strict'),{Writable}=require('node:stream')
const {writeFrame}=require('../../scripts/air_motion_headless.cjs')
test('frame reuse waits for write callback even when capacity is available',async()=>{
 let complete,finished=false
 const stream=new Writable({highWaterMark:1024,write(data,encoding,callback){complete=callback}})
 const pending=writeFrame(stream,Buffer.from('rgba')).then(()=>finished=true)
 await new Promise(resolve=>setImmediate(resolve));assert.equal(finished,false)
 complete();await pending;assert.equal(finished,true);stream.destroy()
})
test('failed writes reject the frame fence without accepting another frame',async()=>{
 const stream=new Writable({highWaterMark:1,write(data,encoding,callback){setImmediate(()=>callback(Error('owned pipe failed')))}})
 stream.on('error',()=>{})
 await assert.rejects(writeFrame(stream,Buffer.alloc(8)),/owned pipe failed/)
 assert.equal(stream.writableLength,0)
})
