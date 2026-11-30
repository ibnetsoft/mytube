const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const { chromium, expect } = require('@playwright/test')

const origin = process.env.STD_TEST_ORIGIN || 'http://127.0.0.1:3029'
const projectId = '2394d480-b765-47a4-a6ca-4c64ad5045ab'
const endpoint = '/api/std/projects/' + projectId
const sourceId = '9f205c44-56da-472a-a137-0334917bd595'
const sourceFingerprint = 'c'.repeat(64)
const revision = 'dd4d9ad5-1529-4922-af82-cfea9a28ffa0'
const oldClip = '3a58d4cc-690c-43b2-ae8e-8bd55458335a'
const revisedClip = 'ba38db35-de6d-4c06-b052-a2e8112ae133'
const sourceUrl = '/api/std/assets/gcs-file?bucket=fixture&path=scene1.png&panel=1'
const image = '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><path fill="#4781b5" d="M0 0h80v90H0z"/><path fill="#b46343" d="M80 0h80v90H80z"/></svg>'
const scenes = [1,2].map(n=>({scene_number:n, scene_title:'씬 '+n, image_url:'/fixture/still.svg',
    duration_seconds:3.5, gcs_bucket:'fixture', gcs_path:'scene'+n+'.png',metadata:{}}))
const subtitles = scenes.map(({scene_number:n})=>({scene_number:n,text:'대사 '+n,start_time:(n-1)*3.5,end_time:n*3.5,start_num:(n-1)*3.5,end_num:n*3.5}))
const project = { id:projectId,title:'패널 테스트',status:'in_progress',scene_ae_editing:true,project_payload:{subtitles,subtitles_saved:true,
    render_settings:{subtitles_enabled:true},structure:{image_style:'korean_webtoon',scenes}} }
const assets = [{id:'fixture-audio',asset_type:'audio',status:'assigned',metadata:{sha256:'a'.repeat(64),scene_timing_starts:[0,3.5],
    duration_seconds:7,subtitle_timeline:subtitles.map(s=>({...s,start:s.start_time,end:s.end_time}))}}]

