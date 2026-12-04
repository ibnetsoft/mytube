const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const h = require('./load-ts.cjs')(path.resolve('auth-web/lib/stdSubtitleVoiceMerge.ts'))
const row = (id, start, end, extra = {}) => ({id, scene_number: 5, text: id, start_num: start, end_num: end,
    start_time: String(start), end_time: String(end), ...extra})

test('an already-open editor can change style and voice without undoing the reviewed timeline', () => {
    const old = row('a', 29.32, 31.445, {voice_id:'wife', volume:100})
    const saved = row('a', 29.32, 31.028333, {voice_id:'wife', timing_revision:'gap-edit-v2', timing_status:'recorded'})
    const incoming = {...old, voice_id:'new-choice', volume:70, image_url:'blob:new'}
    const merged = h.mergeSubtitleTimings([incoming], [saved], [{id:'a',scene_number:5,text:'a',voice_id:'wife'}])[0]
    assert.equal(merged.end_num, saved.end_num)
    assert.equal(merged.end_time, saved.end_time)
    assert.equal(merged.timing_revision, 'gap-edit-v2')
    assert.equal(merged.voice_id, 'new-choice')
    assert.equal(merged.volume, 70)
    assert.equal(merged.image_url, 'blob:new')
    assert.equal(incoming.end_num, 31.445)
})
test('two current clients editing separate rows preserve both timing changes', () => {
    const old=[row('a',0,2),row('b',2,4)],base=h.subtitleVoiceBaseline(old)
    const saved=[row('a',0,1.5),old[1]],incoming=[old[0],row('b',2,3.5)]
    assert.deepEqual(h.mergeSubtitleTimings(incoming,saved,base).map(r=>r.end_num),[1.5,3.5])
})
test('a deliberate current timing change works and a concurrent conflict is rejected', () => {
    const old=row('a',0,2,{timing_revision:'v2'}),base=h.subtitleVoiceBaseline([old])
    assert.equal(h.mergeSubtitleTimings([row('a',0,1.5,{timing_revision:'v2'})],[old],base)[0].end_num,1.5)
    assert.throws(()=>h.mergeSubtitleTimings([row('a',0,1.5)],[row('a',0,1.75)],base),/대사 시간이 변경/)
})
test('unrelated text, duplicate keys and non-versioned legacy rows do not inherit clocks', () => {
    const saved=row('a',0,1,{timing_revision:'v2'}),incoming=row('a',0,2)
    assert.equal(h.mergeSubtitleTimings([{...incoming,text:'new text'}],[saved])[0].end_num,2)
    assert.equal(h.mergeSubtitleTimings([incoming],[saved,saved])[0].end_num,2)
    assert.equal(h.mergeSubtitleTimings([incoming],[row('a',0,1)])[0].end_num,2)
})
