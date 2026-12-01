const assert = require('node:assert/strict')
const { test } = require('node:test')
const path = require('node:path')
const { buildSync } = require('esbuild')

const bundle = buildSync({
    entryPoints: [path.join(__dirname, '../lib/stdSceneAeRevisions.ts')],
    bundle: true, platform: 'node', format: 'cjs', write: false,
})
const library = { exports: {} }
new Function('module', 'exports', bundle.outputFiles[0].text)(library, library.exports)
const { sceneAeRevisionHistory } = library.exports

const shake = { id: 'impact_shake', label: '충격 흔들림', kind: 'direction', x: 0.5, y: 0.5, at: 0, note: '' }
const effect = { text: '슈욱', x: 0.4, y: 0.6 }
const caption = { text: '그날', kind: 'point_caption' }
const face = { id: 3, character: '서아', center: [0.5, 0.5], source_fingerprint: 'f'.repeat(64), window: { start: 1, duration: 1 } }

test('counts only features changed against the preceding completed render', () => {
    const history = sceneAeRevisionHistory()
    const first = { id: 'a', fingerprint: 'a', direction: '나뭇잎', scene_effect_directions: [shake], effect_texts: [effect] }
    const second = { ...first, id: 'b', fingerprint: 'b', effect_texts: [effect, caption], panel_composition: { caption: '바다' } }
    const third = { ...second, id: 'c', fingerprint: 'c', direction: '나뭇잎\n치맛단',
        scene_effect_directions: [{ ...shake, x: 0.7 }, { ...shake, id: 'face_expression', face_expressions: [face] }],
        effect_texts: [{ ...effect, text: '콰앙' }, caption] }
    history.add(1, { ...third, id: 'same-input-retry' })
    history.add(2, { id: 'separate-scene', effect_texts: [caption] })
    history.add(1, third)
    history.add(1, second)
    history.add(1, first)
    const counts = history.finish()
    assert.deepEqual({ ...counts.get(1), presets: { ...counts.get(1).presets } }, {
        total: 3, direction: 2, face: 1, panel: 1, effectText: 2, pointCaption: 1, bubble: 0, whip: 0,
        presets: { impact_shake: 2 },
    })
    assert.equal(counts.get(2).pointCaption, 1)
    assert.equal(counts.get(2).direction, 0)
})

test('ignores JSON key order and counts a feature removal after rendering', () => {
    const history = sceneAeRevisionHistory()
    history.add(3, { id: 'remove', effect_texts: [{ y: 0.6, x: 0.4, text: '슈욱' }] })
    history.add(3, { id: 'first', effect_texts: [effect, caption] })
    const counts = history.finish().get(3)
    assert.equal(counts.effectText, 1)
    assert.equal(counts.pointCaption, 2)
})

test('counts a zoom change on an otherwise unchanged pan', () => {
    const history = sceneAeRevisionHistory()
    const whip_pan = { direction: 'left_right', start: .33, seconds: 1 }
    history.add(1, { id: 'second', whip_pan, whip_zoom_end: 1.06 })
    history.add(1, { id: 'first', whip_pan })
    assert.equal(history.finish().get(1).whip, 2)
})
