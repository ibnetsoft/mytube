const test = require('node:test'), assert = require('node:assert/strict')
const load = require('./load-ts-module.cjs')
const lib = load('lib/stdOutputFormat.ts'), motion = load('lib/stdMotionStudio.ts'), video = load('lib/stdVideoGeneration.ts')
const long = { version: 1, mode: 'longform', aspect_ratio: '16:9' }
const vertical = { version: 1, mode: 'shorts', aspect_ratio: '9:16' }
const draft = (enabled, aspect = '9:16') => ({ version: 1, enabled, aspect, fps: 24, scenes: {} })
const project = settings => ({ project_payload: { render_settings: settings } })

test('legacy longform and disabled drafts retain their previous output without mutating records', () => {
    const p = { video_type: 'shorts', source_payload: { categories: { video_type: 'shorts' } }, ...project({ motion: draft(false) }) }
    const before = JSON.stringify(p)
    assert.deepEqual(lib.outputFormatForProject(p), long)
    assert.equal(motion.motionOutputAspect(p), '16:9')
    assert.equal(video.sceneVideoGeneration(p, 0).label, '16:9')
    assert.equal(JSON.stringify(p), before)
    assert.deepEqual(lib.outputFormatForProject({}), long)
})

test('explicit orientation survives disabled motion and overrides stale enabled drafts across consumers', () => {
    for (const enabled of [false, true]) {
        const p = project({ output_format: vertical, motion: draft(enabled, '16:9') })
        assert.equal(motion.motionOutputAspect(p), '9:16')
        assert.equal(motion.motionForProject(p).aspect, '9:16')
        assert.equal(video.sceneVideoGeneration(p, 0).label, '9:16')
        assert.equal(load('lib/stdSubmittedVideoPostwork.ts').postworkMotion(p).aspect, '9:16')
    }
    assert.equal(motion.motionOutputAspect(project({ output_format: long, motion: draft(true) })), '16:9')
})

test('legacy vertical webtoon generation agrees with output, explicit landscape remains authoritative', () => {
    const comic = { version: 1, mode: 'webtoon_video', layout: 'single' }
    assert.equal(motion.motionOutputAspect(project({ comic })), '9:16')
    assert.equal(video.sceneVideoGeneration(project({ comic }), 0).label, '9:16')
    assert.equal(video.sceneVideoGeneration(project({ comic, output_format: long }), 0).label, '16:9')
})

test('only new project creation inherits shorts categories; explicit topic choices win', () => {
    assert.deepEqual(lib.outputFormatForTopic({ categories: { video_type: 'shorts' } }), vertical)
    assert.deepEqual(lib.outputFormatForTopic({}), long)
    assert.deepEqual(lib.outputFormatForTopic({ categories: { video_type: 'shorts' }, pregenerated_structure: { render_settings: { output_format: long } } }), long)
})

test('format changes preserve authored captions/audio/templates and do not enable motion', () => {
    const settings = { subtitle_pos_y: 7, subtitle_max_chars: '17', bgm_volume: .3, motion: draft(false), std_template_text_layers: [{ text: 'original', y: 90 }] }
    const before = JSON.stringify(settings), next = lib.settingsWithOutputFormat(settings, vertical)
    assert.equal(next.subtitle_pos_y, 7); assert.equal(next.subtitle_max_chars, '17'); assert.equal(next.bgm_volume, .3)
    assert.deepEqual(next.std_template_text_layers, settings.std_template_text_layers)
    assert.equal(next.motion.enabled, false); assert.equal(next.motion.aspect, '9:16'); assert.equal(JSON.stringify(settings), before)
    assert.equal(lib.settingsWithOutputFormat({}, vertical).subtitle_pos_y, 20)
    assert.deepEqual(lib.outputDimensions('9:16'), { width: 1080, height: 1920 })
    assert.deepEqual(lib.outputDimensions('16:9'), { width: 1920, height: 1080 })
})

test('invalid formats and incompatible horizontal webtoon edits fail before use', () => {
    for (const invalid of [null, {}, { ...vertical, version: 2 }, { ...vertical, aspect_ratio: '16:9' }, { ...long, aspect_ratio: '1:1' }]) {
        assert.throws(() => lib.normalizeOutputFormat(invalid))
    }
    assert.throws(() => lib.settingsWithOutputFormat({ motion: { edit_mode: 'horizontal_webtoon' } }, vertical), /가로 웹툰/)
})
