const assert=require('node:assert/strict')
const test=require('node:test')
const load=require('./load-ts-module.cjs')
const {controls,seriesDefaults,validatePublication}=load('lib/dailySeries.ts')
test('each of the five old series has a valid channel, production and publication setting',()=>{
    assert.equal(seriesDefaults.length,5)
    assert.equal(new Set(seriesDefaults.map(s=>s.group)).size,4)
    for(const row of seriesDefaults){
        const v=controls({...row,enabled:true})
        assert.doesNotThrow(()=>validatePublication(v,row.zone))
    }
})
test('edits allow on/off, immediate or next-day publication and reject invalid clocks/channel IDs',()=>{
    const sample={...seriesDefaults[0],enabled:false,publication:'00:05',days:1}
    assert.equal(controls(sample).enabled,false)
    validatePublication(sample,'Asia/Seoul')
    for(const patch of [{channel:'@unknown'},{production:'24:00'},{publication:'25:30'},{enabled:'yes'},{days:3}]){
        assert.throws(()=>controls({...sample,...patch}))
    }
    assert.throws(()=>validatePublication({...sample,days:0},'Asia/Seoul'))
    assert.equal(controls({...sample,publication:null}).days,0)
    assert.throws(()=>validatePublication({...sample,days:0,production:'06:00',publication:'16:30'},'America/New_York'))
})
