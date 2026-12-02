const { chromium } = require('@playwright/test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')

const base = process.env.STD_TEST_ORIGIN || 'http://127.0.0.1:3029'
const projectId = 'e9233112-f0d7-4b35-91bf-2f892844eb30'
const path = '/api/std/projects/' + projectId
const clipId = 'bd944adc-ab60-4e76-aca0-82f0d6cd46dd'
const draftRevision = '11c77d33-499e-4e03-919e-9a6041aa22f0'
const effect = { kind: 'direction', id: 'impact_shake', label: '충격 흔들림', x: .5, y: .5, at: .99, note: '' }
const scenes = [1, 2].map(n => ({
    scene_number: n, image_url: '/fixture/still.svg', duration_seconds: 3,
    source_image_sha256: String(n).repeat(64), gcs_bucket: 'fixture', gcs_path: n + '.png',
    metadata: { scene_effect_directions: n === 2 ? [effect] : [] },
}))
const rows = scenes.map(({ scene_number: n }) => ({ scene_number: n, text: '대사 ' + n, start_num: n === 1 ? 0 : 2.65, end_num: n === 1 ? 2 : 3, start_time: n === 1 ? 0 : 2.65, end_time: n === 1 ? 2 : 3 }))
const audio = { id: 'fixture-audio', asset_type: 'audio', status: 'assigned', metadata: {
    sha256: 'a'.repeat(64), scene_timing_starts: [0, 2.586], duration_seconds: 3.15,
    subtitle_timeline: rows.map(row => ({ ...row, start: row.start_num, end: row.end_num })),
} }
const project = { id: projectId, title: 'AE 요청 테스트', status: 'in_progress', project_payload: { subtitles: rows, structure: { image_style: 'wuxia_webtoon', scenes } } }

