const assert = require('node:assert/strict')
const fs = require('node:fs')
const { chromium, expect } = require('@playwright/test')

const origin = process.env.STD_TEST_ORIGIN || 'http://127.0.0.1:3029'
if (!['127.0.0.1', 'localhost'].includes(new URL(origin).hostname)) throw Error('Use a local test build')
const id = 'e9233112-f0d7-4b35-91bf-2f892844eb30'
const api = '/api/std/projects/' + id
const scenes = [1, 2].map(scene_number => ({
    scene_number, cut_id: 'C00' + scene_number, duration_seconds: scene_number === 2 ? .29 : 2.6,
    image_url: '/fixture/still.svg', metadata: { cut_id: 'C00' + scene_number },
}))
const rows = [{ scene_number: 1, text: '첫 장면', start_num: 0, end_num: 2.6, start_time: 0, end_time: 2.6 }]
const project = { id, title: '씬 효과음 테스트', status: 'in_progress', project_payload: {
    subtitles: rows, structure: { image_style: 'wuxia_webtoon', scenes },
    sfx_generation_plan: { contract: 'elevenlabs_sfx_plan/v1', cues: [{ id: 'cue1', cut_id: 'C001', prompt: '돌이 갈라지는 소리',
        duration_seconds: 2, offset_seconds: 0, volume_db: -12 }] },
} }

function wave(seconds) {
    const rate = 8000, samples = Math.round(seconds * rate)
    const data = Buffer.alloc(44 + samples * 2)
    data.write('RIFF'); data.writeUInt32LE(data.length - 8, 4); data.write('WAVEfmt ', 8)
    data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22)
    data.writeUInt32LE(rate, 24); data.writeUInt32LE(rate * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34)
    data.write('data', 36); data.writeUInt32LE(samples * 2, 40)
    for (let i = 0; i < samples; i++) data.writeInt16LE(Math.round(6000 * Math.sin(i * 2 * Math.PI * 310 / rate)), 44 + 2 * i)
    return data
}

