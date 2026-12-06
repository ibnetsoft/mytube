const assert = require('node:assert/strict')
const { chromium } = require('@playwright/test')
const base = process.env.STD_CHAT_TEST_URL || 'http://127.0.0.1:3038'
assert(['localhost', '127.0.0.1'].includes(new URL(base).hostname))
const id = 'e9233112-f0d7-4b35-91bf-2f892844eb30', api = '/api/std/projects/' + id
const revision = '11111111-1111-4111-a111-111111111111'
const scenes = [1, 2].map(number => ({ scene_number: number, scene_text: 'Fixture scene ' + number, image_url: '/fixture/still.svg', duration_seconds: 3, metadata: {} }))
const subtitles = scenes.map(({ scene_number: number }) => ({ scene_number: number, text: '장면 대사 ' + number, start_num: (number - 1) * 3, end_num: number * 3, start_time: (number - 1) * 3, end_time: number * 3 }))
const project = { id, title: '문맥 연결 테스트', status: 'in_progress', scene_ae_editing: true, project_payload: { subtitles, subtitles_saved: true, structure: { image_style: 'korean_webtoon', scenes } } }

;(async () => {
    const browser = await chromium.launch({ headless: true })
    const context = await browser.newContext({ viewport: { width: 1500, height: 1000 } })
    const page = await context.newPage(), writes = [], sends = [], errors = []
    let drafts = { 1: { direction: '기존 저장 지시', revision } }, local = { state: 'idle', error: '', messages: [], tasks: {}, actions: [], worker_online:true }, failSend = false, conflict = false
    context.on('page', p => p.on('pageerror', error => errors.push(error.message)))
    page.on('pageerror', error => errors.push(error.message))
    try {
        await page.addInitScript(() => { localStorage.setItem('std_session_token', 'fixture-secret'); localStorage.setItem('std_current_nav', 'subtitle_vrew') })
        await context.route('**/*', async route => {
            const request = route.request(), url = new URL(request.url())
            if (url.origin === base && url.pathname === '/api/std/ai-chat') {
                if (request.method() === 'POST') {
                    const body = request.postDataJSON(); sends.push(body)
                    assert(!JSON.stringify(body).includes('fixture-secret'))
                    if (failSend) { failSend = false; return route.fulfill({ status: 503, json: {} }) }
                    local.messages.push({ seq: local.messages.length + 1, role: 'user', text: body.message, context: body.context, mode: body.mode }, { seq: local.messages.length + 2, role: 'assistant', text: '요청을 확인했습니다.' })
                }
                return route.fulfill({ json: local })
            }
            if (url.origin !== base) return route.abort()
            if (url.pathname === '/fixture/still.svg') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"/>' })
            if (!url.pathname.startsWith('/api/')) return route.continue()
            let body = { success: true }
            if (url.pathname.endsWith('/me')) body = { user: { id: 'fixture', email: 'fixture@example.invalid' } }
            else if (url.pathname.endsWith('/projects')) body = { projects: [project] }
            else if (url.pathname === api) body = { project, scenes, assets: [] }
            else if (url.pathname === api + '/scene-ae') {
                if (request.method() === 'PUT') {
                    const edit = request.postDataJSON().edits[0]; writes.push(edit)
                    if (conflict) return route.fulfill({ status: 409, json: { error: '웹 편집 버전 충돌 테스트' } })
                    drafts[edit.scene] = { ...edit, revision: '22222222-2222-4222-a222-222222222222' }
                }
                body = { scenes: {}, drafts }
            } else if (url.pathname.endsWith('/speaker-coordinates')) body = { count: 0, completed: 0, scenes: [] }
            else if (url.pathname.endsWith('/topics')) body = { topics: [] }
            else if (url.pathname.endsWith('/voices')) body = { voices: [] }
            return route.fulfill({ json: body })
        })
        await page.goto(base + '/std?tab=subtitle_vrew&projectId=' + id, { waitUntil: 'domcontentloaded', timeout: 90000 })
        await page.getByText(/^연결됨 /).waitFor({timeout:60000})
        await page.getByRole('button', { name: 'AI채팅', exact: true }).waitFor({ timeout: 60000 })
        const pending = context.waitForEvent('page')
        await page.getByRole('button', { name: 'AI채팅', exact: true }).click()
        const popup = await pending
        await popup.waitForURL(base + '/std/ai-chat#**')
        await popup.getByText('문맥 연결 테스트 · 씬 1', { exact: true }).waitFor({ timeout: 15000 })
        const input = popup.getByRole('textbox', {name:'메시지',exact:true})
        await input.fill('현재 씬을 알려줘')
        await input.press('Enter')
        await popup.getByText('요청을 확인했습니다.', { exact: true }).waitFor()
        assert.equal(sends[0].context.project_id, id)
        assert.equal(sends[0].context.scene_number, 1)
        assert.equal(writes.length, 0, 'Question mode must not write')
        await page.locator('summary').filter({ hasText: 'AE 연출 지침' }).first().click()
        const field = page.getByRole('textbox', { name: '씬 1 AE 지침', exact: true })
        await field.fill('웹에서 작성한 지시')
        await input.fill('손끝 동작만 수정해 줘')
        failSend = true
        await popup.getByRole('button', {name:'씬 수정 요청',exact:true}).click()
        await popup.getByRole('alert').filter({hasText:'입력 내용은 보관했습니다.'}).waitFor()
        assert.equal(writes.length, 1)
        assert.equal(writes[0].scene, 1)
        assert.equal(writes[0].draft_revision, revision)
        assert.match(writes[0].direction, /^웹에서 작성한 지시/)
        assert.match(writes[0].direction, /손끝 동작만 수정해 줘/)
        assert.equal(await field.inputValue(), writes[0].direction)
        await popup.getByRole('button', {name:'씬 수정 요청',exact:true}).click()
        await input.waitFor({ state: 'visible' })
        await popup.waitForFunction(() => document.getElementById('cloud-chat-message').value === '')
        assert.equal(writes.length, 1, 'Retry must reuse the saved receipt')
        assert.equal(sends.at(-1).receipt.stage, 'direction_saved')
        assert.equal(sends.at(-1).context.scene_number, 1)
        await page.locator('[data-subtitle-index="1"]').click()
        await popup.getByText('문맥 연결 테스트 · 씬 2', { exact: true }).waitFor({ timeout: 10000 })
        conflict = true
        await input.fill('두 번째 씬 수정')
        const sent = sends.length
        await popup.getByRole('button', {name:'씬 수정 요청',exact:true}).click()
        await popup.getByText(/웹 편집 버전 충돌 테스트/).waitFor()
        assert.equal(sends.length, sent, 'Version conflict must not dispatch Codex work')
        assert.equal(await input.inputValue(), '두 번째 씬 수정')
        await popup.screenshot({ path: process.env.STD_CHAT_CONTEXT_SCREENSHOT || 'chat-context.png' })
        assert.deepEqual(errors, [])
        console.log('PASS: live project/scene context, question without writes, unsaved web edits preserved, versioned save/readback, retry without duplicate save, scene switching and conflict rejection')
    } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
