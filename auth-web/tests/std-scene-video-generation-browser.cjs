// Prompt-writing requests are fixtures. No action may generate video or change a project.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const esbuild = require('esbuild')
const postcss = require('postcss')
const tailwind = require('@tailwindcss/postcss')
const { chromium, expect } = require('@playwright/test')
const web = path.resolve(__dirname, '..')
const output = path.resolve(web, '../_dev/artifacts/scene-video-generation')
const origin = 'http://127.0.0.1:43722'
const fixture = `
import React, {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {StdSceneAeEditor, useStdSceneAe} from './components/StdSceneAeEditor'
const headers = {'Authorization':'Bearer fixture-only'}
function App() {
 const [scene,setScene] = useState(7),[project,setProject] = useState('project-a'),[locale,setLocale] = useState('ko'),[source,setSource] = useState('a')
 window.choose = (s,p='project-a',l='ko',a='a') => {document.body.dataset.source=a;setScene(s);setProject(p);setLocale(l);setSource(a)}
 const editor = useStdSceneAe(project,headers,false,locale)
 return <div style={{padding:24,fontFamily:'Arial,sans-serif',color:'#cbd5e1'}}>
  <h1 style={{fontSize:20,marginBottom:12}}>AIR STUDIO · 씬 연출</h1>
  <div style={{border:'1px solid #334155',borderRadius:12,padding:20}}>
   <p style={{marginBottom:12}}>씬 {scene} · 동작 연출</p>
   <StdSceneAeEditor key={project+':'+scene+':'+source+':'+locale} scene={scene} baseline="기존 AE 지침" editor={editor}
    imageUrl={'blob:'+location.origin+'/'+project+'-'+source} videoPrompt="기존 영상 프롬프트" sceneSeconds={4.5} aspect="16:9"
    whipZoom={1} cameraSaving={false} saveFace={async()=>{}} saveFaceMotion={async()=>{}}/>
  </div>
 </div>
}
createRoot(document.getElementById('root')).render(<App/>);`

