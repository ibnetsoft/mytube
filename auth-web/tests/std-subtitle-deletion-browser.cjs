// Run against a local build. All project/API/media requests are isolated fixtures.
const { chromium } = require('@playwright/test')
const assert = require('node:assert/strict')
const path = require('node:path')
const load = require('./load-ts.cjs')
const { preserveSubtitleScenes } = load(path.resolve(__dirname, '../lib/stdSubtitleSceneIntegrity.ts'))
const { subtitleDeletionError } = load(path.resolve(__dirname, '../lib/stdSubtitleDeletion.ts'))
const base = process.env.STD_TEST_BASE || 'http://127.0.0.1:3037'
const id = 'e9233112-f0d7-4b35-91bf-2f892844eb30'
const scenes = [9, 10, 11].map(scene_number => ({ scene_number, scene_text: '원본 대본', image_url: `/fixture/${scene_number}.svg`, duration_seconds: 5 }))
const initialRows = ['앞 씬', '열었나?', '내가 약속 어기는 거 봤어?', '물었다.…', '안 열었어.', '그럼 됐군.', '다음 씬']
  .map((text, index) => ({ id: `row-${index}`, scene_number: index === 0 ? 9 : index === 6 ? 11 : 10,
    text, image_url: `/fixture/${index === 0 ? 9 : index === 6 ? 11 : 10}.svg`, video_url: null,
    voice_id: `voice-${index}`, voice_name: `성우 ${index}`, start_num: index * 3, end_num: index * 3 + 2,
    start_time: String(index * 3), end_time: String(index * 3 + 2) }))
const project = { id, title: 'Subtitle deletion fixture', status: 'in_progress', project_payload: {
  subtitles: initialRows, image_style: 'wuxia_webtoon', structure: { image_style: 'wuxia_webtoon', scenes } } }
