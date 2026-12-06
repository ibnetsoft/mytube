const assert = require('node:assert/strict')
const { chromium } = require('@playwright/test')
const baseURL = process.env.STD_CHAT_TEST_URL || 'http://127.0.0.1:3027'
assert(['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname), 'Use a local fixture server')

;(async () => {
    const browser = await chromium.launch({ headless: true })
    const context = await browser.newContext({ viewport: { width: 1500, height: 960 } })
    const page = await context.newPage(), errors = [], sends = []
    let data = { messages: [], state: 'idle', error: '' }
    context.on('page', p => p.on('pageerror', error => errors.push(error.message)))
    page.on('pageerror', error => errors.push(error.message))
    try {
        await page.addInitScript(() => {
            localStorage.setItem('std_session_token', 'fixture')
            localStorage.setItem('std_current_nav', 'topics')
            const open = window.open
            window.open = (...args) => { window.testPopupFeatures = args[2]; return open(...args) }
        })
        await context.route('**/*', async route => {
            const url = new URL(route.request().url())
            if (url.origin !== new URL(baseURL).origin && url.origin !== 'http://127.0.0.1:3003') return route.abort()
            if (url.origin === 'http://127.0.0.1:3003') {
                if (url.pathname === '/api/chat') {
                    if (route.request().method() === 'POST') {
                        const body = route.request().postDataJSON(); sends.push(body)
                        data = { messages: [...data.messages, { role: 'user', text: body.message }, { role: 'assistant', text: '테스트 답변입니다.' }], state: 'idle', error: '' }
                    }
                    return route.fulfill({ json: data })
                }
                return route.continue()
            }
            if (url.pathname.startsWith('/api/')) {
                let json = { success: true, projects: [], topics: [], voices: [], categories: [] }
                if (url.pathname.endsWith('/me')) json = { success: true, user: { id: 'fixture', email: 'fixture@example.invalid', full_name: 'fixture', membership: 'std' } }
                return route.fulfill({ json })
            }
            return route.continue()
        })
        await page.goto(`${baseURL}/std?tab=topics`, { waitUntil: 'domcontentloaded' })
        const button = () => page.getByRole('button', { name: 'AI채팅', exact: true })
        await button().waitFor({ state: 'visible', timeout: 90000 })
        const footer = button().locator('..')
        assert.match(await footer.textContent(), /연결됨/)
        const box = await button().boundingBox(), statusBox = await footer.locator('span').nth(1).boundingBox()
        assert(box.x > statusBox.x && Math.abs((box.y + box.height / 2) - (statusBox.y + statusBox.height / 2)) < 3)
        const pending = context.waitForEvent('page')
        await button().click()
        let popup = await pending
        await popup.waitForURL(/http:\/\/127\.0\.0\.1:3003\/chat/)
        await popup.getByText('무엇을 도와드릴까요?', { exact: true }).waitFor()
        assert.match(await page.evaluate(() => window.testPopupFeatures), /width=450/)
        await popup.setViewportSize({ width: 450, height: 900 })
        assert.equal(await popup.evaluate(() => window.opener), null)
        assert.equal(await popup.locator('#send').isDisabled(), true)
        const input = popup.getByRole('textbox', { name: '메시지', exact: true })
        await input.fill('질문입니다')
        await input.press('Shift+Enter')
        assert.equal(sends.length, 0)
        await input.press('Enter')
        await popup.getByText('테스트 답변입니다.', { exact: true }).waitFor({ timeout: 15000 })
        assert.equal(sends.length, 1)
        await input.fill('보관할 입력')
        await button().click()
        assert.equal(context.pages().length, 2, 'Repeated click reuses the popup')
        await page.screenshot({ path: process.env.STD_CHAT_SCREENSHOT || 'std-ai-chat-desktop.png' })
        await popup.screenshot({ path: process.env.STD_CHAT_POPUP_SCREENSHOT || 'std-ai-chat-popup.png' })
        await popup.close()
        await page.setViewportSize({ width: 1100, height: 800 })
        const pending2 = context.waitForEvent('page')
        await button().click(); popup = await pending2
        await popup.waitForURL(/http:\/\/127\.0\.0\.1:3003\/chat/)
        assert.match(await page.evaluate(() => window.testPopupFeatures), /width=430/)
        assert.equal(await popup.locator('#message').inputValue(), '보관할 입력')
        await popup.close()
        await page.setViewportSize({ width: 390, height: 844 })
        await page.getByRole('button', { name: '메뉴 열기', exact: true }).click()
        await button().waitFor({ state: 'visible' })
        assert.deepEqual(errors, [])
        console.log('PASS: footer placement, popup opening, 450/430px sizing, local worker UI, reply, Enter/Shift+Enter, reuse, preserved draft, mobile menu')
    } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