async function main() {
    fs.mkdirSync(output, { recursive: true })
    const bundle = await esbuild.build({ absWorkingDir: web, stdin: { contents: fixture, loader: 'tsx', resolveDir: web }, jsx: 'automatic', bundle: true, write: false, logLevel: 'silent' })
    const css = await postcss([tailwind({ base: web })]).process('@import "tailwindcss"; @source "./components/StdSceneVideoGenerationDialog.tsx";', { from: path.join(web, 'video-fixture.css') })
    const art = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#233247"/><circle cx="320" cy="110" r="48" fill="#e2b8a2"/><path d="M250 175L390 175L425 340L215 340Z" fill="#71374a"/></svg>'
    const browser = await chromium.launch({ channel: 'chrome', headless: true })
    try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
        const errors = [], mutations = [], authorized = []
        const promptJobs = new Map()
        let submitted
        page.on('pageerror', error => errors.push(error.message))
        await page.route('**/*', async route => {
            const req = route.request(), url = new URL(req.url())
            if (url.origin !== origin) return route.abort()
            if (url.pathname.endsWith('/scene-panels')) {
                const project = url.pathname.split('/')[4]
                return route.fulfill({json:{image_url:'/api/std/projects/'+project+'/assets/file?assetId='+await page.evaluate(()=>document.body.dataset.source || 'a')}})
            }
            if (url.pathname.endsWith('/video-prompt')) {
                const key = url.pathname + ':' + url.searchParams.get('scene')
                if (req.method() === 'POST') {
                    mutations.push(url.pathname)
                    submitted = req.postDataJSON()
                    promptJobs.set(key, { id: '00000000-0000-4000-8000-000000000007', state: 'queued', instructions: submitted.instructions,
                        source_url: submitted.image_url, duration: submitted.duration, aspect: submitted.aspect, camera: submitted.camera, error: '', result: null })
                }
                return route.fulfill({ json: { job: promptJobs.get(key) || null } })
            }
            if (!['GET', 'HEAD'].includes(req.method())) { mutations.push(url.pathname); return route.abort() }
            if (url.pathname === '/') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<html><head><meta name="viewport" content="width=device-width, initial-scale=1"/><link rel="stylesheet" href="/style.css"/></head><body style="background:#0c111a"><div id="root"></div><script src="/app.js"></script></body></html>' })
            if (url.pathname === '/app.js') return route.fulfill({ contentType: 'application/javascript', body: bundle.outputFiles[0].text })
            if (url.pathname === '/style.css') return route.fulfill({ contentType: 'text/css', body: css.css })
            if (url.pathname.endsWith('/assets/file')) { authorized.push(req.headers().authorization); return route.fulfill({ contentType: 'image/svg+xml', body: art }) }
            return route.abort()
        })
        await page.goto(origin)
        const open = async (name = '씬 7 영상 생성') => {
            await page.getByRole('button', { name, exact: true }).click()
            await expect(page.getByRole('dialog')).toBeVisible()
        }
        await open()
        const dialog = page.getByRole('dialog'), prompt = dialog.getByRole('textbox', { name: '영상 프롬프트', exact: true })
        await expect(prompt).toHaveValue('기존 영상 프롬프트')
        await expect(dialog.getByRole('button', { name: '영상 생성 실행', exact: true })).toBeDisabled()
        await expect(dialog.getByRole('img')).toBeVisible()
        await prompt.fill('팔짱을 끼고 눈을 두 번 깜빡인다. 원화의 얼굴과 복장을 유지한다.')
        await dialog.getByRole('combobox', { name: '생성 길이', exact: true }).selectOption('8')
        await dialog.getByRole('combobox', { name: '화면 비율', exact: true }).selectOption('9:16')
        await dialog.getByRole('combobox', { name: '영상 카메라', exact: true }).selectOption('follow')
        const notes = dialog.getByRole('textbox', { name: '원하는 동작 · 추가 요청', exact: true })
        const request = dialog.getByRole('button', { name: '프롬프트 작성 요청', exact: true })
        await expect(request).toBeDisabled()
        await notes.fill('팔짱을 끼고 두 번 깜빡이는 자연스러운 동작으로 작성해 주세요.')
        await request.click()
        await expect(dialog.getByRole('button', { name: '프롬프트 작성 대기', exact: true })).toBeDisabled()
        assert.equal(submitted.duration, 8)
        assert.equal(submitted.aspect, '9:16')
        assert.equal(submitted.camera, 'follow')
        assert.equal(submitted.image_url, '/api/std/projects/project-a/assets/file?assetId=a')
        const refused = promptJobs.get('/api/std/projects/project-a/video-prompt:7')
        refused.state = 'failed'
        refused.error = '현재 원화로 요청한 동작을 작성하기 어렵습니다. 아래 사유를 확인하고 동작이나 원화를 조정하세요.'
        refused.validation = {source_observation:'Fixture observation',limitations:['Visible arm connection needs review.']}
        await expect(dialog.getByText('Visible arm connection needs review.',{exact:true})).toBeVisible({timeout:15000})
        await expect(dialog.getByRole('button',{name:'이 프롬프트 사용',exact:true})).toHaveCount(0)
        await request.click()
        assert.equal(submitted.retry_of, refused.id)
        await expect(dialog.getByRole('button', { name: '프롬프트 작성 대기', exact: true })).toBeDisabled()
        const edited = '작성 요청 중 사용자가 직접 수정한 프롬프트'
        await prompt.fill(edited)
        const job = promptJobs.get('/api/std/projects/project-a/video-prompt:7')
        job.state = 'ready'
        job.result = { prompt: 'Generated fixture prompt: preserve the original identity, slowly cross both arms and blink twice. 9:16. No dialogue, no music, no subtitles.', source_observation: 'Fixture artwork has a single abstract figure.', limitations: [] }
        await expect(dialog.getByText('프롬프트 초안 도착', { exact: true })).toBeVisible({ timeout: 10000 })
        await expect(prompt).toHaveValue(edited)
        await dialog.getByRole('button', { name: '이 프롬프트 사용', exact: true }).click()
        await expect(prompt).toHaveValue(job.result.prompt)
        await expect(dialog.getByRole('button', { name: '영상 생성 실행', exact: true })).toBeDisabled()
        await dialog.getByRole('button', { name: '프롬프트 임시 저장', exact: true }).click()
        await expect(dialog.getByText('프롬프트 임시 저장됨', { exact: true })).toBeVisible()
        await page.screenshot({ path: path.join(output, 'desktop.png') })
        await page.keyboard.press('Escape')
        await expect(dialog).toHaveCount(0)
        await open()
        await expect(prompt).toHaveValue(job.result.prompt)
        await expect(dialog.getByRole('combobox', { name: '생성 길이', exact: true })).toHaveValue('8')
        await expect(dialog.getByRole('combobox', { name: '화면 비율', exact: true })).toHaveValue('9:16')
        await prompt.fill('닫을 때 보존할 새 프롬프트')
        await page.keyboard.press('Escape')
        await open()
        await expect(prompt).toHaveValue('닫을 때 보존할 새 프롬프트')
        await page.keyboard.press('Escape')
        await page.evaluate(() => choose(8))
        await open('씬 8 영상 생성')
        await expect(prompt).toHaveValue('기존 영상 프롬프트')
        await page.keyboard.press('Escape')
        await page.evaluate(() => choose(7, 'project-b'))
        await open()
        await expect(prompt).toHaveValue('기존 영상 프롬프트')
        await page.keyboard.press('Escape')
        await page.evaluate(() => choose(7, 'project-a', 'ko', 'b'))
        await open()
        await expect(dialog.getByText('저장된 프롬프트의 기준 원화를 다시 확인하고 저장하세요.', { exact: true })).toBeVisible()
        await expect(dialog.getByRole('combobox', { name: '생성 길이', exact: true })).toHaveValue('5')
        await page.keyboard.press('Escape')
        await page.evaluate(() => choose(7, 'project-a', 'th'))
        await open('สร้างวิดีโอสำหรับฉาก 7')
        assert.doesNotMatch(await dialog.innerText(), /[가-힣]/)
        await expect(dialog.getByRole('textbox', { name: 'พรอมป์ต์วิดีโอ', exact: true })).toHaveValue('닫을 때 보존할 새 프롬프트')
        await expect(dialog.getByRole('button', { name: 'เริ่มสร้างวิดีโอ', exact: true })).toBeDisabled()
        await page.keyboard.press('Escape')
        await page.evaluate(() => choose(7))
        await page.setViewportSize({ width: 390, height: 844 })
        await open()
        const box = await dialog.boundingBox()
        assert(box.width <= 390 && box.x >= 0)
        assert.equal(await dialog.evaluate(el => el.scrollWidth > el.clientWidth + 1), false)
        await page.screenshot({ path: path.join(output, 'mobile.png') })
        await expect(dialog.getByRole('button', { name: '영상 생성 실행', exact: true })).toBeVisible()
        await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('blocked storage') } })
        await prompt.fill('저장 실패 때도 보존할 입력')
        await page.keyboard.press('Escape')
        await expect(dialog).toBeVisible()
        await expect(prompt).toHaveValue('저장 실패 때도 보존할 입력')
        await dialog.getByRole('button', { name: '저장 없이 닫기', exact: true }).click()
        await expect(dialog).toHaveCount(0)
        assert(authorized.length > 0 && authorized.every(value => value === 'Bearer fixture-only'))
        assert.deepEqual(mutations, ['/api/std/projects/project-a/video-prompt', '/api/std/projects/project-a/video-prompt'])
        assert.deepEqual(errors, [])
        console.log('PASS: real UI entry, prompt request payload/status/candidate adoption, protected user edits, local drafts, scope isolation, Thai, mobile and no video/project writes. All request results were fixtures. Screenshots: ' + output)
    } finally { await browser.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
