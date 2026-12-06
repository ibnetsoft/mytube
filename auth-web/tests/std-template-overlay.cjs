const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const ts = require('typescript')
const { chromium } = require('@playwright/test')

async function main() {
    const server = http.createServer((req, res) => {
        if (req.url === '/fonts/Pretendard-Bold.woff') {
            res.setHeader('Content-Type', 'font/woff'); return res.end(fs.readFileSync(path.join(__dirname, '../public/fonts/Pretendard-Bold.woff')))
        }
        res.setHeader('Content-Type', 'text/html')
        res.end(`<style>@font-face{font-family:Pretendard-Bold;src:url('/fonts/Pretendard-Bold.woff');font-weight:700}</style><canvas id="preview"></canvas>`)
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const browser = await chromium.launch({ channel: 'chrome', headless: true })
    try {
        const page = await browser.newPage()
        await page.goto(`http://127.0.0.1:${server.address().port}`)
        const code = require('esbuild').buildSync({ entryPoints: [path.join(__dirname, '../lib/stdTemplateOverlay.ts')], bundle: true, write: false,
            format: 'iife', globalName: 'templateOverlay', platform: 'browser' }).outputFiles[0].text
        await page.addScriptTag({ content: `${code};window.exports=templateOverlay` })
        const settings = { std_image_template_enabled: true, std_image_template_bg_url: '/unwanted-image.png',
            std_template_shape_layers: [{ y: 0, height: 100, color: '#ff0000', opacity: 1 }],
            std_template_text_layers: [{ text: 'Transparent text', x: 50, y: 20, fontSize: 14, color: '#fff', fontFamily: 'Pretendard' }] }
        const result = await page.evaluate(async settings => {
            const saved = await exports.templateOverlaySettings(settings)
            const preview = document.querySelector('canvas')
            await exports.drawTemplateOverlay(preview, settings.std_template_text_layers)
            const alpha = preview.getContext('2d').getImageData(0, 0, 1920, 1080).data
            let ink = 0, background = 0, dark = 0
            for (let i = 3; i < alpha.length; i += 4) {
                if (alpha[i]) { ink++; if (Math.min(alpha[i-3], alpha[i-2], alpha[i-1]) < 240) dark++ } else background++
            }
            return { saved, preview: preview.toDataURL('image/png'), ink, background, dark }
        }, settings)
        assert.equal(result.saved.std_image_template_bg_url, null)
        assert.deepEqual(result.saved.std_template_shape_layers, [])
        assert.equal(result.saved.std_template_overlay_png_data_url, result.preview)
        assert.ok(result.ink > 100 && result.background > 1920 * 1080 * .98)
        assert.equal(result.dark, 0, 'Zero stroke must not add a black outline')
        const serverExports = {}
        new Function('exports', 'require', ts.transpileModule(fs.readFileSync(path.join(__dirname, '../lib/stdTemplateOverlayPng.ts'), 'utf8'), {
            compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
        }).outputText)(serverExports, id => id === './stdOutputFormat' ? require('./load-ts-module.cjs')('lib/stdOutputFormat.ts') : require(id))
        const packaged = await serverExports.templateOverlayPng(result.saved)
        assert.equal(packaged.toString('base64'), result.preview.split(',')[1])
        await assert.rejects(() => serverExports.templateOverlayPng({ ...result.saved, std_template_overlay_layers: [] }), /저장/)
        const sharp = require('sharp')
        const opaque = await sharp({ create: { width: 20, height: 20, channels: 4, background: '#ff0000' } }).png().toBuffer()
        await assert.rejects(() => serverExports.templateOverlayPng({ ...result.saved,
            std_template_overlay_png_data_url: `data:image/png;base64,${opaque.toString('base64')}` }), /투명/)
        const vertical = await page.evaluate(async settings => {
            const saved = await exports.templateOverlaySettings({ ...settings,
                output_format: { version: 1, mode: 'shorts', aspect_ratio: '9:16' },
                std_template_text_layers: [{ text: 'A long vertical template line that must wrap across several rows', x: 50, y: 50, fontSize: 30, color: '#fff', fontFamily: 'Pretendard' }] })
            const canvas = document.querySelector('canvas')
            await exports.drawTemplateOverlay(canvas, saved.std_template_text_layers, '9:16')
            const pixels = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
            let minX=canvas.width,maxX=0,minY=canvas.height,maxY=0
            for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++)if(pixels[(y*canvas.width+x)*4+3]){
                minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y)
            }
            return { saved, width:canvas.width,height:canvas.height,preview:canvas.toDataURL('image/png'),minX,maxX,minY,maxY }
        }, settings)
        assert.equal(vertical.width,1080);assert.equal(vertical.height,1920)
        assert.equal(vertical.saved.std_template_overlay_aspect,'9:16')
        assert.equal(vertical.preview,vertical.saved.std_template_overlay_png_data_url)
        assert(vertical.minX>=40 && vertical.maxX<=1040,'wrapped text stays inside the portrait width')
        assert(vertical.minY>500 && vertical.maxY<1400 && vertical.maxY-vertical.minY>150,'text stays around its normalized Y and uses multiple lines')
        assert.equal((await serverExports.templateOverlayPng(vertical.saved)).toString('base64'), vertical.preview.split(',')[1])
        await assert.rejects(() => serverExports.templateOverlayPng({ ...vertical.saved, std_template_overlay_png_data_url:result.saved.std_template_overlay_png_data_url }), /비율/)
        if (process.argv[2]) {
            const project = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
            const original = project.project_payload.render_settings
            const saved = await page.evaluate(settings => exports.templateOverlaySettings(settings), original)
            fs.writeFileSync(path.resolve(__dirname, '../../_dev/artifacts/template_fixed_settings.json'), JSON.stringify(saved, null, 2))
            fs.writeFileSync(path.resolve(__dirname, '../../_dev/artifacts/template_fixed_overlay.png'), Buffer.from(saved.std_template_overlay_png_data_url.split(',')[1], 'base64'))
        }
        console.log('PASS: transparent text only; preview PNG equals saved render input')
    } finally { await browser.close(); await new Promise(resolve => server.close(resolve)) }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
