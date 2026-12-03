const { chromium, expect } = require('@playwright/test')
const assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path')
const base = process.env.STD_TEST_ORIGIN || 'http://127.0.0.1:3032'
const id = 'e9233112-f0d7-4b35-91bf-2f892844eb30'
const endpoint = '/api/std/projects/' + id
const scenes = [1,2].map(scene_number => ({ scene_number, scene_text: '장면 설명', image_url: '/fixture/still.svg',
    duration_seconds: 3, source_image_sha256: String(scene_number).repeat(64), metadata: {} }))
const rows = scenes.flatMap((s,index) => [0,1,2].map(turn => ({ id: 'line-' + index + '-' + turn, scene_number: s.scene_number, text: s.scene_text + turn,
    dialogue_override: true, dialogue_kind: 'dialogue', dialogue_speaker: '도겸',
    voice_id: 'google_kr', start_num: index * 3 + turn, end_num: index * 3 + turn + 1, start_time: index * 3 + turn, end_time: index * 3 + turn + 1 })))
const settings = { subtitle_font_family: 'GmarketSansBold', subtitle_font_size: '5.4', subtitle_text_color: '#ffffff',
    subtitle_stroke_width: '0', subtitle_bg_enabled: 1, motion: { version: 1, enabled: false, aspect: '16:9', fps: 24, scenes: {} } }
const project = { id, title: '포인트자막 도구 연결 테스트', status: 'in_progress', project_payload: {
    script: '장면 설명', subtitles: rows, subtitles_saved: true, render_settings: settings,
    structure: { image_style: 'wuxia_webtoon', scenes } }, progress_payload: {} }