let failSave = false
const patches = []
;(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.stack))
  page.on('console', message => { if (message.type() === 'warning' || message.type() === 'error') console.log('browser:', message.text()) })
  await page.addInitScript(() => {
    localStorage.setItem('std_session_token', 'fixture')
    localStorage.setItem('std_current_nav', 'subtitle_vrew')
  })
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url())
    if (url.origin !== base) return route.abort()
    if (url.pathname.startsWith('/fixture/')) return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>' })
    if (!url.pathname.startsWith('/api/')) return route.continue()
    let body = { success: true }
    if (url.pathname.endsWith('/me')) body = { user: { id: 'fixture', email: 'fixture@example.invalid' } }
    else if (url.pathname.endsWith('/projects')) body = { projects: [project] }
    else if (url.pathname === `/api/std/projects/${id}`) {
      if (request.method() === 'PATCH') {
        const patch = request.postDataJSON()
        patches.push(patch)
        if (failSave) return route.fulfill({ status: 503, json: { success: false, error: 'fixture save failure' } })
        const deletionError = subtitleDeletionError(project.project_payload.subtitles, patch.project_payload.subtitles, patch.deleted_subtitle_scene_numbers || [], patch.deleted_subtitle_row_keys)
        if (deletionError) return route.fulfill({ status: 409, json: { success: false, error: deletionError } })
        const deleted = [...new Set([...(project.project_payload.deleted_subtitle_scene_numbers || []), ...(patch.deleted_subtitle_scene_numbers || [])])]
        project.project_payload.subtitles = preserveSubtitleScenes(patch.project_payload.subtitles, project.project_payload.subtitles, scenes, deleted).subtitles
        project.project_payload.deleted_subtitle_scene_numbers = deleted
        body = { success: true, project_partial: true, project: { id, project_payload: {
          subtitles: project.project_payload.subtitles, deleted_subtitle_scene_numbers: deleted, subtitles_saved: true } } }
      } else body = { project, scenes, assets: [] }
    } else if (url.pathname.endsWith('/speaker-coordinates')) body = { count: 0, completed: 0, confirmed: 0, scenes: [] }
    else if (url.pathname.endsWith('/topics')) body = { topics: [] }
    else if (url.pathname.endsWith('/voices')) body = { voices: [] }
    return route.fulfill({ json: body })
  })
  const trash = () => page.getByRole('button', { name: '선택 삭제', exact: true })
  const row = index => page.locator(`[data-subtitle-index="${index}"]`)
  const reload = async () => {
    await page.goto(`${base}/std?tab=subtitle_vrew&projectId=${id}`, { waitUntil: 'domcontentloaded' })
    await row(0).waitFor({ timeout: 30000 })
  }
  const confirmDeletion = async accept => {
    const dialogPromise = page.waitForEvent('dialog')
    const clickPromise = trash().click()
    const dialog = await dialogPromise
    const message = dialog.message()
    await (accept ? dialog.accept() : dialog.dismiss())
    await clickPromise
    return message
  }
  try {
    await reload()
    assert(await trash().isDisabled())
    // Reproduce the dangerous sequence: scene checked, line selected, line toggled off.
    await page.getByLabel('씬 10 선택', { exact: true }).check()
    assert(await trash().isDisabled())
    await row(3).getByRole('button', { name: '3', exact: true }).click()
    assert.equal(await page.getByLabel('씬 10 선택', { exact: true }).isChecked(), false)
    await row(3).getByRole('button', { name: '3', exact: true }).click()
    assert(await trash().isDisabled())
    assert.equal(patches.length, 0)
    await row(3).getByRole('button', { name: '3', exact: true }).click()
    assert.match(await confirmDeletion(false), /선택한 대사·자막 1개만.*\n씬 10: 물었다/s)
    assert.equal(patches.length, 0)
    assert.equal(await page.locator('[data-subtitle-index]').count(), 7)
    const firstSave = page.waitForResponse(response => response.url().endsWith(`/api/std/projects/${id}`) && response.request().method() === 'PATCH')
    await confirmDeletion(true)
    await page.waitForFunction(() => document.querySelectorAll('[data-subtitle-index]').length === 6)
    await firstSave
    assert.deepEqual(project.project_payload.subtitles, initialRows.filter((_, index) => index !== 3))
    await reload()
    assert.equal(await page.locator('[data-subtitle-index]').count(), 6)
    assert.equal(project.project_payload.subtitles.filter(row => row.scene_number === 10).length, 4)

    // A failed deletion of a scene's final line retains its explicit deletion on retry.
    await row(0).getByRole('button', { name: '1', exact: true }).click()
    failSave = true
    await confirmDeletion(true)
    await page.getByText('저장하지 못했습니다.', { exact: false }).waitFor()
    failSave = false
    const retry = page.getByRole('button', { name: '자막 저장', exact: true })
    const retriedSave = page.waitForResponse(response => response.url().endsWith(`/api/std/projects/${id}`) && response.request().method() === 'PATCH')
    await retry.click()
    await retriedSave.catch(async error => { console.log('retry UI:', (await page.locator('body').innerText()).slice(0, 2500)); throw error })
    await page.waitForFunction(() => document.querySelectorAll('[data-subtitle-index]').length === 5)
    // Wait for the intercepted retry, then verify stored metadata instead of a draft.
    await page.waitForTimeout(300)
    assert(patches.at(-1).deleted_subtitle_scene_numbers.includes(9))
    assert(project.project_payload.deleted_subtitle_scene_numbers.includes(9))
    await reload()
    assert.equal(await page.locator('[data-subtitle-index]').count(), 5)

    await page.getByLabel('씬 10 선택', { exact: true }).check()
    assert(await trash().isDisabled())
    await reload()
    assert.deepEqual(project.project_payload.subtitles.map(row => row.id), ['row-1','row-2','row-4','row-5','row-6'])
    assert.equal(await page.locator('[data-subtitle-index]').count(), 5)
    assert.equal(scenes.length, 3)
    assert.deepEqual(errors, [])
    console.log('PASS: scene checkbox cannot authorize deletion; row select/deselect reproduction, cancel, single-line deletion, save/reload, final-line failed-save retry; all unselected lines retained')
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
