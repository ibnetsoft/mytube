const test=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const {createRejectedSessionCache}=load('lib/stdRejectedSessionCache.ts')
test('negative auth cache is exact-token, expires in thirty seconds and bounds memory',()=>{
 const c=createRejectedSessionCache(30000,2);assert.equal(c.has('old',100),false);c.remember('old',100)
 assert.equal(c.has('old',200),true);assert.equal(c.has('fresh-token',200),false);assert.equal(c.has('old',30100),false)
 c.remember('one',100);c.remember('two',100);c.remember('three',100);assert.equal(c.has('one',200),false);assert.equal(c.has('two',200),true);assert.equal(c.has('three',200),true)
})