;(async () => {
    const browser = await chromium.launch({channel:'chrome',headless:true})
    const page = await browser.newPage({viewport:{width:1500,height:1050}})
    const errors = [], writes = []; let drafts = {}, revision = 0
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(() => { localStorage.setItem('std_session_token','fixture');localStorage.setItem('std_current_nav','subtitle_vrew') })
    await page.route('**/*', async route => {
        const request = route.request(), url = new URL(request.url())
        if (url.origin !== base) return route.abort()
        if (url.pathname.startsWith('/fixture/')) return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#334455"/></svg>'})
        if (!url.pathname.startsWith('/api/')) return route.continue()
        let body = {success:true}
        if (url.pathname.endsWith('/me')) body = {user:{id:'fixture',email:'fixture@example.invalid'}}
        else if (url.pathname.endsWith('/projects')) body = {projects:[project]}
        else if (url.pathname === endpoint) {
            if (request.method() === 'PATCH') {
                const patch=request.postDataJSON(); writes.push({method:'PATCH',patch})
                Object.assign(project.project_payload, patch.project_payload)
            }
            body={success:true,project,scenes,assets:[]}
        } else if (url.pathname === endpoint + '/scene-ae') {
            if (request.method() === 'PUT') {
                const patch=request.postDataJSON();writes.push({method:'PUT',patch})
                for(const edit of patch.edits) drafts[edit.scene]={...edit,revision:'saved-'+(++revision)}
            }
            body={scenes:{},drafts}
        } else if (url.pathname.endsWith('/topics')) body={topics:[]}
        else if (url.pathname.endsWith('/voices')) body={voices:[]}
        else if (url.pathname.endsWith('/speaker-coordinates')) body={count:0,completed:0,confirmed:0,scenes:[]}
        return route.fulfill({json:body})
    })
    try {
        await page.goto(base+'/std?tab=subtitle_vrew&projectId='+id,{waitUntil:'domcontentloaded',timeout:90000})
        const toolbar=page.getByRole('region',{name:'자막·성우 스타일'})
        await toolbar.waitFor({timeout:20000}).catch(async error => { console.error('BROWSER DIAGNOSTIC', await page.locator('body').innerText(), errors); throw error })
        const tools = page.getByRole('group',{name:'씬 1 연출 도구',exact:true})
        const captions = tools.getByRole('button',{name:'포인트 자막 추가',exact:true})
        const bubbleToggle = tools.getByRole('button',{name:'말풍선 · 대사 선택',exact:true})
        const whipToggle = tools.getByRole('button',{name:'빠른 화면 이동',exact:true})
        const labels = await tools.getByRole('button').allTextContents()
        assert(labels.findIndex(s=>s.includes('눈 깜빡임')) < labels.findIndex(s=>s.includes('효과 글자 추가')))
        assert(labels.findIndex(s=>s.includes('효과 글자 추가')) < labels.findIndex(s=>s.includes('포인트 자막 추가')))
        assert(labels.findIndex(s=>s.includes('포인트 자막 추가')) < labels.findIndex(s=>s.includes('빠른 화면 이동')))
        assert(labels.findIndex(s=>s.includes('빠른 화면 이동')) < labels.findIndex(s=>s.includes('말풍선 · 대사 선택')))
        await expect(page.getByRole('textbox',{name:'씬 1 AE 지침',exact:true})).not.toBeVisible()
        await page.locator('summary').filter({hasText:'AE 연출 지침'}).first().click()
        await expect(page.getByRole('textbox',{name:'씬 1 AE 지침',exact:true})).toBeVisible()
        await expect(page.getByRole('region',{name:'대사별 말풍선'})).toHaveCount(0)
        await expect(page.getByRole('region',{name:'빠른 화면 이동',exact:true})).toHaveCount(0)
        await expect(page.getByRole('region',{name:'효과 글자',exact:true})).toHaveCount(0)
        await page.locator('summary').filter({hasText:'AE 연출 지침'}).first().click()
        await whipToggle.click()
        await expect(whipToggle).toHaveAttribute('aria-expanded','true')
        await expect(page.getByRole('region',{name:'빠른 화면 이동',exact:true})).toBeVisible()
        await expect(page.getByRole('textbox',{name:'씬 1 AE 지침',exact:true})).not.toBeVisible()
        await whipToggle.click()
        await expect(whipToggle).toHaveAttribute('aria-expanded','false')
        await captions.click()
        const form=page.getByRole('region',{name:'포인트 자막 편집'}).first()
        await form.getByRole('textbox',{name:'포인트 자막 문구',exact:true}).fill('두 사람이 도착했다')
        await expect(toolbar.getByText('1씬 포인트 자막 스타일 편집')).toBeVisible()
        await expect(form.getByRole('combobox',{name:'채우기 방식',exact:true})).toHaveCount(0)
        await expect(form.getByLabel('글자색',{exact:true})).toHaveCount(0)
        await expect(form.getByLabel('테두리 두께',{exact:true})).toHaveCount(0)
        await toolbar.getByLabel('자막 글꼴',{exact:true}).selectOption('BinggraeMelona-Bold')
        await toolbar.getByLabel('글자 굵기',{exact:true}).selectOption('700')
        await toolbar.getByTitle('글자색',{exact:true}).fill('#00ffaa')
        await toolbar.getByLabel('Subtitle outline width',{exact:true}).fill('9')
        await toolbar.getByTitle('글자 크기 (%)',{exact:true}).fill('6.2')
        await toolbar.getByLabel('배경 바',{exact:true}).check()
        await toolbar.getByTitle('배경색',{exact:true}).fill('#112233')
        await toolbar.getByTitle('불투명도 (0~1)',{exact:true}).fill('0.35')
        const stage=page.locator('.std-subtitle-preview').getByRole('button',{name:'씬 화면에서 포인트 자막 위치 지정'})
        await expect(form.getByRole('button',{name:'씬 화면에서 포인트 자막 위치 지정'})).toHaveCount(0)
        await expect(stage.locator('path[fill="#112233"]')).toHaveCount(1,{timeout:15000})
        await expect(stage.locator('path[fill="#00ffaa"]')).toHaveCount(1)
        await expect(stage.locator('path[stroke="#000000"], path[stroke="#141722"]')).toHaveAttribute('stroke-width','9')
        await page.getByRole('button',{name:'편집한 씬 AE 일괄 저장',exact:true}).click()
        await expect.poll(()=>writes.filter(w=>w.method==='PUT').length).toBe(1)
        await expect(page.getByText('AE 연출을 저장했습니다. 작업요청을 누르면 실행합니다.',{exact:true})).toBeVisible()
        assert.equal(drafts[1].effect_texts[0].captionStyle.fontFamily,'BinggraeMelona-Bold')
        assert.equal(drafts[1].effect_texts[0].captionStyle.backgroundOpacity,.35)
        assert.equal(drafts[1].effect_texts[0].captionStyle.fontWeight,700)
        assert.equal(drafts[1].effect_texts[0].size,.062)
        assert.equal(project.project_payload.render_settings.subtitle_font_family,'GmarketSansBold')
        assert.equal(project.project_payload.render_settings.subtitle_text_color,'#ffffff')
        await page.reload({waitUntil:'domcontentloaded'})
        await tools.getByLabel('저장된 글자·자막 편집',{exact:true}).selectOption('0')
        await expect(toolbar.getByLabel('자막 글꼴',{exact:true})).toHaveValue('BinggraeMelona-Bold')
        await expect(toolbar.getByLabel('글자 굵기',{exact:true})).toHaveValue('700')
        await expect(toolbar.getByTitle('불투명도 (0~1)',{exact:true})).toHaveValue('0.35')
        await expect(stage.locator('path[fill="#112233"]')).toHaveCount(1)
        await toolbar.getByRole('button',{name:'일반 자막으로 돌아가기'}).click()
        await expect(toolbar.getByLabel('자막 글꼴',{exact:true})).toHaveValue('GmarketSansBold')
        await expect(toolbar.getByTitle('글자 크기 (%)',{exact:true})).toHaveValue('5.4')
        await bubbleToggle.click()
        await expect(form).toHaveCount(0)
        const bubbles = page.getByRole('region',{name:'대사별 말풍선'}).first()
        await bubbles.getByRole('group',{name:'말풍선 모양'}).getByRole('button').first().click()
        const bubbleStage = page.locator('.std-subtitle-preview').getByRole('button',{name:'원화 위 말풍선 위치 지정'})
        await expect(bubbleStage).toBeVisible()
        await expect(bubbles.getByRole('button',{name:'원화 위 말풍선 위치 지정'})).toHaveCount(0)
        let box = await bubbleStage.boundingBox()
        await bubbleStage.click({position:{x:box.width*.3,y:box.height*.4}})
        await bubbles.getByRole('button',{name:'꼬리 방향',exact:true}).click()
        const tailStage = page.locator('.std-subtitle-preview').getByRole('button',{name:'원화 위 꼬리 방향 지정'})
        box = await tailStage.boundingBox()
        await tailStage.click({position:{x:box.width*.6,y:box.height*.7}})
        for (const row of [1,2]) {
            await bubbles.getByRole('combobox').selectOption(String(row))
            await bubbles.getByRole('group',{name:'말풍선 모양'}).getByRole('button').first().click()
        }
        await page.getByRole('button',{name:'편집한 씬 AE 일괄 저장',exact:true}).click()
        await expect.poll(()=>drafts[1]?.bubble_choices?.length).toBe(3)
        assert(Math.abs(drafts[1].bubble_choices[0].center[0]-.3)<.01)
        assert(Math.abs(drafts[1].bubble_choices[0].tail[1]-.7)<.01)
        await page.getByRole('button',{name:'편집 종료',exact:true}).click()
        await expect(page.locator('.std-scene-shared-canvas')).toHaveCount(0)
        await expect(bubbles.getByRole('button',{name:'우측 미리보기에서 편집'})).toBeVisible()
        await page.getByRole('group',{name:'씬 2 연출 도구',exact:true}).getByRole('button',{name:'말풍선 · 대사 선택',exact:true}).click()
        const nextBubbles = page.getByRole('region',{name:'대사별 말풍선'}).nth(1)
        await nextBubbles.getByRole('group',{name:'말풍선 모양'}).getByRole('button').first().click()
        await expect(page.locator('.std-subtitle-preview').getByRole('status').filter({hasText:'말풍선 위치·꼬리 편집'})).toContainText('씬 2')
        await page.screenshot({path:path.resolve('_dev/shared-right-preview.png')})
        await page.setViewportSize({width:390,height:900})
        const mobileStage = page.locator('.std-subtitle-preview').getByRole('button',{name:'원화 위 말풍선 위치 지정'})
        box = await mobileStage.boundingBox()
        assert(box.width <= 390 && box.width > 200)
        await mobileStage.focus()
        await page.keyboard.press('Escape')
        await expect(page.locator('.std-scene-shared-canvas')).toHaveCount(0)
        await page.setViewportSize({width:1500,height:1050})
        assert.deepEqual(errors,[])
        const artifact=path.resolve('_dev/point-caption-toolbar-verified.png');fs.mkdirSync(path.dirname(artifact),{recursive:true})
        await page.screenshot({path:artifact})
        console.log('PASS: shared right preview edits caption styles and three dialogue bubbles, saves/reloads, switches scene and closes on mobile/Escape')
    } finally { await browser.close() }
})().catch(error=>{console.error(error);process.exitCode=1})
