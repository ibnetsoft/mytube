const assert = require('node:assert/strict')
const { chromium } = require('@playwright/test')
const { execFileSync } = require('node:child_process')
const base = process.env.STD_CHAT_TEST_URL || 'http://127.0.0.1:3027'
assert(['localhost', '127.0.0.1'].includes(new URL(base).hostname))
const id = 'e9233112-f0d7-4b35-91bf-2f892844eb30', taskId = '11111111-1111-4111-a111-111111111111'
const sceneContext = { project_id: id, project_title: '진행 상황 테스트', scene_number: 2 }
const scenes = [1, 2].map(n => ({ scene_number: n, scene_text: 'Scene ' + n, duration_seconds: 3, image_url: '/fixture/still.svg', metadata: {} }))
const subtitles = scenes.map(({ scene_number: n }) => ({ scene_number: n, text: '대사 ' + n, start_num: (n - 1) * 3, end_num: n * 3, start_time: (n - 1) * 3, end_time: n * 3 }))
const project = { id, title: sceneContext.project_title, scene_ae_editing: true, status: 'in_progress', project_payload: { subtitles, structure: { image_style: 'korean_webtoon', scenes } } }

;(async () => {
    const ffmpeg = execFileSync('python', ['-c', 'import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())'], { encoding: 'utf8' }).trim()
    const mp4 = execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=24', '-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'])
    const browser = await chromium.launch({ headless: true })
    const context = await browser.newContext({ viewport: { width: 1500, height: 1000 } })
    let phase = 'queued', reads = 0
    const errors = []
    context.on('page', page => page.on('pageerror', error => errors.push(error.message)))
    const page = await context.newPage()
    try {
        await context.addInitScript(() => { try { localStorage.setItem('std_session_token', 'fixture'); localStorage.setItem('std_current_nav', 'subtitle_vrew') } catch {} })
        await context.route('**/*', async route => {
            const url = new URL(route.request().url())
            if (url.origin === 'http://127.0.0.1:3003') {
                if (url.pathname.includes('/media')) return route.fulfill({ contentType: 'video/mp4', body: mp4 })
                if (url.pathname !== '/api/chat') return route.continue()
                reads++
                const task = { id: taskId, context: sceneContext, state: phase, detail: '확인된 단계: ' + phase, created_at: Date.now() / 1000 - 20, updated_at: Date.now() / 1000,
                    timeline: [{ state: 'queued', detail: '씬 지시 저장 완료', at: Date.now() / 1000 - 20 }], reply: phase === 'awaiting_result' ? '응답 도착' : '' }
                if (phase === 'completed') task.result = { kind: 'video', asset_id: 'fixture', sha256: 'a'.repeat(64), review_notes: '테스트 출력 검수 기록' }
                return route.fulfill({ json: { state: ['queued', 'working'].includes(phase) ? 'running' : 'idle', error: '', messages: [{ role: 'user', text: '씬을 수정해 줘', context: sceneContext, mode: 'scene_edit', request_id: taskId }], tasks: { [taskId]: task } } })
            }
            if (url.origin !== base) return route.abort()
            if (url.pathname === '/fixture/still.svg') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"/>' })
            if (!url.pathname.startsWith('/api/')) return route.continue()
            let json = { success: true }
            if (url.pathname.endsWith('/me')) json = { user: { id: 'fixture', email: 'fixture@example.invalid' } }
            else if (url.pathname.endsWith('/projects')) json = { projects: [project] }
            else if (url.pathname === '/api/std/projects/' + id) json = { project, scenes, assets: [] }
            else if (url.pathname.endsWith('/scene-ae')) json = { scenes: {}, drafts: {} }
            else if (url.pathname.endsWith('/speaker-coordinates')) json = { count: 0, completed: 0, confirmed: 0, scenes: [] }
            else if (url.pathname.endsWith('/voices')) json = { voices: [] }
            else if (url.pathname.endsWith('/topics')) json = { topics: [] }
            return route.fulfill({ json })
        })
        await page.goto(base + '/std?tab=subtitle_vrew&projectId=' + id, { waitUntil: 'domcontentloaded' })
        await page.getByRole('button', { name: 'AI채팅', exact: true }).waitFor({ timeout: 60000 })
        const pending = context.waitForEvent('page')
        await page.getByRole('button', { name: 'AI채팅', exact: true }).click()
        const popup = await pending
        await popup.waitForURL(/127\.0\.0\.1:3003\/chat/)
        await popup.setViewportSize({ width: 450, height: 950 })
        const card = popup.locator('[data-task-id="' + taskId + '"]')
        await card.getByText('대기 중', { exact: true }).waitFor()
        for (const [next, label] of [['working', '수정 작업 중'], ['awaiting_result', '응답 도착 · 결과 확인 대기'], ['reviewing', '결과 확인 중'], ['completed', '결과 등록 확인']]) {
            phase = next
            await popup.evaluate(() => window.dispatchEvent(new Event('focus')))
            await card.getByText(label, { exact: true }).waitFor({ timeout: 10000 })
            if (phase !== 'completed') assert.equal(await card.locator('video').count(), 0)
        }
        const video = card.locator('video')
        await video.evaluate(async element => { element.dataset.preserved = 'yes'; await element.play() })
        await popup.waitForFunction(() => document.querySelector('.task-card video')?.readyState >= 2)
        const before = reads
        await popup.evaluate(() => window.dispatchEvent(new Event('focus')))
        await popup.waitForTimeout(300)
        assert(reads > before)
        assert.equal(await video.getAttribute('data-preserved'), 'yes', 'Polling must preserve the playing video element')
        await card.locator('a[href^="' + base + '"]').waitFor()
        const linked = context.waitForEvent('page')
        await card.getByRole('link', { name: '씬 편집기 열기' }).click()
        const editor = await linked
        await editor.waitForURL(new RegExp('projectId=' + id + '.*scene=2'), { waitUntil: 'domcontentloaded' })
        await editor.locator('[data-subtitle-index="1"]').waitFor()
        await editor.waitForFunction(() => document.querySelector('[data-subtitle-index="1"]')?.className.includes('border-cyan-400'))
        assert.equal((await page.url()).includes('scene=2'), false, 'Opening the result must preserve the existing editor')
        phase = 'result_failed'
        await popup.evaluate(() => window.dispatchEvent(new Event('focus')))
        await card.getByText('결과 확인 필요', { exact: true }).waitFor()
        assert.equal(await video.isVisible(), false)
        await popup.screenshot({ path: process.env.STD_CHAT_TASK_SCREENSHOT || 'chat-task-progress.png' })
        assert.deepEqual(errors, [])
        console.log('PASS: live task phases, no premature completion, playback preserved on polling, exact scene link, current editor preserved, failed result hidden')
    } catch(error) { console.error({pageErrors:errors, mainUrl:page.url()}); throw error } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