async function run() {
    const browser = await chromium.launch({ channel: 'chrome', headless: true })
    try {
        const page = await browser.newPage({ viewport: { width: 1500, height: 960 } })
        const requests = [], reads = [], errors = [], assets = []
        const states = scenes.map(({ scene_number: scene }) => ({ scene, can_generate: true, result: null, request: null }))
        function complete(number, key) {
            const state = states[number - 1], { prompt, duration_seconds } = state.request
            const asset = { id: key, project_id: id, scene_number: number, asset_type: 'other', status: 'uploaded', mime_type: 'audio/wav',
                file_name: '효과음-' + key + '.wav', metadata: { kind: 'generated_sfx', source: 'scene_sfx_editor', audio_role: 'sfx' } }
            const result = { asset_id: key, prompt, asset, file_name: asset.file_name, url: origin + '/fixture/' + key + '.wav',
                duration_seconds, requested_duration_seconds: duration_seconds, created_at: '2026-11-30T08:00:00Z' }
            assets.push(asset); state.result = result; state.request = null
        }
        let failPost = false
        page.on('pageerror', e => errors.push(e.message))
        await page.addInitScript(() => {
            localStorage.setItem('std_session_token', 'fixture')
            localStorage.setItem('std_current_nav', 'subtitle_vrew')
        })
        await page.route('**/*', async route => {
            const req = route.request(), url = new URL(req.url())
            if (url.origin !== origin) return route.abort()
            if (url.pathname.endsWith('.wav')) {
                const stone = url.pathname.endsWith('/stone.wav')
                const body = stone && process.env.STD_TEST_SFX_WAV ? fs.readFileSync(process.env.STD_TEST_SFX_WAV) : wave(stone ? 2.56 : .29)
                return route.fulfill({ contentType: 'audio/wav', body })
            }
            if (url.pathname === '/fixture/still.svg') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"/>' })
            if (!url.pathname.startsWith('/api/')) return route.continue()
            let json = { success: true }, status = 200
            if (url.pathname.endsWith('/me')) json = { user: { id: 'fixture', email: 'fixture@example.invalid' } }
            else if (url.pathname.endsWith('/projects')) json = { projects: [project] }
            else if (url.pathname === api) json = { project, scenes, assets }
            else if (url.pathname.endsWith('/speaker-coordinates')) json = { scenes: [], count: 0, confirmed: 0 }
            else if (url.pathname.endsWith('/scene-ae')) json = { scenes: {}, drafts: {} }
            else if (url.pathname.endsWith('/topics')) json = { topics: [] }
            else if (url.pathname.endsWith('/voices')) json = { voices: [] }
            else if (url.pathname.endsWith('/assets/sfx-library')) json = { assets: [] }
            else if (url.pathname === api + '/scene-sfx') {
                const n = Number(url.searchParams.get('scene')), state = states[n - 1]
                if (req.method() === 'POST') {
                    requests.push({ scene: n, ...req.postDataJSON() })
                    state.request = { state: 'processing', ...req.postDataJSON() }
                    if (n === 1) complete(1, 'stone')
                    else if (failPost) {
                        status = 503
                        state.request = { ...state.request, state: 'failed', retryable: true, error: '생성 서버 연결 실패' }
                    } else status = 202
                } else {
                    assert.equal(req.method(), 'GET')
                    reads.push(n)
                }
                json = state
            }
            return route.fulfill({ status, json })
        })
        const url = origin + '/std?tab=subtitle_vrew&projectId=' + id
        const panel = n => page.locator('details').filter({ has: page.locator('summary[aria-label="씬 ' + n + ' 효과음 생성"]') })
        const summary = n => panel(n).locator('summary')
        const prompt = n => panel(n).getByRole('textbox', { name: '씬 ' + n + ' 효과음 프롬프트' })
        const seconds = n => panel(n).getByRole('spinbutton', { name: '씬 ' + n + ' 효과음 길이(초)' })
        const generate = n => panel(n).getByRole('button', { name: '효과음 1개 생성' })
        const player = n => panel(n).locator('audio')
        await page.goto(url, { waitUntil: 'domcontentloaded' })
        await summary(2).waitFor({ timeout: 40000 })
        assert.deepEqual(reads, [])
        await summary(1).click()
        await expect(prompt(1)).toBeEnabled()
        await expect(prompt(1)).toHaveValue('돌이 갈라지는 소리')
        await expect(seconds(1)).toHaveValue('2.6')
        await summary(2).click()
        await expect(prompt(2)).toBeEnabled()
        await expect(seconds(2)).toHaveValue('0.29')
        await expect(generate(2)).toBeDisabled()
        await prompt(2).fill('  작은 자갈이 튀는 소리  ')
        await seconds(2).fill('0.50')
        await expect(generate(2)).toBeDisabled()
        await expect(panel(2).getByRole('alert')).toContainText('0.29')
        await seconds(2).fill('')
        // Empty lengths use the current scene's default, two synchronous clicks send one billable request.
        await generate(2).evaluate(button => { button.click(); button.click() })
        await expect(panel(2).getByRole('status')).toContainText('생성하고')
        assert.deepEqual(requests, [{ scene: 2, prompt: '작은 자갈이 튀는 소리', duration_seconds: .29 }])
        await page.reload({ waitUntil: 'domcontentloaded' })
        await summary(2).click()
        await expect(panel(2).getByRole('status')).toContainText('생성하고')
        await expect(prompt(2)).toHaveValue('작은 자갈이 튀는 소리')
        complete(2, 'sfx1')
        await expect(player(2)).toHaveAttribute('src', origin + '/fixture/sfx1.wav', { timeout: 12000 })
        await player(2).evaluate(async audio => { await audio.play() })
        await expect.poll(() => player(2).evaluate(audio => audio.currentTime)).toBeGreaterThan(0)
        await expect(panel(2).getByRole('button', { name: '생성 완료' })).toBeDisabled()
        await page.getByRole('button', { name: '효과음 선택', exact: true }).click()
        await expect(page.getByRole('dialog').getByText('효과음-sfx1.wav', { exact: true })).toBeVisible()
        await page.getByRole('dialog').getByRole('button', { name: '효과음 팝업 닫기' }).click()
        await prompt(2).fill('바람 소리')
        failPost = true
        await generate(2).click()
        await expect(panel(2).getByRole('alert')).toContainText('생성 서버 연결 실패')
        await expect(player(2)).toHaveAttribute('src', origin + '/fixture/sfx1.wav')
        failPost = false
        await panel(2).getByRole('button', { name: '효과음 다시 생성' }).click()
        await expect(panel(2).getByRole('status')).toContainText('생성하고')
        complete(2, 'sfx2')
        await expect(player(2)).toHaveAttribute('src', origin + '/fixture/sfx2.wav', { timeout: 12000 })
        states[1].can_generate = false
        await page.reload({ waitUntil: 'domcontentloaded' })
        await expect(summary(2)).toContainText('재생 가능')
        await summary(2).click()
        await expect(prompt(2)).toHaveValue('바람 소리')
        await expect(prompt(2)).toBeDisabled()
        await expect(player(2)).toHaveAttribute('src', origin + '/fixture/sfx2.wav')
        assert.equal(requests.length, 3)
        states[1].can_generate = true
        states[1].request = { state: 'failed', retryable: false, prompt: '확인 중인 요청', duration_seconds: .29, error: '생성 결과 확인 필요' }
        await summary(2).click()
        await summary(2).click()
        await expect(panel(2).getByRole('button', { name: '같은 요청 보류' })).toBeDisabled()
        await Promise.all([
            page.waitForResponse(response => response.url().endsWith('/scene-sfx?scene=2') && response.request().method() === 'GET'),
            panel(2).getByRole('button', { name: '생성 상태 다시 확인' }).click(),
        ])
        await prompt(2).fill('다른 소리')
        await expect(generate(2)).toBeEnabled()
        assert.equal(requests.length, 3)
        states[1].request = { ...states[1].request, can_regenerate: true, retry_id: 'confirmed-silence-id', error: '생성된 효과음이 무음입니다.' }
        await expect(panel(2).getByRole('alert')).toContainText('생성 결과 확인 필요')
        await prompt(2).fill('확인 중인 요청')
        await panel(2).getByRole('button', { name: '생성 상태 다시 확인' }).click()
        const regenerate = panel(2).getByRole('button', { name: '효과음 1개 다시 생성' })
        await regenerate.waitFor()
        assert.equal(requests.length, 3)
        await regenerate.evaluate(button => { button.click(); button.click() })
        await expect(panel(2).getByRole('status')).toContainText('생성하고')
        assert.equal(requests.length, 4)
        assert.deepEqual(requests.at(-1), { scene: 2, prompt: '확인 중인 요청', duration_seconds: .29, retry_id: 'confirmed-silence-id' })
        complete(2, 'sfx3')
        await summary(1).click()
        await expect(prompt(1)).toBeEnabled()
        await seconds(1).fill('2.56')
        await generate(1).click()
        await expect(player(1)).toHaveAttribute('src', origin + '/fixture/stone.wav')
        await player(1).evaluate(async audio => { await audio.play() })
        await expect.poll(() => player(1).evaluate(audio => audio.currentTime)).toBeGreaterThan(0)
        assert(Math.abs(await player(1).evaluate(audio => audio.duration) - 2.56) < .001)
        assert.equal(requests.length, 5)
        assert.deepEqual(errors, [])
        console.log('Passed speaking and silent scene forms, lazy reads, exact single POST, immediate decoded 2.56s sound, short 0.29s audition, reload/retry policies, library integration and read-only playback.')
    } finally { await browser.close() }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
