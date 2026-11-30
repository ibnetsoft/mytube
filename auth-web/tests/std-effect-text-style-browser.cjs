const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const esbuild = require('esbuild')
const { chromium, expect } = require('@playwright/test')
const sharp = require('sharp')

const web = path.resolve(__dirname, '..')
const origin = 'http://127.0.0.1:43684'
const fixture = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { StdSceneAeEditor, useStdSceneAe } from './components/StdSceneAeEditor'
const headers = { Authorization: 'Bearer fixture' }
function Scene() {
    const editor = useStdSceneAe('fixture', headers, true)
    return <main style={{ maxWidth: 964 }}>
        <button disabled={editor.saving} onClick={editor.saveDrafts}>씬 지침 저장</button>
        <StdSceneAeEditor scene={1} baseline="" editor={editor} fps={24} sceneSeconds={3} sourceFit="contain"
            imageUrl={location.search ? '/art.svg' : undefined}
            aspect={new URLSearchParams(location.search).get('aspect') || '16:9'}/>
    </main>
}
createRoot(document.getElementById('root')).render(<Scene/>)
`

async function run() {
    const [bundle, css] = await Promise.all([
        esbuild.build({ absWorkingDir: web, stdin: { contents: fixture, loader: 'tsx', resolveDir: web },
            jsx: 'automatic', bundle: true, write: false, logLevel: 'silent' }),
        require('postcss')([require('@tailwindcss/postcss')({ base: web })])
            .process('@import "tailwindcss" source(none); @source "../components/StdSceneTypographyEditor.tsx"; @source "../components/StdSceneAeEditor.tsx"; @source "../components/StdPointCaptionEditor.tsx";',
                { from: path.join(web, 'app/typography-fixture.css') }),
    ])
    const browser = await chromium.launch({ channel: 'chrome', headless: true })
    try {
        const page = await browser.newPage({ viewport: { width: 1124, height: 850 } })
        const errors = [], saves = []
        let drafts = {}
        page.on('pageerror', error => errors.push(error.message))
        await page.route('**/*', async route => {
            const request = route.request()
            const url = new URL(request.url())
            if (url.origin !== origin) return route.abort()
            if (url.pathname === '/') return route.fulfill({ contentType: 'text/html; charset=utf-8',
                body: '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><style>body{background:#111923;color:white}</style><div id="root"></div><script src="/app.js"></script>' })
            if (url.pathname === '/app.js') return route.fulfill({ contentType: 'text/javascript', body: bundle.outputFiles[0].text })
            if (url.pathname === '/styles.css') return route.fulfill({ contentType: 'text/css', body: css.css })
            if (url.pathname === '/art.svg') return route.fulfill({ contentType: 'image/svg+xml',
                body: '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#293343"/><circle cx="385" cy="300" r="140" fill="#455062"/></svg>' })
            if (['/fonts/effect-brush/NanumBrushScript-Regular.ttf', '/fonts/BlackHanSans-Regular.ttf'].includes(url.pathname)) {
                return route.fulfill({ contentType: 'font/ttf', path: path.join(web, 'public', url.pathname) })
            }
            if (url.pathname === '/api/std/projects/fixture/scene-ae') {
                if (request.method() === 'PUT') {
                    const { edits } = request.postDataJSON()
                    saves.push(edits)
                    drafts = { 1: { ...edits[0], revision: 'fixture-revision' } }
                } else assert.equal(request.method(), 'GET')
                return route.fulfill({ json: { scenes: {}, drafts } })
            }
            return route.fulfill({ status: 404, body: 'unhandled fixture resource' })
        })
        await page.goto(origin)
        const open = () => page.locator('summary').filter({ hasText: 'AE 연출 지침' }).click()
        const region = page.getByRole('region', { name: '효과 글자', exact: true })
        const add = region.getByRole('button', { name: '효과 글자 추가' })
        const art = region.getByRole('button', { name: '원화 위 효과 글자 위치 지정' })
        const cards = region.getByRole('group', { name: '효과 글자 스타일' }).getByRole('button')
        const label = name => region.getByLabel(name, { exact: true })
        const fillMode = region.getByRole('combobox', { name: '채우기 방식', exact: true })
        const angle = region.getByRole('combobox', { name: '그라데이션 방향', exact: true })
        const outline = label('테두리')
        const dims = () => cards.evaluateAll(buttons => buttons.map(el => {
            const r = el.getBoundingClientRect()
            return { width: r.width, height: r.height, y: r.y, right: r.right }
        }))
        await open()
        await add.click()
        await expect(cards).toHaveCount(7)
        const desktop = await dims()
        assert(desktop.every(card => card.width === 136 && card.height === 74))
        assert.equal(desktop.filter(card => card.y === desktop[0].y).length, 6)
        await expect(fillMode).toHaveValue('preset')
        await expect(outline).toBeChecked()
        await region.getByRole('button', { name: '굵은 먹 글자', exact: true }).click()
        await expect(art.locator('text')).toHaveCount(1)
        await fillMode.selectOption('gradient')
        await label('시작 색').fill('#dd2244')
        await label('끝 색').fill('#2244ee')
        await angle.selectOption('horizontal')
        await label('테두리 색').fill('#22ee55')
        await label('테두리 두께').fill('18')
        const gradients = region.locator('svg linearGradient')
        await expect(gradients).toHaveCount(8)
        const ids = await gradients.evaluateAll(nodes => nodes.map(el => el.id))
        assert.equal(new Set(ids).size, 8)
        for (const svg of await region.locator('svg').all()) {
            const gradient = svg.locator('linearGradient')
            const id = await gradient.getAttribute('id')
            assert.equal(await svg.locator('path[fill="url(#' + id + ')"]').count(), 1)
            await expect(gradient.locator('stop').first()).toHaveAttribute('stop-color', '#dd2244')
            await expect(gradient.locator('stop').last()).toHaveAttribute('stop-color', '#2244ee')
            assert.equal(await gradient.getAttribute('y1'), await gradient.getAttribute('y2'))
            await expect(svg.locator('path[stroke="#22ee55"][stroke-width="18"]')).toHaveCount(1)
        }
        const image = await sharp(await art.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true })
        const colors = [0, 0, 0]
        for (let i = 0; i < image.data.length; i += 3) {
            const [r, g, b] = image.data.subarray(i, i + 3)
            if (r > 140 && r > b * 1.7) colors[0]++
            if (b > 140 && b > r * 1.7) colors[1]++
            if (g > 150 && g > r * 2 && g > b * 1.7) colors[2]++
        }
        assert(colors.every(n => n > 40), 'Rendered ink contains both fill colors and the border: ' + colors)
        await angle.selectOption('diagonal')
        await outline.uncheck()
        await expect(label('테두리 색')).toBeDisabled()
        await expect(label('테두리 두께')).toBeDisabled()
        await expect(art.locator('path[stroke="#22ee55"]')).toHaveCount(0)
        await add.click()
        await label('글자').fill('쿵')
        await fillMode.selectOption('solid')
        await label('글자색').fill('#12cdef')
        await expect(art.locator('path[fill="#12cdef"]').last()).toBeVisible()
        await expect(outline).toBeChecked()
        await page.getByRole('button', { name: '씬 지침 저장' }).click()
        await expect(page.locator('summary')).toContainText('작업 요청 전')
        assert.equal(saves.length, 1)
        const [ink, brush] = saves[0][0].effect_texts
        assert.deepEqual(ink.outline, { enabled: false, color: '#22ee55', width: 18 })
        assert.deepEqual(ink.gradient, { endColor: '#2244ee', direction: 'diagonal' })
        assert.equal(ink.color, '#dd2244')
        assert.equal(brush.fillMode, 'solid')
        assert.equal(brush.outline, undefined)
        await page.reload()
        await open()
        await expect(fillMode).toHaveValue('gradient')
        await expect(label('시작 색')).toHaveValue('#dd2244')
        await expect(label('끝 색')).toHaveValue('#2244ee')
        await expect(angle).toHaveValue('diagonal')
        await expect(outline).not.toBeChecked()
        await outline.check()
        await expect(label('테두리 두께')).toHaveValue('18')
        const captureDir = process.env.STD_TYPOGRAPHY_SCREENSHOT_DIR
        if (captureDir) {
            fs.mkdirSync(captureDir, { recursive: true })
            await region.screenshot({ path: path.join(captureDir, 'editor-desktop.png') })
        }
        await page.setViewportSize({ width: 320, height: 800 })
        const mobile = await dims()
        assert.equal(mobile.filter(card => card.y === mobile[0].y).length, 2)
        assert(mobile.every(card => card.right <= 320 && card.height >= 44))
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        if (captureDir) await region.screenshot({ path: path.join(captureDir, 'editor-mobile.png') })
        await region.getByRole('button', { name: '색과 테두리 초기화' }).click()
        await expect(fillMode).toHaveValue('preset')
        await expect(art.locator('text')).toHaveCount(1)
        await label('편집할 효과 글자').selectOption('1')
        await expect(fillMode).toHaveValue('solid')
        await expect(label('글자색')).toHaveValue('#12cdef')
        assert.deepEqual(errors, [])
        console.log('Passed seven 136×74px desktop/mobile cards, unique SVG gradients, rendered fill/border pixels, item isolation, draft reload, and preset reset.')
        await checkPointCaptions(page, saves)
        assert.deepEqual(errors, [])
    } finally {
        await browser.close()
    }
}

async function checkPointCaptions(page, saves) {
    await page.setViewportSize({ width: 1124, height: 850 })
    await page.goto(origin + '/?aspect=9:16')
    const open = () => page.locator('summary').filter({ hasText: 'AE 연출 지침' }).click()
    await open()
    const region = page.getByRole('region', { name: '효과 글자', exact: true })
    const add = region.getByRole('button', { name: '포인트 자막 추가' })
    const form = region.getByRole('region', { name: '포인트 자막 편집' })
    const label = name => form.getByLabel(name, { exact: true })
    const choice = region.getByLabel('편집할 글자 또는 자막')
    const stage = form.getByRole('button', { name: '씬 화면에서 포인트 자막 위치 지정' })
    const layer = i => stage.locator('g[data-caption-order="' + i + '"]')
    const clock = label('씬 미리보기 시간')
    const line = label('포인트 자막 문구')
    const motion = form.getByRole('combobox', { name: '등장 애니메이션', exact: true })
    const start = label('시작 시간(초)')
    const length = label('표시 시간(초)')
    const save = page.getByRole('button', { name: '씬 지침 저장' })
    const waitSave = async n => { await save.click(); await expect.poll(() => saves.length).toBe(n) }
    const keep = saves[0][0].effect_texts
    const freshSaves = saves.length
    await add.click()
    await expect(line).toHaveValue('')
    await expect(form.getByText('포인트 자막 문구를 입력해 주세요.')).toBeVisible()
    await expect(stage.locator('svg')).toHaveAttribute('viewBox', '0 0 1080 1920')
    const rect = await stage.boundingBox()
    assert(Math.abs(rect.width / rect.height - 9 / 16) < .001)
    await expect.poll(() => stage.locator('img').evaluate(img => img.naturalWidth)).toBe(1600)
    await expect(stage.locator('img')).toHaveCSS('object-fit', 'contain')
    await line.fill('균열은\n여기서 시작됐다')
    await start.fill('.30')
    await length.fill('.70')
    await expect(motion).toHaveValue('fade')
    await label('글자색').fill('#00eed1')
    await label('테두리 색').fill('#112233')
    await label('테두리 두께').fill('12')
    await label('자막 크기').fill('12')
    await expect(layer(2).locator('path[stroke="#112233"]')).toHaveAttribute('stroke-width', '12')
    await clock.fill('0.25')
    await expect(layer(2)).toHaveAttribute('opacity','0')
    await clock.fill('0.4')
    await expect.poll(async () => Number(await layer(2).getAttribute('opacity'))).toBeCloseTo(.10 / .22, 5)
    await motion.selectOption('slide_up')
    await stage.click({ position: { x: rect.width * .55, y: rect.height * .37 } })
    await stage.press('ArrowRight')
    await expect(label('자막 가로 위치')).toHaveValue('56')
    await expect(label('자막 세로 위치')).toHaveValue('37')
    const transform = async i => (await layer(i).getAttribute('transform')).match(/[-+]?\d+[\d.]*/g).map(Number)
    await clock.fill('0.35')
    const sliding = await transform(2)
    await clock.fill('0.65')
    const held = await transform(2)
    assert(sliding[1] > held[1] + 25 && sliding[1] < held[1] + 45)
    assert.equal(held[2], 1)
    const pixels = await sharp(await stage.screenshot()).removeAlpha().raw().toBuffer()
    let colored = 0
    for (let i = 0; i < pixels.length; i += 3) if (pixels[i] < 45 && pixels[i+1] > 175 && pixels[i+2] > 145) colored++
    assert(colored > 100, 'Two-line caption painted actual pixels')
    await add.click()
    await expect(line).toHaveValue('')
    await expect(start).toHaveValue('1')
    await line.fill('마침내 멈췄다')
    await motion.selectOption('pop')
    await start.fill('1.4')
    await length.fill('.8')
    await label('자막 세로 위치').fill('65')
    await form.getByRole('combobox', { name: '채우기 방식', exact: true }).selectOption('gradient')
    await label('시작 색').fill('#ffaa55')
    await label('끝 색').fill('#ff5533')
    await label('테두리').uncheck()
    await clock.fill('1.25')
    await expect(layer(2)).toHaveAttribute('opacity', '0')
    await expect(layer(3)).toHaveAttribute('opacity', '0')
    await clock.fill('1.56')
    assert((await transform(3))[2] > 1.04, 'Pop overshoot visible on correct cue')
    await clock.fill('1.8')
    await expect(layer(3)).toHaveAttribute('opacity', '1')
    await clock.fill('2.2')
    await expect.poll(async () => Number(await layer(3).getAttribute('opacity'))).toBeCloseTo(0, 5)
    await clock.fill('0')
    await form.getByRole('button', { name: '원화 자막 미리보기 재생' }).click()
    await expect.poll(async () => Number(await layer(2).getAttribute('opacity'))).toBeGreaterThan(.35)
    await expect.poll(async () => Number(await layer(3).getAttribute('opacity'))).toBeGreaterThan(.35)
    await form.getByRole('button', { name: '일시 정지' }).click()
    const pauseAt = await clock.inputValue()
    await page.waitForTimeout(130)
    assert.equal(await clock.inputValue(), pauseAt)
    await waitSave(freshSaves + 1)
    const saved = saves.at(-1)[0].effect_texts
    assert.deepEqual(saved.slice(0, 2), keep)
    assert.equal(saved[2].text, '균열은\n여기서 시작됐다')
    assert.equal(saved[2].animation,'slide_up')
    assert.equal(saved[2].size, .12)
    assert.equal(saved[3].animation, 'pop')
    assert.deepEqual(saved[3].gradient, { endColor: '#ff5533', direction: 'vertical' })
    await page.reload()
    await open()
    await choice.selectOption('2')
    await expect(line).toHaveValue(saved[2].text)
    await expect(start).toHaveValue('0.3')
    await expect(length).toHaveValue('0.7')
    await choice.selectOption('3')
    await expect(label('끝 색')).toHaveValue('#ff5533')
    await expect(label('테두리')).not.toBeChecked()
    await page.setViewportSize({ width: 320, height: 768 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await form.getByRole('button', { name: '이 포인트 자막 제거' }).click()
    await expect(line).toHaveValue(saved[2].text)
    await waitSave(freshSaves + 2)
    await page.goto(origin)
    await open()
    await choice.selectOption('2')
    await expect(stage.locator('svg')).toHaveAttribute('viewBox', '0 0 1920 1080')
    await expect(choice.locator('option')).toHaveCount(3)
    console.log('Passed manual two-line captions, empty draft, shared time scrubbing, live slide/pop/fade playback, actual glyph pixels, two frame aspects, mobile layout, separate styles, save/reload, and removal.')
}
run().catch(error => { console.error(error); process.exitCode = 1 })
