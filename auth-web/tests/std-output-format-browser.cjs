const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), ts = require('typescript')
const { chromium, expect } = require('@playwright/test')
const load = require('./load-ts-module.cjs')
const origin = process.env.STD_TEST_ORIGIN || 'http://127.0.0.1:3037'
assert(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname)
    || (process.env.STD_OUTPUT_DEPLOYED_FIXTURE === '1' && origin === 'https://studio.airing.work'), 'Use an isolated fixture on the local server or the verified production domain')
const id = 'aaae30c0-f932-4054-8f26-d783be50f890', endpoint = '/api/std/projects/' + id
const rows = [{ id:'row1',scene_number:1,text:'세로 화면에서도 긴 자막과 원본 음성의 시간은 그대로 유지됩니다.', start_num:0,end_num:4,start_time:'0',end_time:'4',voice_id:'approved-voice' }]
const scenes = [{ id:'scene1',scene_number:1,scene_title:'Scene 1',scene_text:rows[0].text,image_url:'/fixture/source.svg',duration_seconds:4,metadata:{} }]
const project = { id,title:'세로 출력 검증',employee_email:'fixture@example.invalid',status:'in_progress',submitted_at:null,updated_at:'2026-12-06T00:00:00Z',
    project_payload:{subtitles:rows,subtitles_saved:true,script:rows[0].text,render_settings:{
        motion:{version:1,enabled:false,aspect:'9:16',fps:24,scenes:{}},
        std_image_template_enabled:true,std_image_template_preset_id:'saved-template',
        std_template_text_layers:[{id:'title',text:'저장된 템플릿 문구',x:50,y:18,fontSize:20,fontFamily:'Pretendard',color:'#fff'}],
    }},progress_payload:{subtitles_saved:true} }

// Execute the actual authenticated route against an in-memory database. No
// production account, database or media is accessed by this browser test.
const db = { from(table) {
    assert.equal(table,'std_projects');let update
    const q={select(){return q},eq(){return q},is(){return q},update(value){update=value;return q},async maybeSingle(){
        if(update)Object.assign(project,update)
        return {data:structuredClone(project),error:null}
    }};return q
} }
const routeExports = {}, deps = { 'next/server':{NextResponse:Response},'@/lib/supabaseAdmin':{supabaseAdmin:db},
    '@/lib/stdWeb':{requireStdUser:async()=>({ok:true,requester:{email:project.employee_email}})} }
new Function('exports','require',ts.transpileModule(fs.readFileSync('app/api/std/projects/[projectId]/output-format/route.ts','utf8'),{compilerOptions:{module:1,target:9}}).outputText)(routeExports,key=>deps[key]||load(key.replace('@/','')+'.ts'))

