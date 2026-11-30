const assert = require('node:assert/strict')
const path = require('node:path')
const { chromium, expect } = require('@playwright/test')
const { buildSync } = require('esbuild')

const root = path.resolve(__dirname, '..')
const script = buildSync({
    stdin: { resolveDir: root, loader: 'tsx', contents: `
        import React, {useState} from 'react'
        import {createRoot} from 'react-dom/client'
        import WuxiaPreview from './components/StdWuxiaScenePreview'
        import StateVideo from './components/StdWuxiaStateVideo'
        import Sfx from './components/StdSceneSfxEditor'
        import Motion from './components/StdWuxiaMotionControls'
        import AeSwitch from './components/StdSceneAeSwitch'
        import Clip from './components/StdSceneClipDialog'
        import {StdFinalSceneEffects} from './components/StdFinalSceneEffects'

        const original = '사용자 입력 · 나뭇잎 소리'
        const scene = {scene_number:1,cut_id:'C001'}
        const state = {asset_id:'state-id',description:original,sha256:'a'.repeat(64),start:0,end:1}
        const project = {id:'fixture', status:'in_progress', project_payload:{
            sfx_generation_plan:{contract:'elevenlabs_sfx_plan/v1',cues:[{id:'one',cut_id:'C001',prompt:original,duration_seconds:2,offset_seconds:0,volume_db:-1}]},
            structure:{wuxia_ae_package:{scenes:[{scene_id:'S001',states:[state]}]}}
        }}
        const missingSource = {project_payload:{structure:{image_style:'wuxia_webtoon',
            scenes:[{scene_number:4,metadata:{picker_camera_selected:true,image_effect:'pan_left'}}]}}}
        const badClip={clip:{asset_id:'missing',sha256:'c'.repeat(64),media_url:'/broken-clip'},source_seconds:0}
        const effect={number:1,title:original,start_ms:0,end_ms:2000,effects:['충격 흔들림','모자이크',original],ae_directions:[original],notes:[original],
            outgoing:{to:2,effect:'하드 컷',ae_direction:original,start_ms:1900,end_ms:2100}}
        const headers={}, registered=()=>{}
        function App(){
            const [locale,setLocale]=useState('ko'),[dialog,setDialog]=useState(''),[motion,setMotion]=useState('')
            window.changeLocale=setLocale
            return <><section id="sfx"><Sfx locale={locale} project={project} scene={scene} number={1} sceneSeconds={2} headers={headers} onRegistered={registered}/></section>
                <section id="missing-source"><WuxiaPreview project={missingSource} locale={locale} sceneNumber={4} subtitles={[]} seconds={0} headers={headers}/></section>
                <section id="missing-video"><StateVideo locale={locale} frame={badClip} headers={headers}/></section>
                <section id="motion"><Motion value="none" busy={false} locale={locale} onSave={setMotion}/><output>{motion}</output></section>
                <section id="switch"><AeSwitch projectId="fixture" enabled={false} disabled={false} locale={locale} headers={headers} onSaved={registered}/></section>
                <section id="final"><StdFinalSceneEffects locale={locale} scene={effect} onPlay={registered}/></section>
                {['ordinary','wuxia'].map(key=><button key={key} onClick={()=>setDialog(key)}>{key}</button>)}
                {dialog&&<Clip locale={locale} project={project} sceneNumber={1} sceneTitle={original} subtitles={[]} silentDuration={2}
                    headers={headers} wuxia={dialog==='wuxia'} onStateClips={registered} onUpload={async()=>false} onApplied={registered} onClose={()=>setDialog('')}/>}</>
        }
        createRoot(document.getElementById('root')).render(<App/>)
    ` },
    bundle:true, write:false, jsx:'automatic', format:'iife',
}).outputFiles[0].text