;(async () => {
    const mp4 = execFileSync(require('ffmpeg-static'), ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i',
        'color=c=red:s=160x90:r=24', '-t', '3', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'])
    const browser = await chromium.launch({ channel: 'chrome', headless: true })
    const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
    let drafts = {}, jobs = {}, published = false
    let ordinary = false, rejectSetting = false
    const ordinaryScenes = [...scenes, { scene_number: 102, duration_seconds: 2, image_url: '/fixture/last.svg', metadata: {} }]
    const ordinaryProject = { ...project, title: '판타지 웹툰 테스트', scene_ae_editing: false, project_payload: {
        subtitles: rows, subtitles_saved: true, render_settings:{ subtitles_enabled: true },
        structure: { image_style: 'korean_webtoon', required_video_scene_count: 0, scenes: ordinaryScenes },
    } }
    const writes = [], effectWrites = [], errors = []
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
        else if (url.pathname.endsWith('/projects')) body = { projects: [ordinary ? ordinaryProject : project] }
        else if (url.pathname === path) body = { project: ordinary ? ordinaryProject : project, scenes: ordinary ? ordinaryScenes : scenes, assets: [audio] }
        else if (url.pathname === path + '/scene-ae-settings') {
            assert.equal(request.method(), 'PATCH')
            if (rejectSetting) return route.fulfill({ status: 409, json: { error: '테스트 저장 실패' } })
            const edit = request.postDataJSON()
            assert.deepEqual(Object.keys(edit), ['enabled'])
            ordinaryProject.scene_ae_editing = edit.enabled
            body = { success: true, enabled: edit.enabled }
        }
        else if (url.pathname.endsWith('/speaker-coordinates')) body = { count: 0, completed: 0, confirmed: 0, scenes: [] }
        else if (url.pathname.endsWith('/topics')) body = { topics: [] }
        else if (url.pathname.endsWith('/voices')) body = { voices: [] }
        else if (url.pathname === path + '/scene-effects' && request.method() === 'PATCH') {
            const edit = request.postDataJSON()
            effectWrites.push(edit)
            for (const n of edit.scene_numbers) {
                const metadata = scenes[n - 1].metadata
                metadata.scene_effect_directions = [...metadata.scene_effect_directions.filter(d => d.id !== edit.choice.id), edit.choice]
            }
            body = { success: true, scenes: edit.scene_numbers.map(n => ({ scene_number: n, ...scenes[n - 1].metadata })) }
        }
        else if (url.pathname === path + '/scene-ae') {
            if (url.searchParams.has('clip')) {
                assert.equal(url.searchParams.get('clip'), clipId)
                body = { url: base + '/fixture/ready.mp4' }
            } else if (request.method() === 'GET') {
                if (published) jobs[1] = { created_at: '2026-11-30T01:00:00Z', effects: [], notes: [], ...jobs[1], id: clipId, clip: clipId, state: 'ready' }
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
                        direction: drafts[scene]?.direction ?? null,
                        scene_effect_directions: (ordinary ? ordinaryScenes : scenes).find(s => s.scene_number === scene)?.metadata.scene_effect_directions ?? [],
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

        const dialog = page.getByRole('dialog'), save = dialog.getByRole('button', { name: '작업 지시 저장' })
        const seconds = dialog.getByRole('spinbutton', { name: '지속시간 (초)' })
        const editDirection = (n, label) => page.getByLabel('씬 ' + n + ' AE 연출 지시').getByRole('button', { name: label + ' 지시 편집' })
        const editShake = n => editDirection(n, '충격 흔들림')
        const chooseDirection = async (family, group, label) => {
            await page.getByRole('button', { name: '효과', exact: true }).click()
            await dialog.getByRole('button', { name: new RegExp('^' + family) }).click()
            await dialog.getByRole('button', { name: group, exact: true }).click()
            await dialog.getByRole('button', { name: new RegExp('^' + label) }).click()
        }
        const chooseShake = () => chooseDirection('시각 효과', '충격·액션', '충격 흔들림')
        await editShake(2).click()
        assert.equal(await seconds.inputValue(), '0.25')
        await dialog.getByLabel('세부 지시').fill('전체 화면')
        await save.click()
        await dialog.waitFor({ state: 'detached' })
        assert.equal(effectWrites[0].choice.at, .99)
        assert.equal(Object.hasOwn(effectWrites[0].choice, 'duration_seconds'), false)

        const target = n => page.getByLabel('씬 ' + n + ' 선택', { exact: true })
        await target(1).check()
        await target(2).check()
        await chooseShake()
        await dialog.getByLabel('시작 지점').fill('29')
        await seconds.fill('0.60')
        await dialog.getByText(/2번 씬에서 최대/).waitFor()
        assert(await save.isDisabled())
        await dialog.getByRole('button', { name: '연출 팝업 닫기' }).click()
        await target(2).uncheck()
        await chooseShake()
        await dialog.getByLabel('시작 지점').fill('29')
        await seconds.fill('')
        assert(await save.isDisabled())
        await seconds.fill('0.09')
        assert(await save.isDisabled())
        await seconds.fill('0.60')
        await dialog.getByText('적용 구간 0.75초 ~ 1.33초 · 14프레임 (24fps)').waitFor()
        await save.click()
        await dialog.waitFor({ state: 'detached' })
        assert.equal(effectWrites[1].choice.duration_seconds, .6)
        assert.deepEqual(effectWrites[1].scene_numbers, [1])
        assert.equal(effectWrites[1].choice.at, .29)
        await page.reload({ waitUntil: 'domcontentloaded' })
        assert.match(await editShake(1).textContent(), /0\.60초/)
        await editShake(1).click()
        assert.equal(await seconds.inputValue(), '0.6')
        await dialog.getByRole('button', { name: '연출 팝업 닫기' }).click()

        const auto = dialog.getByRole('radio', { name: '자동', exact: true })
        const manual = dialog.getByRole('radio', { name: '직접 입력' })
        const apply = async () => {
            await save.click()
            await dialog.waitFor({ state: 'detached' })
            return effectWrites.at(-1)
        }
        await target(1).check()
        await target(2).check()
        await chooseDirection('시각 효과', '빛·기운', '국소 발광')
        await dialog.getByLabel('시작 지점').fill('29')
        assert(await auto.isChecked())
        await manual.check()
        await seconds.fill('0.60')
        await dialog.getByText(/2번 씬에서 최대/).waitFor()
        assert(await save.isDisabled())
        await seconds.fill('0.20')
        const batch = await apply()
        assert.deepEqual([...batch.scene_numbers].sort(), [1, 2])
        assert.equal(batch.choice.id, 'local_glow')
        assert.equal(batch.choice.duration_seconds, .2)
        await page.reload({ waitUntil: 'domcontentloaded' })
        assert.match(await editDirection(1, '국소 발광').textContent(), /0\.20초/)
        await editDirection(1, '국소 발광').click()
        assert(await manual.isChecked())
        assert.equal(await seconds.inputValue(), '0.2')
        await auto.check()
        assert.equal(await seconds.count(), 0)
        const reverted = await apply()
        assert.equal(Object.hasOwn(reverted.choice, 'duration_seconds'), false)
        assert.deepEqual(reverted.scene_numbers, [1])
        assert.match(await editDirection(2, '국소 발광').textContent(), /0\.20초/)
        await editDirection(1, '국소 발광').click()
        assert(await auto.isChecked())
        await dialog.getByRole('button', { name: '연출 팝업 닫기' }).click()

        await target(1).check()
        await target(2).uncheck()
        for (const [family, group, label, id] of [
            ['화면 안 움직임', '환경·레이어', '깃발 흔들림', 'flag_motion'],
            ['카메라 이동', '강조 연출 지시', '순간 줌인', 'punch_in'],
        ]) {
            await chooseDirection(family, group, label)
            assert(await auto.isChecked())
            await manual.check()
            await seconds.fill('0.50')
            await dialog.getByText('적용 구간 0.00초 ~ 0.50초 · 12프레임 (24fps)').waitFor()
            const { choice } = await apply()
            assert.equal(choice.id, id)
            assert.equal(choice.duration_seconds, .5)
        }
        await chooseDirection('화면 전환', '장면 연결 지시', '형태·빛 연결 디졸브')
        await dialog.getByLabel('시작 지점').fill('80')
        await manual.check()
        assert.equal(await dialog.getByLabel('시작 지점').count(), 0)
        await dialog.getByText('전환 종료 지점 · 씬 끝').waitFor()
        await seconds.fill('0.60')
        await dialog.getByText('적용 구간 2.00초 ~ 2.58초 · 14프레임 (24fps)').waitFor()
        const transition = await apply()
        assert.equal(transition.choice.id, 'match_dissolve')
        assert.equal(transition.choice.duration_seconds, .6)
        await editDirection(1, '형태·빛 연결 디졸브').click()
        await auto.check()
        assert.equal(await dialog.getByLabel('시작 지점').inputValue(), '80')
        await dialog.getByRole('button', { name: '연출 팝업 닫기' }).click()
        // A still with explicitly selected native camera uses the sampled timeline's extra final frame.
        scenes[0].metadata.picker_camera_selected = true
        await page.reload({ waitUntil: 'domcontentloaded' })
        await editDirection(1, '형태·빛 연결 디졸브').click()
        assert(await manual.isChecked())
        await dialog.getByText('적용 구간 2.04초 ~ 2.63초 · 14프레임 (24fps)').waitFor()
        await dialog.getByRole('button', { name: '연출 팝업 닫기' }).click()
        assert.deepEqual(writes.map(item => item.method), ['PUT', 'POST'])
        ordinary = true
        drafts = {}; jobs = {}
        await page.reload({ waitUntil: 'domcontentloaded' })
        const toggle = page.getByRole('switch', { name: '씬별 AE 편집', exact: true })
        await toggle.waitFor()
        assert(!await toggle.isChecked())
        assert.equal(await ae.count(), 0)
        const last = page.getByLabel('씬 102 선택', { exact: true })
        const originalSceneCount = await last.count()
        rejectSetting = true
        await toggle.click()
        await page.getByRole('alert').filter({ hasText: '테스트 저장 실패' }).waitFor()
        assert(!await toggle.isChecked())
        rejectSetting = false
        await toggle.click()
        await ae.waitFor()
        await page.reload({ waitUntil: 'domcontentloaded' })
        await ae.waitFor()
        assert(await toggle.isChecked())
        assert(await page.locator('.std-subtitle-controls').isVisible())
        assert.equal(await page.getByLabel('씬 1 이미지 모션', { exact: true }).inputValue(), 'none')
        // Scene 102 has neither a subtitle nor native wuxia state artwork.
        await last.waitFor()
        assert(await page.getByLabel('씬 102 이미지 교체', { exact:true }).isEnabled())
        await page.getByRole('button', { name: '씬 102 영상 클립 업로드' }).click()
        await page.getByLabel('씬 영상 파일', { exact: true }).waitFor()
        await page.getByRole('button', { name: '클립 편집 닫기', exact: true }).click()
        await page.locator('summary').filter({ hasText: 'AE 연출 지침' }).last().click()
        await page.getByRole('textbox', { name: '씬 102 AE 지침', exact:true }).fill('문이 열리는 순간')
        await page.getByRole('button', { name: '포인트 자막 추가', exact:true }).waitFor()
        await toggle.click()
        await ae.waitFor({ state: 'detached' })
        assert.equal(await last.count(), originalSceneCount)
        assert(await page.locator('.std-subtitle-controls').isVisible())
        await toggle.click()
        await page.locator('summary').filter({ hasText: 'AE 연출 지침' }).last().click()
        assert.equal(await page.getByRole('textbox', { name: '씬 102 AE 지침', exact:true }).inputValue(), '문이 열리는 순간')
        await page.getByRole('button', { name: '이 씬 AE 작업 요청', exact: true }).last().click()
        await page.getByText('AE 작업 요청 · 씬 102', { exact: true }).waitFor()
        assert.deepEqual(writes.at(-1).edits.map(x => x.scene), [102])
        // Published scene 1 previews on the standard artwork without requiring a wuxia package.
        await page.reload({ waitUntil: 'domcontentloaded' })
        await result.waitFor()
        assert.equal(await result.getAttribute('src'), base + '/fixture/ready.mp4')
        assert.equal(ordinaryProject.project_payload.structure.image_style, 'korean_webtoon')
        assert.deepEqual(ordinaryProject.project_payload.subtitles, rows)
        assert.deepEqual(errors, [])
        console.log('Passed native and project-selected scene editors, including opt-in persistence, optional media on unvoiced cuts, existing subtitles, draft/AE requests, clip playback and all four timed direction families.')
    } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
