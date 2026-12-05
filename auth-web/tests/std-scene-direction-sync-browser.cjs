const { chromium } = require('@playwright/test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const base = process.env.STD_TEST_ORIGIN || 'http://127.0.0.1:3038'
const id = 'e9233112-f0d7-4b35-91bf-2f892844eb30', api = '/api/std/projects/' + id
const oldId = 'aaaaaaaa-1111-4111-a111-111111111111', newId = 'bbbbbbbb-2222-4222-a222-222222222222'
const asset = (assetId, date) => ({id:assetId,project_id:id,scene_number:1,asset_type:'video',status:'uploaded',created_at:date,
    file_name:assetId+'.mp4',mime_type:'video/mp4',metadata:{storage_provider:'gcs',gcs_bucket:'fixture',gcs_path:assetId+'.mp4',sha256:assetId===newId?'b'.repeat(64):'a'.repeat(64)}})
const before = asset(oldId,'2026-12-05T12:00:00Z'), after = asset(newId,'2026-12-05T14:00:00Z')
const scene = {id:'s1',scene_number:1,updated_at:before.created_at,duration_seconds:3,image_url:'/fixture/still.svg',video_url:api+'/assets/file?assetId='+oldId,
    metadata:{video_asset_id:oldId}}
const rows = [{scene_number:1,text:'기존 확정 대사',start_num:0,end_num:3,start_time:0,end_time:3}]
const project = {id,title:'채팅 연출 동기화 테스트',status:'in_progress',scene_ae_editing:true,project_payload:{subtitles:rows,subtitles_saved:true,
    structure:{image_style:'korean_webtoon',required_video_scene_count:0,scenes:[scene]}}}
;(async()=>{
    const mp4 = execFileSync(require('ffmpeg-static'),['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=blue:s=160x90:r=24',
        '-t','3','-pix_fmt','yuv420p','-c:v','libx264','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'])
    const browser = await chromium.launch({channel:'chrome',headless:true})
    const page = await browser.newPage({viewport:{width:1500,height:1000}})
    let delivered=false, reads=0, writes=0, pageLoads=0
    const media=[], errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.addInitScript(()=>{localStorage.setItem('std_session_token','fixture');localStorage.setItem('std_current_nav','subtitle_vrew')})
    await page.route('**/*', async route=>{
        const request=route.request(),url=new URL(request.url())
        if(url.origin!==base)return route.abort()
        if(!url.pathname.startsWith('/api/')&&!url.pathname.startsWith('/fixture/'))return route.continue()
        if(url.pathname.startsWith('/fixture/'))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"/>'})
        if(request.method()!=='GET' && [api,api+'/scene-ae',api+'/scene-work',api+'/assets'].includes(url.pathname))writes++
        let body={success:true}
        if(url.pathname.endsWith('/me'))body={user:{id:'fixture',email:'fixture@example.invalid'}}
        else if(url.pathname.endsWith('/projects'))body={projects:[project]}
        else if(url.pathname===api){pageLoads++;body={project,scenes:[scene],assets:[before]}}
        else if(url.pathname===api+'/assets/file'){
            media.push(url.searchParams.get('assetId'))
            return route.fulfill({contentType:'video/mp4',body:mp4})
        }else if(url.pathname===api+'/scene-ae'){
            reads++
            const selected=delivered?after:before, revision=delivered?'v2':'v1'
            body={scenes:{},drafts:{1:{direction:delivered?'채팅 수정: 손끝 동작만 적용':'기존 연출',revision:delivered?'new':'old'}}}
            if(url.searchParams.get('scene_revision')!==revision)body.direction_state={project_id:id,revision,
                scenes:[{...scene,updated_at:selected.created_at,video_url:api+'/assets/file?assetId='+selected.id,video_asset_id:selected.id,
                    director_visual_preview:{asset_id:selected.id,sha256:selected.metadata.sha256}}],assets:[selected]}
        }else if(url.pathname.endsWith('/speaker-coordinates'))body={count:0,completed:0,confirmed:0,scenes:[]}
        else if(url.pathname.endsWith('/voices'))body={voices:[]}
        else if(url.pathname.endsWith('/topics'))body={topics:[]}
        return route.fulfill({json:body})
    })
    try{
        await page.goto(base+'/std?tab=subtitle_vrew&projectId='+id,{waitUntil:'domcontentloaded',timeout:90000})
        const field=page.getByRole('textbox',{name:'씬 1 AE 지침',exact:true})
        await page.locator('summary').filter({hasText:'AE 연출 지침'}).first().click({timeout:40000})
        await field.waitFor()
        await page.waitForFunction(()=>Array.from(document.querySelectorAll('textarea')).some(t=>t.value==='기존 연출'))
        delivered=true
        await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
        await page.waitForFunction(()=>Array.from(document.querySelectorAll('textarea')).some(t=>t.value==='채팅 수정: 손끝 동작만 적용'))
        await page.waitForFunction(()=>Array.from(document.querySelectorAll('video')).some(v=>v.readyState>=2))
        // Resource requests prove the newly registered asset reached the scene player without a project reload.
        assert(media.includes(newId),JSON.stringify(media))
        assert.equal(pageLoads,1)
        await field.fill('웹에서 작성 중인 지시')
        await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
        await page.waitForTimeout(500)
        assert.equal(await field.inputValue(),'웹에서 작성 중인 지시')
        assert.equal(writes,0)
        assert.deepEqual(errors,[])
        console.log('PASS: open directing page updates chat instruction and replacement clip without reload; local draft survives; no production writes')
    }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
