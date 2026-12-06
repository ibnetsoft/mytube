const assert = require('node:assert/strict')
const { chromium } = require('@playwright/test')
const taskId = '11111111-1111-4111-a111-111111111111'

;(async () => {
    const browser = await chromium.launch({ headless: true })
    const page = await browser.newPage({ viewport: { width: 450, height: 950 } })
    const calls = [], errors = []
    let state = 'working', attempt = 1, release, rejectRetry = false
    page.on('pageerror', error => errors.push(error.message))
    const snapshot = () => ({ messages: [], state: ['working', 'queued'].includes(state) ? 'running' : state === 'cancelling' ? 'cancelling' : 'idle', error: '',
        tasks: { [taskId]: { id: taskId, context: { project_id: '22222222-2222-4222-a222-222222222222', project_title: '취소·재시도 테스트', scene_number: 7 },
            state, attempt, created_at: Date.now() / 1000 - 10, updated_at: Date.now() / 1000, detail: '현재 작업 단계', timeline: [] } } })
    try {
        await page.route('**/*', async route => {
            const request = route.request(), url = new URL(request.url())
            if (url.origin !== 'http://127.0.0.1:3003') return route.abort()
            if (!url.pathname.startsWith('/api/chat')) return route.continue()
            if (request.method() === 'POST') {
                const body = request.postDataJSON(); calls.push({ path: url.pathname, body })
                assert.deepEqual(Object.keys(body), ['expected_attempt'])
                if (url.pathname.endsWith('/cancel')) {
                    await new Promise(resolve => { release = resolve })
                    state = 'cancelling'
                } else if (url.pathname.endsWith('/retry')) {
                    if (rejectRetry) return route.fulfill({ status: 409, json: { detail: '현재 실행 상태를 확인해 주세요.' } })
                    await new Promise(resolve => { release = resolve })
                    attempt++; state = 'queued'
                } else assert.fail('Unexpected write: ' + url.pathname)
            }
            return route.fulfill({ json: snapshot() })
        })
        await page.goto('http://127.0.0.1:3003/chat', { waitUntil: 'domcontentloaded' })
        const card = page.locator('[data-task-id="' + taskId + '"]')
        const cancel = card.getByRole('button', { name: '작업 취소', exact: true })
        await cancel.waitFor()
        await page.locator('#message').fill('별도로 작성 중인 메시지')
        await cancel.click()
        assert(await cancel.isDisabled())
        await cancel.dispatchEvent('click')
        assert.equal(calls.length, 1)
        assert.equal(calls[0].body.expected_attempt, 1)
        release()
        await card.getByText('취소 중', { exact: true }).waitFor()
        state = 'cancelled'
        await page.evaluate(() => window.dispatchEvent(new Event('focus')))
        await card.getByText('취소됨', { exact: true }).waitFor()
        assert.equal(await card.getByRole('button', { name: '작업 취소', exact: true }).count(), 0)
        assert.equal(await page.locator('#message').inputValue(), '별도로 작성 중인 메시지')
        state = 'failed'
        await page.evaluate(() => window.dispatchEvent(new Event('focus')))
        const retry = card.getByRole('button', { name: '같은 요청 다시 시도', exact: true })
        await retry.waitFor()
        await retry.click()
        await card.locator('.task-actions button').nth(1).dispatchEvent('click')
        assert.equal(calls.length, 2)
        assert.equal(calls[1].body.expected_attempt, 1)
        release()
        await card.getByText('대기 중', { exact: true }).waitFor()
        assert.match(await card.locator('.task-elapsed').textContent(), /2회차/)
        assert.equal(await page.locator('#message').inputValue(), '별도로 작성 중인 메시지')
        state = 'failed'; rejectRetry = true
        await page.reload()
        await retry.waitFor()
        await retry.click()
        await page.getByText(/현재 실행 상태를 확인해 주세요/).waitFor()
        assert.equal(calls.at(-1).body.expected_attempt, 2)
        assert.equal(await page.locator('#message').inputValue(), '별도로 작성 중인 메시지')
        await page.screenshot({ path: process.env.STD_CHAT_ACTION_SCREENSHOT || 'chat-actions.png' })
        assert.deepEqual(errors, [])
        console.log('PASS: scoped cancel, cancelling/cancelled display, stored-request retry, attempt counter, double-click suppression, reload persistence and preserved composer')
    } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
