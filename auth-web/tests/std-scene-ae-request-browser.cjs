const { chromium } = require('@playwright/test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')

const base = process.env.STD_TEST_ORIGIN || 'http://127.0.0.1:3029'
const projectId = 'e9233112-f0d7-4b35-91bf-2f892844eb30'
const path = '/api/std/projects/' + projectId
const clipId = 'bd944adc-ab60-4e76-aca0-82f0d6cd46dd'
const draftRevision = '11c77d33-499e-4e03-919e-9a6041aa22f0'
const effect = { kind: 'direction', id: 'impact_shake', label: '충격 흔들림', x: .5, y: .5, at: .4, note: '' }
const scenes = [1, 2].map(n => ({
    scene_number: n, image_url: '/fixture/still.svg', duration_seconds: 3,
    source_image_sha256: String(n).repeat(64), gcs_bucket: 'fixture', gcs_path: n + '.png',
    metadata: { scene_effect_directions: n === 2 ? [effect] : [] },
}))
const rows = scenes.map(({ scene_number: n }) => ({ scene_number: n, text: '대사 ' + n, start_num: (n - 1) * 3, end_num: n * 3, start_time: (n - 1) * 3, end_time: n * 3 }))
const project = { id: projectId, title: 'AE 요청 테스트', status: 'in_progress', project_payload: { subtitles: rows, structure: { image_style: 'wuxia_webtoon', scenes } } }

;(async () => {
    const mp4 = execFileSync(require('ffmpeg-static'), ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i',
        'color=c=red:s=160x90:r=24', '-t', '3', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'])
    const browser = await chromium.launch({ channel: 'chrome', headless: true })
    const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
    let drafts = {}, jobs = {}, published = false
    const writes = [], errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(() => { localStorage.setItem('std_session_token', 'fixture'); localStorage.setItem('std_current_nav', 'subtitle_vrew') })
    await page.route('**/*', async route => {
        const request = route.request(), url = new URL(request.url())
        if (url.origin !== base) return route.abort()
        if (url.pathname === '/fixture/ready.mp4') return route.fulfill({ contentType: 'video/mp4', body: mp4 })
        if (url.pathname.startsWith('/fixture/') || url.pathname.endsWith('/assets/gcs-file'))
            return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"/>' })
        if (!url.pathname.startsWith('/api/')) return route.continue()
        let body = { success: true }
        if (url.pathname.endsWith('/me')) body = { user: { id: 'fixture', email: 'fixture@example.invalid' } }
        else if (url.pathname.endsWith('/projects')) body = { projects: [project] }
        else if (url.pathname === path) body = { project, scenes, assets: [] }
        else if (url.pathname.endsWith('/speaker-coordinates')) body = { count: 0, completed: 0, confirmed: 0, scenes: [] }
        else if (url.pathname.endsWith('/topics')) body = { topics: [] }
        else if (url.pathname.endsWith('/voices')) body = { voices: [] }
        else if (url.pathname === path + '/scene-ae') {
            if (url.searchParams.has('clip')) {
                assert.equal(url.searchParams.get('clip'), clipId)
                body = { url: base + '/fixture/ready.mp4' }
            } else if (request.method() === 'GET') {
                if (published) jobs[1] = { ...jobs[1], id: clipId, clip: clipId, state: 'ready' }
                body = { scenes: jobs, drafts }
            } else {
                const { edits } = request.postDataJSON()
                writes.push({ method: request.method(), edits })
                if (request.method() === 'PUT') {
                    drafts = { 1: { direction: edits[0].direction, revision: draftRevision } }
                    body = { drafts }
                } else {
                    jobs = Object.fromEntries(edits.map(({ scene }) => [scene, {
                        id: scene === 1 ? clipId : 'other-clip', state: 'queued', clip: null,
                        direction: drafts[scene]?.direction ?? null, scene_effect_directions: scenes[scene - 1].metadata.scene_effect_directions,
                        created_at: '2026-11-30T01:00:00Z', effects: [], notes: [],
                    }]))
                    drafts = {}
                    body = { registered: edits.map(edit => edit.scene) }
                }
            }
        }
        return route.fulfill({ json: body })
    })
    try {
        await page.goto(base + '/std?tab=subtitle_vrew&projectId=' + projectId, { waitUntil: 'domcontentloaded', timeout: 90000 })
        const ae = page.getByRole('button', { name: 'AE 작업 요청', exact: true })
        await ae.waitFor({ timeout: 40000 })
        assert(await ae.isDisabled())
        const field = page.getByRole('textbox', { name: '씬 1 AE 지침', exact: true })
        await page.locator('summary').filter({ hasText: 'AE 연출 지침' }).first().click()
        await field.fill('충격 순간을 강조')
        await page.getByRole('button', { name: '편집한 씬 AE 일괄 저장' }).click()
        await page.getByText('AE 지침을 저장했습니다.', { exact: false }).waitFor()
        assert.deepEqual(writes.map(item => item.method), ['PUT'])
        await page.reload({ waitUntil: 'domcontentloaded' })
        await page.locator('summary').filter({ hasText: 'AE 연출 지침' }).first().click()
        await page.waitForFunction(() => Array.from(document.querySelectorAll('textarea')).some(el => el.value === '충격 순간을 강조'))
        for (const n of [2, 1]) await page.getByLabel('씬 ' + n + ' 선택', { exact: true }).check()
        await ae.click()
        await page.getByText('AE 작업 요청 · 씬 2 → 1', { exact: true }).waitFor()
        assert.deepEqual(writes.map(item => item.method), ['PUT', 'POST'])
        assert.deepEqual(writes[1].edits.map(edit => edit.scene), [2, 1])
        assert.equal(writes[1].edits[1].draft_revision, draftRevision)
        assert.ok(writes[1].edits.every(edit => edit.request_render))
        published = true
        await page.reload({ waitUntil: 'domcontentloaded' })
        const result = page.getByLabel('씬 1 AE 결과 미리보기', { exact: true })
        await result.waitFor()
        await page.waitForFunction(() => document.querySelector('video[aria-label="씬 1 AE 결과 미리보기"]')?.readyState >= 2)
        assert.equal(await result.getAttribute('src'), base + '/fixture/ready.mp4')
        assert.deepEqual(writes.map(item => item.method), ['PUT', 'POST'])
        assert.deepEqual(errors, [])
        console.log('Saved draft survived reload, only explicit AE requested selected order, and uploaded result decoded in the right player.')
    } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