async function main(){
    const browser=await chromium.launch({channel:'chrome',headless:true})
    const page=await browser.newPage({viewport:{width:1500,height:1000}}), errors=[], formats=[]
    page.on('pageerror',e=>errors.push(e.message))
    try{
        await page.addInitScript(()=>{localStorage.setItem('std_session_token','fixture');localStorage.setItem('std_current_nav','subtitle_vrew')})
        await page.route('**/*',async route=>{
            const url=new URL(route.request().url()),p=url.pathname
            if(url.origin!==origin)return route.abort()
            if(p==='/fixture/source.svg')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><rect width="1080" height="1920" fill="#334455"/><circle cx="540" cy="650" r="170" fill="#dea675"/></svg>'})
            if(p===endpoint+'/output-format'){
                formats.push(route.request().postDataJSON())
                const result=await routeExports.PUT(new Request(url,{method:'PUT',body:route.request().postData()}),{params:{projectId:id}})
                return route.fulfill({status:result.status,json:await result.json()})
            }
            if(p.startsWith('/api/')){
                let data={success:true}
                if(p.endsWith('/me'))data={user:{id:'fixture',email:project.employee_email,full_name:'fixture'}}
                if(p.endsWith('/projects'))data={projects:[project]}
                if(p===endpoint){
                    if(route.request().method()==='PATCH'){
                        const body=route.request().postDataJSON()
                        project.project_payload={...project.project_payload,...body.project_payload,
                            render_settings:{...project.project_payload.render_settings,...body.project_payload?.render_settings}}
                    }
                    data={project,scenes,assets:[]}
                }
                if(p.endsWith('/topics'))data={topics:[]}
                if(p.endsWith('/voices'))data={voices:[]}
                if(p.endsWith('/speaker-coordinates'))data={count:0,completed:0,confirmed:0,scenes:[]}
                return route.fulfill({json:data})
            }
            return route.continue()
        })
        await page.goto(origin+'/std?tab=subtitle_vrew&projectId='+id,{waitUntil:'domcontentloaded'})
        const preview=page.getByTestId('std-output-preview'), select=page.getByRole('combobox',{name:'영상 모드·비율'})
        await expect(preview).toBeVisible({timeout:60000})
        await expect(preview).toHaveAttribute('data-output-aspect','16:9')
        const landscape=await preview.boundingBox();assert(Math.abs(landscape.width/landscape.height-16/9)<.01)
        await select.selectOption('shorts:9:16')
        await expect(preview).toHaveAttribute('data-output-aspect','9:16')
        await expect(select).toHaveValue('shorts:9:16')
        await expect(select).toBeEnabled()
        const portrait=await preview.boundingBox();assert(Math.abs(portrait.width/portrait.height-9/16)<.01);assert(portrait.height<=830)
        assert.equal(project.project_payload.render_settings.motion.enabled,false)
        assert.deepEqual(project.project_payload.subtitles.map(row=>Object.fromEntries(Object.keys(rows[0]).map(key=>[key,row[key]]))),rows)
        const caption=preview.getByText(rows[0].text,{exact:true})
        await expect(caption).toBeVisible()
        const bounds=await caption.boundingBox();assert(bounds.x>=portrait.x&&bounds.x+bounds.width<=portrait.x+portrait.width+1)
        const overlay=preview.locator('img[data-testid="subtitle-text-template"]')
        await expect(overlay).toBeVisible()
        const natural=await overlay.evaluate(img=>({w:img.naturalWidth,h:img.naturalHeight}));assert.deepEqual(natural,{w:1080,h:1920})
        fs.mkdirSync(path.resolve('../output/vertical-output'),{recursive:true})
        await page.screenshot({path:path.resolve('../output/vertical-output/subtitle-portrait.png')})
        await page.setViewportSize({width:390,height:844})
        await expect(preview).toBeVisible()
        const mobile=await preview.boundingBox()
        assert(mobile.width<=390 && Math.abs(mobile.width/mobile.height-9/16)<.01)
        const mobileCaption=await caption.boundingBox()
        assert(mobileCaption.x>=mobile.x && mobileCaption.x+mobileCaption.width<=mobile.x+mobile.width+1)
        await page.screenshot({path:path.resolve('../output/vertical-output/subtitle-portrait-mobile.png')})
        await page.setViewportSize({width:1500,height:1000})
        await page.reload({waitUntil:'domcontentloaded'})
        await expect(preview).toHaveAttribute('data-output-aspect','9:16',{timeout:30000})
        await expect(select).toHaveValue('shorts:9:16')
        await page.goto(origin+'/std?tab=template&projectId='+id,{waitUntil:'domcontentloaded'})
        const template=page.locator('[data-template-canvas]')
        await expect(template).toBeVisible({timeout:30000});await expect(template).toHaveAttribute('data-output-aspect','9:16')
        await expect(template.locator('img[data-testid="subtitle-text-template"]')).toBeVisible()
        const templateBox=await template.boundingBox();assert(Math.abs(templateBox.width/templateBox.height-9/16)<.01)
        await page.screenshot({path:path.resolve('../output/vertical-output/template-portrait.png')})
        await select.selectOption('longform:16:9')
        await expect(template).toHaveAttribute('data-output-aspect','16:9')
        assert.equal(formats.length,2);assert.equal(formats[1].base.aspect_ratio,'9:16')
        assert.equal(project.project_payload.script,rows[0].text)
        assert.deepEqual(errors,[])
        console.log('PASS: real /std mode control → authenticated route → database fixture → portrait subtitle/template preview → reload → landscape; voice/text/timing preserved')
    }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
