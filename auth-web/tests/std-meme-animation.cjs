const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path')
const load = require('./load-ts.cjs')
const { newMemeProject, validateMemeProject, memeTimeline, memeShotAt, memeVoiceLevel, MEME_FPS } = load(path.join(__dirname, '../lib/stdMemeAnimation.ts'))

test('uneven BPM remains on a cumulative 24fps clock through 120 short cuts', () => {
    const p = newMemeProject(); p.bpm = 137
    p.scenes = Array.from({length:120}, (_, i) => ({...p.scenes[0], id:`cut-${i}`, beats:1}))
    validateMemeProject(p)
    const shots = memeTimeline(p)
    assert.equal(shots.at(-1).endFrame, Math.round(120 * 60 / 137 * MEME_FPS))
    for (let i=1; i<shots.length; i++) {
        assert.equal(shots[i].startFrame, shots[i-1].endFrame)
        assert.equal(memeShotAt(shots, shots[i].startFrame / MEME_FPS).scene.id, `cut-${i}`)
    }
})
test('untrusted imports reject broken timing, unknown rigs, duplicate IDs and oversized projects', () => {
    const original = newMemeProject()
    for (const patch of [{bpm:NaN}, {bpm:0}, {musicOffset:-1}, {voiceVolume:2}, {scenes:[]}, {aspect:'4:3'}]) assert.throws(() => validateMemeProject({...original,...patch}))
    for (const patch of [{beats:1.5},{beats:Infinity},{character:'__proto__'},{color:'url(https://example.invalid)'},{caption:'x'.repeat(101)}]) assert.throws(() => validateMemeProject({...original,scenes:[{...original.scenes[0],...patch}]}))
    assert.throws(() => validateMemeProject({...original,scenes:[original.scenes[0],original.scenes[0]]}))
    assert.throws(() => validateMemeProject({...original,bpm:60,scenes:Array.from({length:12},(_,i)=>({...original.scenes[0],id:`c-${i}`,beats:16}))}))
    assert.equal(validateMemeProject({...original, arbitrary_script:'ignored'}).arbitrary_script, undefined)
})
test('mouth follows only audible voice and respects trim, silence and track end', () => {
    const samples = new Float32Array(96000); samples.fill(.2, 48000)
    const buffer = {sampleRate:48000,length:samples.length,getChannelData:()=>samples}
    assert.equal(memeVoiceLevel(buffer,0,0,1),0)
    assert.equal(memeVoiceLevel(buffer,0,1,1),1)
    assert.equal(memeVoiceLevel(buffer,0,1,0),0)
    assert.equal(memeVoiceLevel(buffer,2,0,1),0)
    assert.equal(memeVoiceLevel(null,0,0,1),0)
})
