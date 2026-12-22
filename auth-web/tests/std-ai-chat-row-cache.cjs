const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const {createChatRowCache}=load('lib/stdAiChatRowCache.ts')
test('unchanged DB revisions avoid JSON reads; owner changes and same-timestamp edits reload',async()=>{
 const c=createChatRowCache(),calls=[],rows={a:{id:'a',poll_revision:'one',progress:{text:'large'.repeat(10000)},updated_at:'same'}}
 const get=(owner,head)=>c.read(owner,[{id:'a',poll_revision:head}],async ids=>{calls.push({owner,ids});return [structuredClone(rows.a)]})
 assert.equal((await get('one','one'))[0].progress.text,rows.a.progress.text)
 await get('one','one');assert.equal(calls.length,1)
 rows.a={...rows.a,poll_revision:'two',progress:{text:'edited'}}
 assert.equal((await get('one','two'))[0].progress.text,'edited');assert.equal(calls.length,2)
 await get('other','two');assert.equal(calls.length,3)
 await assert.rejects(()=>c.read('one',[{id:'a',poll_revision:'three'}],async()=>{throw Error('DB unavailable')}))
 assert.equal((await get('one','two'))[0].progress.text,'edited')
})
test('race between head and hydration stores actual fetched revision and bounds retained JSON',async()=>{
 const c=createChatRowCache(100),row={id:'a',poll_revision:'new',progress:'x'.repeat(1000)};let reads=0
 const read=()=>c.read('owner',[{id:'a',poll_revision:'old'}],async()=>{reads++;return [row]})
 assert.deepEqual(await read(),[row]);await read();assert.equal(reads,2)
})
