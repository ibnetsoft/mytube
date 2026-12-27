const assert=require('node:assert/strict'),test=require('node:test'),load=require('./load-ts-module.cjs')
process.env.NEXT_PUBLIC_SUPABASE_URL='https://test.invalid'
process.env.SUPABASE_SERVICE_ROLE_KEY='fixture'
const store=load('lib/webSeriesStore.ts'),media=load('lib/webSeriesMedia.ts'),oauth=load('lib/socialPublishingOAuth.ts')
const {SocialTransport}=load('lib/socialPublishingTransport.ts')
const {SocialStore}=load('lib/socialPublishingStore.ts')
const originalStep=SocialTransport.prototype.step
const {dispatch,runJob}=load('lib/webSeriesWorker.ts')
const sample={owner:'member@example.test',id:'story',category:'창작',series:'story',format:'shorts',production:'00:00',enabled:true,channel:'UC'+'A'.repeat(22),days:1,zone:'Asia/Seoul',publication:'23:00',revision:'v1',binding:1,appRevision:1}
test('new Japanese review jobs default to JUN and original dialogue without rewriting saved settings or explicit opt-outs',async t=>{
 const {enqueueSeriesDay}=load('lib/webSeriesQueue.ts')
 const original=store.insert
 t.after(()=>{store.insert=original})
 let queued
 store.insert=async (key,value)=>{queued=store.decode({key,value});return true}
 for(const [series,language,dialogue,expected] of [
    ['screen-review','ja',undefined,true],['screen-review','ja',false,false],
    ['screen-review','ko',true,true],['history','ja',undefined,undefined]
 ]){
    const s={...sample,format:'longform',series,language,dialogue}
    await enqueueSeriesDay(s,new Date())
    assert.equal(queued.schedule.dialogue,expected)
    assert.equal(queued.schedule.reviewProfile,series==='screen-review'&&language==='ja'?'ja-jun-v1':undefined)
    assert.equal(s.dialogue,dialogue)
    assert.equal(s.reviewProfile,undefined)
 }
})

test('web scheduler fences a day, resumes stages, binds OAuth and confirms the scheduled video',async()=>{
 const rows=new Map();let clock=0,starts=0,uploads=0,blocked=false
 const write=(key,value)=>{const row={key,value,updated_at:String(++clock)};rows.set(key,row);return row}
 store.getRow=async k=>rows.get(k)||null
 store.insert=async(k,v)=>rows.has(k)?null:write(k,v)
 store.replace=async(old,v)=>rows.get(old.key)?.updated_at===old.updated_at?write(old.key,v):null
 store.reserved=async()=>blocked
 media.outline=async()=>{starts++;return {shots:['a','b'],title:'story',description:'one episode',sources:[]}}
 media.makePart=async()=>({path:'part',seconds:5})
 media.assemble=async()=>({size:10,path:'video',bucket:'test',generation:'1'})
 oauth.SocialOAuth.prototype.access=async owner=>{assert.equal(owner,sample.owner);return {id:sample.channel,revision:1,app_revision:1}}
 oauth.SocialOAuth.prototype.app=async()=>({})
 SocialStore.prototype.pack=(k,r)=>JSON.stringify(r)
 SocialStore.prototype.unpack=r=>JSON.parse(r.value)
 SocialTransport.prototype.step=async(post,a,app,url,save)=>{
   assert.equal(a.id,sample.channel);assert.ok(Date.parse(post.publishAt)>Date.now());assert.equal(post.settings.privacy,'private')
   uploads++;await save({post_id:'VERIFIED123',verified_channel_id:a.id},'completed')
 }
 const now=new Date(),day=load('lib/dailySeriesRun.ts').koreanDay(now),skey=store.scheduleKey(sample),jk=store.jobKey(sample,day)
 const cfg=write(skey,store.encode(now.toISOString(),sample))
 await Promise.all([dispatch(cfg,now),dispatch(cfg,now)])
 assert.ok(store.dueAt(rows.get(skey))>now.toISOString())
 assert.equal([...rows.keys()].filter(k=>k.startsWith(store.jobPrefix)).length,1)
 async function wake(){const row=rows.get(jk),due=write(jk,store.encode('2000-01-01T00:00:00.000Z',store.decode(row)));await Promise.all([runJob(due),runJob(due)])}
 for(let i=0;i<5;i++)await wake()
 assert.equal(starts,1);assert.equal(uploads,1)
 assert.equal(store.decode(rows.get(jk)).phase,'완료')
 assert.equal(store.decode(rows.get(jk)).video,'VERIFIED123')
 const occupied=await store.oldClaimKey(sample,day)
 assert.ok(rows.has(occupied))
 for(const mode of ['chat','reserved','paused']){
   rows.delete(jk)
   const cfg=write(skey,store.encode(now.toISOString(),sample))
   await dispatch(cfg,now)
   if(mode==='chat')write(occupied,JSON.stringify({phase:'claimed',attempt:'other'}))
   if(mode==='reserved')blocked=true
   if(mode==='paused'){blocked=false;write(skey,store.encode(store.idle,{...sample,enabled:false}))}
   await wake()
   assert.equal(store.decode(rows.get(jk)).phase,'중지')
   assert.equal(starts,1)
 }
})
test('next start uses the next future Korean wall time, including midnight',()=>{
 assert.equal(store.nextStart('00:00',new Date('2026-12-27T14:59:59Z')),'2026-12-27T15:00:00.000Z')
 assert.equal(store.nextStart('00:00',new Date('2026-12-27T15:00:00Z')),'2026-12-28T15:00:00.000Z')
})

test('resumable YouTube transfer writes private publishAt, then checks the remote channel, time and video ID',async()=>{
 const at='2099-12-27T08:00:00Z',bytes=Buffer.from('video fixture'),id='AIRtest1234',session='https://www.googleapis.com/upload/youtube/v3/videos?upload_id=test'
 let uploadCount=0,remote={},phase=''
 const transport=new SocialTransport(async(url,init)=>{
   if(String(url).includes('uploadType=resumable')){
     const data=JSON.parse(init.body)
     assert.equal(data.status.privacyStatus,'private')
     assert.equal(data.status.publishAt,at)
     return new Response(null,{status:200,headers:{location:session}})
   }
   if(String(url)===session){
     if(init.headers['Content-Length']==='0')return new Response(null,{status:308})
     uploadCount++;assert.ok(Buffer.from(init.body).equals(bytes))
     return Response.json({id})
   }
   assert.ok(String(url).includes('id='+id))
   return Response.json({items:[{id,snippet:{channelId:sample.channel},status:{privacyStatus:'private',publishAt:at,uploadStatus:'processed'}}]})
 })
 for(let i=0;i<3;i++)await originalStep.call(transport,{channel:'youtube',source:{size:bytes.length},content:{title:'QA',body:'QA'},settings:{privacy:'private'},remote,publishAt:at},{id:sample.channel,access_token:'fixture'},{},'',async(r,state)=>{remote=r;phase=state},async()=>bytes)
 assert.equal(phase,'completed');assert.equal(uploadCount,1);assert.equal(remote.post_id,id);assert.equal(remote.verified_channel_id,sample.channel)
})
