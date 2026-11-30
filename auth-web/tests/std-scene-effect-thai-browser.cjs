const assert = require('node:assert/strict')
const path = require('node:path')
const esbuild = require('esbuild')
const { chromium, expect } = require('@playwright/test')

const web = path.resolve(__dirname, '..')
const fixture = `
import React, {useState} from 'react'
import {createRoot} from 'react-dom/client'
import Picker from './components/StdSceneEffectPicker'
import {StdSceneAeEditor, useStdSceneAe} from './components/StdSceneAeEditor'
import {SCENE_DIRECTION_GROUPS} from './lib/stdSceneEffectCatalog'
import {SCENE_TRANSITION_EFFECTS} from './lib/stdSceneTransitions'
import {WUXIA_TRANSITIONS} from './lib/stdWuxiaTransition'
import {SCENE_MOTIONS} from './lib/stdSceneMotion'
import {WUXIA_MOTIONS} from './lib/stdWuxiaMotion'
import {EFFECT_TEXT_STYLES} from './lib/stdEffectTextStyles'
import {WUXIA_BUBBLE_PRESETS} from './lib/stdEditorBubbles'
import {POINT_CAPTION_ANIMATIONS} from './lib/stdPointCaption'
import {sceneEffectUi,sceneEffectNotice,sceneEffectActivity} from './lib/stdSceneEffectUi'
const labels = [...Object.values(SCENE_DIRECTION_GROUPS).flat().flatMap(g => [g.label,...g.entries.map(e => e[1])]),
    ...[...SCENE_TRANSITION_EFFECTS,...WUXIA_TRANSITIONS,...SCENE_MOTIONS,...WUXIA_MOTIONS,...WUXIA_BUBBLE_PRESETS].map(o => o.label),
    ...EFFECT_TEXT_STYLES.flatMap(s => [s.label,s.example]),...POINT_CAPTION_ANIMATIONS.map(a => a[1])]
window.untranslated = labels.filter(k => /[가-힣]/.test(sceneEffectUi('th', k)) || !/[ก-๙]/.test(sceneEffectUi('th', k)))
window.localizedError = sceneEffectNotice('th','3씬 대사가 변경되었습니다. 현재 대사에서 말풍선을 다시 선택해 주세요.')
window.localizedCaption = sceneEffectActivity('th','포인트 자막 “구름 사이”')
const headers = {}
function App() {
    const [open, setOpen] = useState(true)
    const [locale,setLocale] = useState('th')
    const editor = useStdSceneAe('fixture',headers,true,locale)
    return <><button onClick={() => setLocale(locale === 'ko' ? 'th' : 'ko')}>language</button>
      {open && <Picker locale={locale} scenes={[{number:1,title:'원화 제목',duration:2,recordedDuration:2}]} transitions={WUXIA_TRANSITIONS}
         fps={24} wuxia onClose={() => setOpen(false)} onApply={async choice => {window.choice=choice}} />}
      <StdSceneAeEditor scene={1} baseline="메모 보존" editor={editor} lines={[{row:1,speaker:'서진',text:'구름 사이'}]}
         imageUrl="/art.svg" fps={24} sceneSeconds={2}/></>
}
createRoot(document.querySelector('main')).render(<App/>)
`

async function run() {
    const bundle = await esbuild.build({absWorkingDir:web,stdin:{contents:fixture,loader:'tsx',resolveDir:web},
        jsx:'automatic',bundle:true,write:false,logLevel:'silent'})
    const browser = await chromium.launch({channel:'chrome',headless:true})
    try {
        const page = await browser.newPage()
        const origin = 'http://127.0.0.1:43687'
        await page.route('**/*', route => {
            const url = new URL(route.request().url())
            if (url.origin !== origin) return route.abort()
            if (url.pathname === '/') return route.fulfill({contentType:'text/html; charset=utf-8',body:'<main></main><script src="/app.js"></script>'})
            if (url.pathname === '/app.js') return route.fulfill({contentType:'application/javascript',body:bundle.outputFiles[0].text})
            if (url.pathname === '/art.svg') return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"/>'})
            if (url.pathname.endsWith('/scene-ae')) return route.fulfill({json:{drafts:{},scenes:{}}})
            return route.abort()
        })
        await page.goto(origin,{waitUntil:'domcontentloaded'})
        const picker = page.getByRole('dialog',{name:'เอฟเฟกต์ของฉาก'})
        await expect(picker).toBeVisible()
        assert.deepEqual(await page.evaluate(() => window.untranslated),[])
        assert.equal(await page.evaluate(() => window.localizedCaption),'คำบรรยายเน้นข้อความ “구름 사이”')
        assert.doesNotMatch(await page.evaluate(() => window.localizedError),/[가-힣]/)
        await picker.getByRole('button',{name:/^เอฟเฟกต์ภาพ/}).click()
        await picker.getByRole('button',{name:'แรงกระแทกและแอ็กชัน'}).click()
        await picker.getByRole('button',{name:/^สั่นตามแรงกระแทก/}).click()
        await picker.getByRole('spinbutton',{name:'ระยะเวลา (วินาที)'}).fill('3')
        await expect(picker.getByText(/ฉาก 1 ใช้เวลาได้สูงสุด/)).toBeVisible()
        await picker.getByRole('spinbutton').fill('0.5')
        await picker.getByPlaceholder('ระบุเป้าหมาย การเคลื่อนไหว หรือข้อความที่ต้องการแสดง').fill('원화의 손목만 สั่น')
        await picker.getByRole('button',{name:'บันทึกคำสั่งงาน'}).click()
        await expect(picker).toHaveCount(0)
        assert.deepEqual(await page.evaluate(() => window.choice),{kind:'direction',id:'impact_shake',label:'충격 흔들림',
            x:.5,y:.5,at:0,note:'원화의 손목만 สั่น',duration_seconds:.5})
        await page.getByText('คำสั่งเอฟเฟกต์ AE',{exact:true}).click()
        await expect(page.getByLabel('คำสั่ง AE สำหรับฉาก 1')).toHaveValue('메모 보존')
        await expect(page.getByRole('option',{name:'서진 · 구름 사이'})).toBeAttached()
        await expect(page.getByRole('button',{name:'ขอเรนเดอร์ AE สำหรับฉากนี้'})).toBeVisible()
        await page.getByRole('button',{name:'เพิ่มตัวอักษรเอฟเฟกต์'}).click()
        await expect(page.getByRole('button',{name:'พู่กันเรืองแสง',exact:true})).toBeVisible()
        await page.getByLabel('รูปแบบการเติมสี').selectOption('gradient')
        await expect(page.getByLabel('ทิศทางการไล่สี')).toBeVisible()
        await page.getByRole('button',{name:'เพิ่มคำบรรยายเน้นข้อความ'}).click()
        await expect(page.getByRole('option',{name:'เลื่อนขึ้นจากด้านล่าง'})).toBeAttached()
        await page.getByRole('textbox',{name:'ข้อความที่ต้องการเน้น',exact:true}).fill('자막 보존')
        await page.getByRole('button',{name:'language'}).click()
        await expect(page.getByLabel('포인트 자막 문구',{exact:true})).toHaveValue('자막 보존')
        console.log('Passed Thai effect catalogs, picker, timing validation, AE, bubbles, typography, captions, locale switching and canonical payload.')
    } finally { await browser.close() }
}
run().catch(error => { console.error(error); process.exitCode=1 })