;(async()=>{
    const browser = await chromium.launch({channel:'chrome',headless:true})
    try {
        const page = await browser.newPage()
        const submitted=[]
        await page.route('**/*', async route => {
            const url=new URL(route.request().url())
            if(url.pathname.endsWith('/scene-sfx')){
                if(route.request().method()==='GET') return route.fulfill({json:{scene:1,can_generate:true,result:null,request:null}})
                submitted.push(route.request().postDataJSON())
                return route.fulfill({status:429,json:{error:'ElevenLabs 효과음 생성 한도에 도달했습니다.'}})
            }
            if(url.pathname==='/broken-clip') return route.fulfill({status:404})
            if(url.pathname.endsWith('/scene-ae-settings'))return route.fulfill({status:409,json:{error:'현재 프로젝트 상태에서는 편집 설정을 바꿀 수 없습니다.'}})
            return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'})
        })
        await page.goto('http://localhost:43181/')
        await page.addScriptTag({content:script})
        const sfx=page.locator('#sfx'),motion=page.locator('#motion'),prompt=sfx.locator('textarea')
        await sfx.locator('summary').click()
        await expect(prompt).toHaveValue('사용자 입력 · 나뭇잎 소리')
        await motion.locator('select').first().selectOption('pan_left')
        await page.evaluate(()=>window.changeLocale('th'))
        await expect(page.locator('#missing-source').getByRole('alert')).toContainText(/ฉาก 4/)
        await expect(page.locator('#missing-video').getByRole('alert')).not.toContainText(/[가-힣]/)
        await expect(page.locator('#missing-video').getByRole('alert')).toContainText(/คลิป/)
        const thai=/[\u0E01-\u0E5B]/u
        await expect(sfx.locator('summary')).toContainText(thai)
        await expect(prompt).toHaveAttribute('placeholder',thai)
        await expect(prompt).toHaveValue('사용자 입력 · 나뭇잎 소리')
        await sfx.getByRole('button',{name:/1/}).click()
        await expect(sfx.getByRole('alert')).toContainText(/ElevenLabs/)
        await expect(sfx.getByRole('alert')).not.toContainText(/[가-힣]/)
        assert.deepEqual(submitted,[{prompt:'사용자 입력 · 나뭇잎 소리',duration_seconds:2}])
        await motion.getByRole('checkbox').check()
        await motion.getByRole('button').click()
        await expect(motion.locator('output')).toHaveText('pan_left+heat')
        await expect(motion).not.toContainText(/[가-힣]/)
        await page.locator('#switch').getByRole('switch').click()
        await expect(page.locator('#switch').getByRole('alert')).toContainText(thai)
        const final=page.locator('#final')
        await expect(final).not.toContainText(/하드 컷|충격 흔들림|모자이크/)
        await expect(final.locator('li').first()).toHaveText('사용자 입력 · 나뭇잎 소리')
        await page.getByRole('button',{name:'ordinary'}).click()
        const dlg=page.getByRole('dialog')
        await expect(dlg.getByRole('heading')).toContainText(thai)
        await expect(dlg).toContainText('사용자 입력 · 나뭇잎 소리')
        await dlg.locator('input[type=file]').setInputFiles({name:'한글.txt',mimeType:'text/plain',buffer:Buffer.from('text')})
        await expect(dlg.getByRole('alert')).toContainText(/MP4/)
        await expect(dlg.getByRole('alert')).not.toContainText(/[가-힣]/)
        await dlg.getByRole('button').first().click()
        await page.getByRole('button',{name:'wuxia'}).click()
        await expect(dlg.locator('option')).toContainText(thai)
        await dlg.locator('summary').click()
        await expect(dlg.locator('textarea')).toHaveValue(/사용자 입력 · 나뭇잎 소리/)
        await page.evaluate(()=>window.changeLocale('ko'))
        await expect(dlg.getByRole('heading')).toHaveText('영상 클립 업로드')
        await expect(dlg.locator('option')).toContainText('씬 1 원화')
        console.log('Thai media controls: live locale switching, user text, AE switch, camera IDs, clip validation, SFX prompt/request and quota feedback passed.')
    } finally { await browser.close() }
})().catch(e=>{console.error(e);process.exitCode=1})
