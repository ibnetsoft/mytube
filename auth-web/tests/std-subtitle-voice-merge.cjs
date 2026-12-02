const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const h = require('./load-ts.cjs')(path.resolve('auth-web/lib/stdSubtitleVoiceMerge.ts'))
const row = (id, extra = {}) => ({ id, scene_number: 16, text: '다시 하겠습니다.', ...extra })

test('an older tab saving blank voice fields preserves the saved selection and recording', () => {
    const saved = row('a', { voice_id: 'George', voice_name: 'George', voice_direction: '차분하게' })
    const incoming = row('a', { start_num: 12, end_num: 14, audio_asset_id: 'keep-audio', volume: 80 })
    assert.deepEqual(h.mergeSubtitleVoices([incoming], [saved])[0], { ...incoming,
        voice_id: 'George', voice_name: 'George', voice_direction: '차분하게' })
    assert.equal(incoming.voice_id, undefined)
})

test('unchanged explicit voices in a stale tab follow a newer saved voice', () => {
    const base = row('a', { voice_id: 'old', voice_name: 'Old' })
    const saved = { ...base, voice_id: 'new', voice_name: 'New' }
    assert.equal(h.mergeSubtitleVoices([{ ...base, volume: 70 }], [saved], [base])[0].voice_id, 'new')
})

test('two tabs editing different rows keep both selections', () => {
    const base = [row('a'), row('b')]
    const saved = [row('a', { voice_id: 'George' }), row('b')]
    const incoming = [row('a'), row('b', { voice_id: 'Callum' })]
    assert.deepEqual(h.mergeSubtitleVoices(incoming, saved, base).map(r => r.voice_id), ['George', 'Callum'])
})

test('a conflicting choice on the same line rejects instead of silently overwriting', () => {
    const base = row('a', { voice_id: 'initial' })
    assert.throws(() => h.mergeSubtitleVoices([row('a', { voice_id: 'second' })],
        [row('a', { voice_id: 'first' })], [base]), /다른 창에서 성우/)
})

test('a deliberate clear from a current tab works, but stale clear conflicts', () => {
    const base = row('a', { voice_id: 'initial' })
    assert.equal(h.mergeSubtitleVoices([row('a')], [base], [base])[0].voice_id, undefined)
    assert.throws(() => h.mergeSubtitleVoices([row('a')], [row('a', { voice_id: 'new' })], [base]))
})

test('text changes, different scenes and duplicate IDs never receive another row voice', () => {
    const saved = row('a', { voice_id: 'George' })
    for (const incoming of [{ ...saved, voice_id: undefined, text: '수정 대사' },
        { ...saved, voice_id: undefined, scene_number: 19 }]) {
        assert.equal(h.mergeSubtitleVoices([incoming], [saved])[0].voice_id, undefined)
    }
    assert.equal(h.mergeSubtitleVoices([row('a')], [saved, saved])[0].voice_id, undefined)
})

test('baseline is detached from mutable rows and independent voice-direction changes merge', () => {
    const base = row('a', { voice_id: 'George', voice_name: 'George', voice_direction: '조용히' })
    const baseline = h.subtitleVoiceBaseline([base])
    const saved = { ...base, voice_direction: '크게' }
    base.voice_id = 'Callum'
    assert.equal(baseline[0].voice_id, 'George')
    const merged = h.mergeSubtitleVoices([base], [saved], baseline)[0]
    assert.equal(merged.voice_id, 'Callum')
    assert.equal(merged.voice_direction, '크게')
})

test('independent browser save queues and a later legacy save preserve both actors on reload', async () => {
    const { createSubtitleSaveQueue } = require('./load-ts-module.cjs')('auth-web/lib/stdSubtitlePersistence.ts')
    const initial = [row('a'), row('b')]
    let stored = structuredClone(initial)
    const request = async (_, options) => {
        const body = JSON.parse(options.body)
        stored = h.mergeSubtitleVoices(body.project_payload.subtitles, stored, body.subtitle_voice_base)
        return Response.json({ success: true, project: { id: 'project', project_payload: { subtitles: stored } } })
    }
    const firstTab = createSubtitleSaveQueue(request), secondTab = createSubtitleSaveQueue(request)
    await firstTab('project', { subtitle_voice_base: h.subtitleVoiceBaseline(initial),
        project_payload: { subtitles: [row('a', { voice_id: 'George' }), row('b')] } }, {})
    await secondTab('project', { subtitle_voice_base: h.subtitleVoiceBaseline(initial),
        project_payload: { subtitles: [row('a'), row('b', { voice_id: 'Callum' })] } }, {})
    const reloaded = await createSubtitleSaveQueue(request)('project', { project_payload: { subtitles: initial } }, {})
    assert.deepEqual(reloaded.project_payload.subtitles.map(r => r.voice_id), ['George', 'Callum'])
})
