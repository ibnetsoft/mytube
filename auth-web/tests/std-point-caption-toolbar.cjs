const assert = require('node:assert/strict'), path = require('node:path')
const test = require('node:test'), load = require('./load-ts-module.cjs')
const web = path.resolve('auth-web')
const style = load(path.join(web, 'lib/stdPointCaptionStyle.ts'))
const fx = load(path.join(web, 'lib/stdEffectText.ts'))

test('italic survives toolbar edits and freezes slanted glyphs with a level baseline', async () => {
    const caption = { ...fx.NEW_POINT_CAPTION, text: '잡혀사는 도겸', captionStyle: { ...style.DEFAULT_POINT_CAPTION_STYLE, italic: true } }
    const patch = style.pointCaptionToolbarPatch(caption, { subFontFamily: 'Black Han Sans', subFontSize: '7.5' })
    const saved = fx.parseEffectTexts([{ ...caption, ...patch }])[0]
    assert.equal(saved.captionStyle.italic, true)
    assert.equal(saved.angle, 0)
    assert.throws(() => style.parsePointCaptionStyle({ ...saved.captionStyle, italic: 'true' }))
    assert(!Object.hasOwn(style.parsePointCaptionStyle(style.DEFAULT_POINT_CAPTION_STYLE), 'italic'))
    const old = process.cwd()
    process.chdir(web)
    try {
        const outline = await load(path.join(web, 'lib/stdBrushGlyphsServer.ts')).loadServerPointCaptionOutline([saved])
        const straight = outline(saved.text, '16:9', saved.size, { ...saved.captionStyle, italic: false })
        const slanted = outline(saved.text, '16:9', saved.size, saved.captionStyle)
        assert.equal(straight.paths.length, slanted.paths.length)
        const a = straight.paths.flat(), b = slanted.paths.flat()
        assert.deepEqual(a.map(p => p[1]), b.map(p => p[1]), 'Italic leaves vertical positions and baseline unchanged')
        for (let i = 0; i < a.length; i++) assert(Math.abs(b[i][0] - a[i][0] + a[i][1] * Math.tan(Math.PI / 15)) < .03)
        const bounds = slanted.lines[0].bounds
        assert(b.every(([x, y]) => x >= bounds[0] && x <= bounds[2] && y >= bounds[1] && y <= bounds[3]))
        const frozen = fx.freezeEffectTexts([saved], 6, 8.25, 24, undefined, undefined, outline)[0]
        assert.deepEqual(frozen.paths, slanted.paths, 'AE receives the same slanted glyphs as preview')
    } finally { process.chdir(old) }
})

test('shared toolbar changes become caption-local style without modifying speech or other effects', () => {
    const caption = { ...fx.NEW_POINT_CAPTION, text: '두 사람이 도착했다' }
    const patch = style.pointCaptionToolbarPatch(caption, { subFontFamily: 'BinggraeMelona-Bold', subFontWeight: '700',
        subFontSize: '5.4', subTextColor: '#00ffaa', subStrokeWidth: '0', subLineSpacing: '.1',
        subBgStrip: true, subBgColor: '#112233', subBgOpacity: '.35', subBgVOffset: '12' })
    const saved = fx.parseEffectTexts([{ ...caption, ...patch }])[0]
    assert.equal(saved.text, caption.text)
    assert.equal(saved.size, .054)
    assert.equal(saved.outline.enabled, false)
    assert.equal(saved.captionStyle.fontFamily, 'BinggraeMelona-Bold')
    assert.equal(saved.captionStyle.fontWeight, 700)
    assert.equal(style.pointCaptionToolbarValues(saved).subBgOpacity, '.35'.replace(/^\./, '0.'))
    assert.equal(caption.captionStyle, undefined)
    assert.deepEqual(fx.parseEffectTexts(JSON.parse(JSON.stringify([saved]))), [saved])
    assert.throws(() => style.parsePointCaptionStyle({ ...saved.captionStyle, fontFamily: '../../outside.ttf' }))
    assert.throws(() => style.parsePointCaptionStyle({ ...saved.captionStyle, backgroundOpacity: 2 }))
})

test('selected fonts, weight and background are frozen into the same glyph paint used by preview and AE', async () => {
    const old = process.cwd()
    process.chdir(web)
    try {
        const captions = ['GmarketSansBold', 'BinggraeMelona-Bold'].map(fontFamily => ({ ...fx.NEW_POINT_CAPTION,
            text: '두 사람이 도착했다', ...style.pointCaptionToolbarPatch(fx.NEW_POINT_CAPTION, {
                subFontFamily: fontFamily, subFontWeight: '700', subBgStrip: true, subBgOpacity: '.35', subFontSize: '6.2' }) }))
        const outline = await load(path.join(web, 'lib/stdBrushGlyphsServer.ts')).loadServerPointCaptionOutline(captions)
        const frozen = fx.freezeEffectTexts(fx.parseEffectTexts(captions), 1, 3, 24, undefined, undefined, outline)
        assert.notDeepEqual(frozen[0].paths, frozen[1].paths, 'Selected font changes the actual glyph geometry')
        for (const item of frozen) {
            assert(item.paths.length)
            const bg = item.paint.find(p => p.role === 'caption-background')
            assert.equal(bg.opacity, .35)
            assert.equal(bg.paths[0].length, 4)
            assert(item.paint.find(p => p.role === 'glyph-fill').width > 0, 'Bold weight is frozen into paint')
        }
    } finally { process.chdir(old) }
})