async function run(){
    const mp4=execFileSync(require('ffmpeg-static'),['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=red:s=160x90:r=24',
        '-t','0.5','-pix_fmt','yuv420p','-c:v','libx264','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'])
    const browser=await chromium.launch({channel:'chrome',headless:true})
    const page=await browser.newPage({viewport:{width:1440,height:950}})
    const errors=[],reads=[],writes=[],requests=[]
    let rejectNextSave=false
    const job={id:oldClip,clip:oldClip,state:'ready',created_at:'2026-11-30T00:00:00Z',clip_panel_revision:null,notes:[],effects:[]}
    let state={composition:null,revision:null,source_asset_id:sourceId,source_fingerprint:sourceFingerprint,image_url:sourceUrl}
    page.on('pageerror',e=>errors.push(String(e)))
    await page.addInitScript(()=>{localStorage.setItem('std_session_token','fixture');localStorage.setItem('std_current_nav','subtitle_vrew')})
    await page.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url())
        if(url.origin!==origin)return route.abort()
        if(['/fixture/old.mp4','/fixture/revised.mp4'].includes(url.pathname))return route.fulfill({contentType:'video/mp4',body:mp4})
        if(url.pathname==='/fixture/still.svg'||url.pathname.endsWith('/assets/gcs-file')){
            if(url.searchParams.has('panel'))assert.equal(req.headers().authorization,'Bearer fixture')
            return route.fulfill({contentType:'image/svg+xml',body:image})
        }
        if(!url.pathname.startsWith('/api/'))return route.continue()
        let body={success:true}
        if(url.pathname.endsWith('/me'))body={user:{id:'fixture',email:'fixture@example.invalid'}}
        else if(url.pathname.endsWith('/projects'))body={projects:[project]}
        else if(url.pathname===endpoint)body={project,scenes,assets}
        else if(url.pathname.endsWith('/speaker-coordinates'))body={count:0,completed:0,confirmed:0,scenes:[]}
        else if(url.pathname.endsWith('/voices'))body={voices:[]}
        else if(url.pathname.endsWith('/topics'))body={topics:[]}
        else if(url.pathname===endpoint+'/scene-panels'){
            assert.equal(req.headers().authorization,'Bearer fixture')
            if(req.method()==='GET'){
                reads.push(Number(url.searchParams.get('scene')))
                body=state
            } else {
                assert.equal(req.method(),'PUT')
                if(rejectNextSave){
                    rejectNextSave=false
                    return route.fulfill({status:409,json:{error:'씬 또는 패널 설정이 변경되었습니다. 현재 씬을 다시 열어 주세요.'}})
                }
                const edit=req.postDataJSON()
                assert.equal(edit.scene,1);assert.equal(edit.base,state.revision)
                assert.equal(edit.source_asset_id,sourceId);assert.equal(edit.source_fingerprint,sourceFingerprint)
                writes.push(edit)
                const nextRevision = !state.revision ? revision : JSON.stringify(state.composition) === JSON.stringify(edit.composition) ? state.revision : randomUUID()
                state={...state,composition:edit.composition,revision:nextRevision}
                scenes[0].metadata={scene_panel_composition:state.composition,panel_composition_revision:nextRevision,
                    panel_source_asset_id:sourceId,panel_source_fingerprint:sourceFingerprint}
                body={...state,updated_at:'2026-11-30T03:00:00Z'}
            }
        } else if(url.pathname===endpoint+'/scene-ae'){
            if(url.searchParams.has('clip'))body={url:origin+(url.searchParams.get('clip')===revisedClip?'/fixture/revised.mp4':'/fixture/old.mp4')}
            else if(req.method()==='GET')body={drafts:{},scenes:{1:job}}
            else {
                assert.equal(req.method(),'POST')
                requests.push(req.postDataJSON())
                body={registered:[1]}
            }
        }
        return route.fulfill({json:body})
    })
    try {
        await page.goto(origin+'/std?tab=subtitle_vrew&projectId='+projectId,{waitUntil:'domcontentloaded',timeout:90000})
        const resultClip=page.getByLabel('씬 1 AE 결과 미리보기',{exact:true})
        await expect(resultClip).toHaveAttribute('src',origin+'/fixture/old.mp4',{timeout:40000})
        const card=page.getByRole('button',{name:'씬 1 패널 구성',exact:true})
        const dialog=page.getByRole('dialog',{name:'웹툰 패널 구성'})
        const button=name=>dialog.getByRole('button',{name,exact:true})
        async function fill(label,v){
            const field=dialog.getByLabel(label,{exact:true})
            await field.fill(String(v));await field.blur()
        }
        await card.click()
        await expect(button('영역 다시 그리기')).toBeEnabled()
        assert.deepEqual([...new Set(reads)],[1])
        // Crop the source through its real pointer surface, then position each panel independently.
        await button('영역 다시 그리기').click()
        const bounds=await dialog.locator('[data-edit-stage=crop]').boundingBox()
        await page.mouse.move(bounds.x+bounds.width*.04,bounds.y+bounds.height*.12)
        await page.mouse.down();await page.mouse.move(bounds.x+bounds.width*.35,bounds.y+bounds.height*.62,{steps:6});await page.mouse.up()
        await button('다음 · 화면 배치').click()
        await fill('너비 (%)',30);await fill('높이 (%)',45);await fill('왼쪽 (%)',5);await fill('위쪽 (%)',30)
        await button('패널 추가').click()
        await button('다음 · 화면 배치').click()
        await dialog.getByLabel('프레임 맞춤',{exact:true}).selectOption('cover')
        await button('다음 · 재생 확인').click()
        await fill('패널 등장 (초)',.38);await fill('문구','손목은 왜 그래?');await fill('자막 등장 (초)',.93)
        await button('씬 1에 적용').click()
        await expect(dialog).toHaveCount(0)
        assert.equal(writes.length,1);assert.equal(requests.length,0)
        const plan=writes[0].composition
        assert.equal(plan.panels[1].start,.38);assert.equal(plan.captionStart,.93);assert.equal(plan.panels[1].fit,'cover')
        assert.ok(Math.abs(plan.panels[0].crop.w-.31)<.01)
        assert.deepEqual(plan.panels[0].frame,{x:.05,y:.3,w:.3,h:.45})
        assert.deepEqual(scenes[1].metadata,{})
        const preview=page.locator('canvas[aria-label="씬 패널 합성 미리보기"]:visible').first()
        await expect(preview).toBeVisible()
        await expect(resultClip).toHaveCount(0)
        const readBeforeReload=reads.length
        await page.reload({waitUntil:'domcontentloaded'})
        await expect(preview).toBeVisible({timeout:30000});await expect(resultClip).toHaveCount(0)
        assert.ok(reads.length>readBeforeReload)
        // At scene start only the left blue crop is up. The old published clip was solid red.
        await expect.poll(()=>preview.evaluate(cv=>{
            const ctx=cv.getContext('2d'),inside=ctx.getImageData(cv.width*.15,cv.height*.50,1,1).data
            const empty=ctx.getImageData(cv.width*.88,cv.height*.18,1,1).data
            return inside[2]>inside[0]+45&&empty[0]>245&&empty[1]>245&&empty[2]>245
        })).toBe(true)
        await card.click();await button('다음 · 화면 배치').click();await button('다음 · 재생 확인').click()
        await expect(dialog.getByLabel('문구',{exact:true})).toHaveValue('손목은 왜 그래?')
        await expect(dialog.getByLabel('자막 등장 (초)',{exact:true})).toHaveValue('0.93')
        await button('패널 구성 닫기').click()
        await page.locator('summary').filter({hasText:'AE 연출 지침'}).first().click()
        await expect(page.getByRole('button',{name:'이전 결과 재생',exact:true}).first()).toBeVisible()
        await page.getByRole('button',{name:'이 씬 AE 작업 요청',exact:true}).first().click()
        await page.getByText('AE 작업 요청 · 씬 1',{exact:true}).waitFor()
        assert.equal(writes.length,1);assert.equal(requests.length,1)
        assert.deepEqual(requests[0].edits.map(e=>[e.scene,e.request_render]),[[1,true]])
        Object.assign(job,{id:revisedClip,clip:revisedClip,clip_panel_revision:revision,created_at:'2026-11-30T04:00:00Z'})
        await page.reload({waitUntil:'domcontentloaded'})
        await expect(resultClip).toHaveAttribute('src',origin+'/fixture/revised.mp4',{timeout:30000})
        // Reopen a Korean-authored composition through the language switch in the actual editor.
        await page.getByRole('button',{name:'ภาษาไทย',exact:true}).click()
        await page.getByRole('checkbox',{name:'เลือกฉาก 1',exact:true}).check()
        await page.getByRole('button',{name:'เอฟเฟกต์',exact:true}).click()
        const effectDialog = page.getByRole('dialog',{name:'เอฟเฟกต์ของฉาก'})
        await effectDialog.getByRole('button',{name:/^เอฟเฟกต์ภาพ/}).click()
        await effectDialog.getByRole('button',{name:'แรงกระแทกและแอ็กชัน'}).click()
        await effectDialog.getByRole('button',{name:/^สั่นตามแรงกระแทก/}).click()
        await expect(effectDialog.getByRole('spinbutton',{name:'ระยะเวลา (วินาที)'})).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(effectDialog).toHaveCount(0)
        const thaiCard=page.getByRole('button',{name:'จัดช่องภาพในฉาก 1',exact:true})
        const thaiDialog=page.getByRole('dialog',{name:'จัดช่องภาพเว็บตูน'})
        const thaiButton=name=>thaiDialog.getByRole('button',{name,exact:true})
        await thaiCard.click()
        await expect(thaiButton('เลือกพื้นที่ใหม่')).toBeEnabled()
        await expect(thaiDialog.getByRole('button',{name:'ย้ายพื้นที่ครอปของ ช่องภาพหลัก'})).toBeVisible()
        // "씬 1" is the untouched user-authored scene title in this fixture.
        const checkThaiControls=async()=>{
            const text=await thaiDialog.evaluate(el=>[el.textContent,...Array.from(el.querySelectorAll('[aria-label]'),node=>node.getAttribute('aria-label'))].join(' '))
            assert.doesNotMatch(text.replaceAll('씬 1',''),/[가-힣]/)
        }
        await checkThaiControls()
        await thaiButton('ถัดไป · จัดวางช่องภาพ').click()
        await expect(thaiDialog.getByLabel('ชื่อช่องภาพ',{exact:true})).toHaveValue('ช่องภาพหลัก')
        await checkThaiControls()
        await thaiButton('ถัดไป · ดูตัวอย่าง').click()
        await expect(thaiDialog.getByLabel('ข้อความ',{exact:true})).toHaveValue('손목은 왜 그래?')
        await checkThaiControls()
        rejectNextSave=true
        await thaiButton('ใช้กับฉาก 1').click()
        await expect(thaiDialog.getByRole('alert')).toHaveText('ข้อมูลฉากหรือการตั้งค่าช่องภาพมีการเปลี่ยนแปลง กรุณาเปิดฉากปัจจุบันอีกครั้ง')
        await thaiButton('ก่อนหน้า').click()
        const nameField=thaiDialog.getByLabel('ชื่อช่องภาพ',{exact:true})
        await nameField.fill('기본 패널');await nameField.blur()
        await thaiButton('ถัดไป · ดูตัวอย่าง').click()
        await thaiButton('ใช้กับฉาก 1').click()
        await expect(thaiDialog).toHaveCount(0)
        assert.equal(writes.at(-1).composition.panels[0].name,'기본 패널')
        assert.equal(writes.at(-1).composition.panels[0].nameMode,'custom')
        assert.equal(writes.at(-1).composition.panels[1].name,'패널 2')
        assert.equal(writes.at(-1).composition.caption,'손목은 왜 그래?')
        await thaiCard.click();await thaiButton('ถัดไป · จัดวางช่องภาพ').click()
        await expect(nameField).toHaveValue('기본 패널')
        assert.deepEqual(errors,[])
        console.log('Panel authoring on /std: crop, save, preview, AE request, Thai controls and errors, and verbatim author-entered content passed.')
    } finally {await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
